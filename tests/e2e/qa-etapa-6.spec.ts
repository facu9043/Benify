import { randomUUID } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Browser, type Page, type TestInfo } from "@playwright/test";
import { Actor, ipFor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { messagesTo } from "./support/outbox";

/**
 * QA de la etapa 6 (página pública y reserva) y regresión de las pantallas 4-5 en celular.
 * Requiere la base E2E migrada Y con `npm run db:seed` (usa los tres negocios demo).
 * Todo lo que crea se borra por id al final.
 */
const RUN = Date.now().toString(36);
const MARCA = `Qa6${RUN}`;
const AR = "America/Argentina/Buenos_Aires";
const DIA = 86_400_000;

const tracker = new Tracker();
const demoTurnos: string[] = [];
const contextos: { close(): Promise<void> }[] = [];
let sql: Sql;
let dueno: Actor;
let negocio: Negocio;
let proyecto = "";
let serie = Number(String(Date.now()).slice(-5));

interface Negocio {
  id: string;
  slug: string;
  pros: { id: string; nombre: string }[];
  corte: string;
  consultar: string;
  diaLleno: string;
  diaCerrado: string;
}

const diaAR = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: AR }).format(new Date(ms));
const horaAR = (iso: string) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: AR, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const sumar = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const weekdayDe = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();
const tel = () => {
  serie += 1;
  return `11 7${String(serie % 1000).padStart(3, "0")}-${String(Math.floor(Math.random() * 10_000)).padStart(4, "0")}`;
};
const ipNueva = () => `10.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
const esMovil = () => proyecto.startsWith("movil");

test.beforeAll(async ({ browser, baseURL }, info) => {
  test.setTimeout(120_000);
  proyecto = info.project.name;
  sql = openSql();
  dueno = await persona(browser, baseURL!, "qa6-dueno", info);
  await dueno.page.goto("/");
  await registerVerified(dueno, tracker, `Duena ${MARCA}`);

  const slug = `qa6-${RUN}-${proyecto.slice(0, 7).replace(/[^a-z]/g, "")}${proyecto.endsWith("iphone") ? "i" : ""}`;
  const alta = await dueno.post("/api/v1/panel/business", {
    name: `Estudio ${MARCA}`,
    slug,
    category: "barberia",
    phone: "+54 11 4555-1234",
    address: "Calle Ficticia 123, Ciudad Demo",
  });
  expect(alta.status, JSON.stringify(alta.json)).toBe(201);
  const id = alta.json.id as string;
  tracker.businessIds.push(id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: id })).status).toBe(200);

  const pro1 = (await dueno.get("/api/v1/panel/professionals")).json[0];
  const pro2 = await dueno.post("/api/v1/panel/professionals", { displayName: "Zulma QA" });
  expect(pro2.status, JSON.stringify(pro2.json)).toBe(201);
  const pros = [
    { id: pro1.id as string, nombre: pro1.displayName as string },
    { id: pro2.json.id as string, nombre: "Zulma QA" },
  ];

  const hoy = diaAR(Date.now());
  const diaLleno = sumar(hoy, 2);
  const diaCerrado = sumar(hoy, 3);
  const weekly = [0, 1, 2, 3, 4, 5, 6]
    .filter((d) => d !== weekdayDe(diaCerrado))
    .map((d) => (d === weekdayDe(diaLleno) ? { weekday: d, start: "10:00", end: "10:30" } : { weekday: d, start: "00:00", end: "23:30" }));
  for (const p of pros) {
    const r = await dueno.put(`/api/v1/panel/professionals/${p.id}/schedule`, { weekly });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
  }
  const servicio = async (name: string, priceCents: number) => {
    const r = await dueno.post("/api/v1/panel/services", { name, durationMin: 30, priceCents, professionalIds: pros.map((p) => p.id) });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json.id as string;
  };
  const corte = await servicio("Corte QA", 1_250_050);
  const consultar = await servicio("Color a medida", 0);
  negocio = { id, slug, pros, corte, consultar, diaLleno, diaCerrado };
});

test.afterAll(async () => {
  test.setTimeout(60_000);
  for (const c of contextos) await c.close().catch(() => undefined);
  if (demoTurnos.length > 0) {
    const clientes = await sql<{ client_id: string }[]>`select distinct client_id from appointment where id in ${sql(demoTurnos)}`;
    await sql`delete from notification where appointment_id in ${sql(demoTurnos)}`;
    await sql`delete from manage_token where appointment_id in ${sql(demoTurnos)}`;
    await sql`delete from appointment_change where appointment_id in ${sql(demoTurnos)}`;
    await sql`delete from appointment where id in ${sql(demoTurnos)}`;
    for (const { client_id } of clientes) {
      await sql`delete from client where id = ${client_id} and not exists (select 1 from appointment a where a.client_id = client.id)`;
    }
  }
  const outbox = path.join(process.cwd(), ".data", "outbox");
  for (const nombre of await readdir(outbox).catch(() => [] as string[])) {
    const archivo = path.join(outbox, nombre);
    if ((await readFile(archivo, "utf8").catch(() => "")).includes(MARCA)) await rm(archivo, { force: true });
  }
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

async function persona(browser: Browser, baseURL: string, label: string, info: TestInfo, extra: { timezoneId?: string } = {}) {
  const use = info.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    locale: "es-AR",
    timezoneId: extra.timezoneId ?? AR,
  });
  const page = await context.newPage();
  const actor = new Actor(label, `qa-${label}-${randomUUID().slice(0, 8)}@example.com`, context, page);
  actor.ip = ipFor(`${label}-${info.project.name}-${randomUUID().slice(0, 4)}`);
  await context.route("**/*", (route) => route.continue({ headers: { "x-real-ip": actor.ip, ...route.request().headers() } }));
  contextos.push(context);
  return actor;
}

async function axe(page: Page, pantalla: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const graves = r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  expect.soft(graves, `${pantalla}: axe`).toEqual([]);
}

async function sinDesborde(page: Page, pantalla: string) {
  const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, a: window.innerWidth }));
  expect.soft(m.s, `${pantalla}: scroll horizontal`).toBeLessThanOrEqual(m.a);
}

/** Relación de contraste WCAG entre dos colores CSS resueltos, calculada acá (no con el código de la app). */
function contraste(a: string, b: string) {
  const lum = (c: string) => {
    const [r, g, bl] = c.match(/[\d.]+/g)!.slice(0, 3).map((n) => Number(n) / 255);
    const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(bl!);
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

async function disponibilidad(request: APIRequestContext, slug: string, servicio: string, pro: string, from: string, days = 7) {
  const r = await request.get(`/api/v1/public/${slug}/availability?serviceId=${servicio}&professionalId=${pro}&from=${from}&days=${days}`, {
    headers: { "x-real-ip": ipNueva() },
  });
  return { status: r.status(), json: await r.json() };
}

async function reservar(request: APIRequestContext, cuerpo: Record<string, unknown>, slug = negocio.slug, ip = ipNueva()) {
  const r = await request.post(`/api/v1/public/${slug}/appointments`, {
    headers: { "x-real-ip": ip, "content-type": "application/json" },
    data: cuerpo,
  });
  return { status: r.status(), json: await r.json(), headers: r.headers() };
}

const pedido = (startsAt: string, extra: Record<string, unknown> = {}, phone = tel()) => ({
  serviceId: negocio.corte,
  professionalId: "any",
  startsAt,
  client: { name: `Cliente ${MARCA}`, phone, email: null },
  comment: null,
  acceptPrivacy: true,
  website: "",
  ...extra,
});

/** Primer hueco de un día abierto a partir de hoy + desde. */
async function hueco(request: APIRequestContext, desde: number, indice = 0, pro = "any") {
  const d = await disponibilidad(request, negocio.slug, negocio.corte, pro, sumar(diaAR(Date.now()), desde), 7);
  expect(d.status, JSON.stringify(d.json)).toBe(200);
  const dia = d.json.days.find((x: { slots: unknown[]; date: string }) => x.slots.length > indice && x.date !== negocio.diaLleno);
  return { dia: dia.date as string, startsAt: dia.slots[indice].startsAt as string, hora: horaAR(dia.slots[indice].startsAt) };
}

const urlDatos = (h: { dia: string; hora: string }, pro = "any") =>
  `/${negocio.slug}/reservar?servicio=${negocio.corte}&profesional=${pro}&dia=${h.dia}&hora=${encodeURIComponent(h.hora)}`;

async function completar(page: Page, nombre: string, telefono = tel(), email = "") {
  await page.getByLabel("Nombre y apellido").fill(nombre);
  await page.getByLabel("Teléfono").fill(telefono);
  if (email) await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Acepto que /).check();
}

async function confirmar(page: Page) {
  const espera = page.waitForResponse((r) => r.url().endsWith("/appointments") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  const r = await espera;
  return { status: r.status(), json: await r.json() };
}

/* ---------- Página pública ---------- */

const DEMOS = [
  { slug: "demo-barberia", color: "rgb(29, 78, 216)" },
  { slug: "demo-unas", color: "rgb(190, 24, 93)" },
  { slug: "demo-pestanas", color: "rgb(245, 230, 66)" },
];

for (const demo of DEMOS) {
  test(`página pública ${demo.slug}: color, contraste, precios, WhatsApp, próximo lugar, 360 px y axe`, async ({ browser, baseURL }, info) => {
    const p = await persona(browser, baseURL!, `qa6-pub`, info);
    const page = p.page;
    expect((await page.goto(`/${demo.slug}`))!.status()).toBe(200);
    const boton = page.locator(".publica .btn--marca:visible").first();
    await expect(boton).toBeVisible();
    const estilo = await boton.evaluate((el) => ({ fondo: getComputedStyle(el).backgroundColor, texto: getComputedStyle(el).color, alto: el.getBoundingClientRect().height }));
    expect(estilo.fondo).toBe(demo.color);
    expect(contraste(estilo.texto, estilo.fondo), "texto del botón sobre la marca").toBeGreaterThanOrEqual(4.5);
    expect(estilo.alto).toBeGreaterThanOrEqual(44);

    // El color "fuerte" (bordes, foco, texto de acento) tiene que llegar a 3:1 contra blanco y canvas.
    const fuerte = await page.locator(".publica").evaluate((el) => {
      const sonda = document.createElement("span");
      sonda.style.color = "var(--color-brand-strong)";
      el.append(sonda);
      const c = getComputedStyle(sonda).color;
      sonda.remove();
      return c;
    });
    expect(contraste(fuerte, "rgb(255,255,255)")).toBeGreaterThanOrEqual(3);
    expect(contraste(fuerte, "rgb(245,245,245)")).toBeGreaterThanOrEqual(3);

    for (const precio of await page.locator(".lista-servicios .precio").allTextContents()) {
      expect(precio.replace(/\s/g, " ")).toMatch(/^(\$ ?\d{1,3}(\.\d{3})*(,\d{2})?|Consultar)$/);
    }
    await expect(page.getByRole("link", { name: "Escribir por WhatsApp" }).first()).toHaveAttribute("href", /^https:\/\/wa\.me\/549\d{10}/);
    const talon = page.locator(".talon").first();
    await expect(talon).toContainText(/Próximo lugar libre/);
    await expect(talon).toContainText(/hora de Argentina/i);
    await expect(talon.locator("input, [role=radio], .radio-visual")).toHaveCount(0);

    await axe(page, demo.slug);
    await sinDesborde(page, demo.slug);
    await page.setViewportSize({ width: 360, height: 740 });
    await sinDesborde(page, `${demo.slug} 360`);
    await page.goto(`/${demo.slug}/reservar`);
    await expect(page.locator("main h1")).toBeVisible();
    await sinDesborde(page, `${demo.slug} reserva 360`);
  });
}

test("negocio propio: precios, Consultar, teléfono fijo sin botón de WhatsApp (CA-TEL-10)", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, `qa6-fijo`, info);
  await p.page.goto(`/${negocio.slug}`);
  const precios = (await p.page.locator(".lista-servicios .precio").allTextContents()).map((t) => t.replace(/\s/g, " "));
  expect([...precios].sort()).toEqual(["$ 12.500,50", "Consultar"]);
  await expect(p.page.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  await expect(p.page.locator('a[href^="https://wa.me"]')).toHaveCount(0);
  await expect(p.page.locator('a[href="tel:+541145551234"]')).toBeVisible();
  await axe(p.page, "pública propia");
});

test("404 real y sin marca para direcciones inexistentes", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, `qa6-404`, info);
  for (const ruta of [`/qa6-nada-${RUN}`, `/qa6-nada-${RUN}/reservar`, "/Qa6_Invalido", "/package.json"]) {
    const r = await p.page.goto(ruta);
    expect.soft(r!.status(), ruta).toBe(404);
    await expect(p.page.getByRole("heading", { name: "No encontramos este negocio" })).toBeVisible();
    await expect(p.page.locator(".publica, .barra-reserva")).toHaveCount(0);
  }
  await axe(p.page, "404");
  await sinDesborde(p.page, "404");
});

/* ---------- Disponibilidad ---------- */

test("grilla, anticipación mínima, días cerrados y llenos, y cantidad de lugares", async ({ browser, baseURL, request }, info) => {
  const hoy = diaAR(Date.now());
  const antes = Date.now();
  const d = await disponibilidad(request, negocio.slug, negocio.corte, "any", hoy);
  expect(d.status).toBe(200);
  for (const dia of d.json.days) {
    expect(dia.freeCount, dia.date).toBe(dia.slots.length);
    for (const slot of dia.slots) {
      expect(horaAR(slot.startsAt), "grilla de 30 min").toMatch(/:(00|30)$/);
      expect(slot.startsAt).toMatch(/-03:00$/);
    }
  }
  const primero = d.json.days.flatMap((x: { slots: { startsAt: string }[] }) => x.slots)[0];
  const margen = Date.parse(primero.startsAt) - antes;
  expect(margen).toBeGreaterThanOrEqual(120 * 60_000 - 5_000);
  expect(margen, "el primer hueco es la primera marca de grilla válida").toBeLessThan(151 * 60_000);

  // A mano, por debajo de la anticipación mínima y fuera de la grilla.
  const pronto = new Date(Math.ceil((Date.now() + 30 * 60_000) / 1_800_000) * 1_800_000).toISOString();
  const r = await reservar(request, pedido(pronto));
  expect([r.status, r.json.error.code]).toEqual([422, "OUTSIDE_BOOKING_WINDOW"]);
  const fuera = await reservar(request, pedido(`${sumar(hoy, 5)}T10:07:00-03:00`));
  expect([fuera.status, fuera.json.error.code]).toEqual([422, "OUTSIDE_WORKING_HOURS"]);

  // Llenar el único hueco del día corto (dos profesionales = dos turnos).
  const antesLleno = (await disponibilidad(request, negocio.slug, negocio.corte, "any", negocio.diaLleno, 2)).json.days;
  if (antesLleno[0].status === "open") {
    expect(antesLleno[0].freeCount).toBe(1);
    for (let i = 0; i < 2; i += 1) {
      const t = await reservar(request, pedido(`${negocio.diaLleno}T10:00:00-03:00`));
      expect(t.status, JSON.stringify(t.json)).toBe(201);
    }
  }
  const lleno = (await disponibilidad(request, negocio.slug, negocio.corte, "any", negocio.diaLleno, 2)).json.days;
  expect(lleno[0]).toMatchObject({ date: negocio.diaLleno, status: "full", freeCount: 0 });
  expect(lleno[1]).toMatchObject({ date: negocio.diaCerrado, status: "closed", freeCount: 0 });

  const p = await persona(browser, baseURL!, `qa6-dias`, info);
  const page = p.page;
  await page.goto(`/${negocio.slug}/reservar?servicio=${negocio.corte}&profesional=any&dia=${negocio.diaLleno}`);
  const radio = (dia: string) => page.locator(`.dia input[value="${dia}"]`);
  await expect(radio(negocio.diaLleno)).toHaveAccessibleName(/sin lugar/);
  await expect(radio(negocio.diaLleno)).toBeEnabled();
  await expect(radio(negocio.diaCerrado)).toBeDisabled();
  await expect(radio(negocio.diaCerrado)).toHaveAccessibleName(/cerrado/);
  await expect(page.locator("main")).toContainText("No quedan horarios el");
  await expect(page.locator("main")).toContainText("El próximo día con horarios es el");
  await axe(page, "día lleno");
  await page.getByRole("button", { name: /^Ver el / }).click();
  await expect(page.locator(".hora input").first()).toBeAttached();
  await expect(page.getByText("Horarios en hora de Argentina.")).toBeVisible();
  const elegido = await page.locator(".dia input:checked").getAttribute("value");
  const nota = await page.locator(".dia input:checked + .dia__caja .dia__nota").textContent();
  expect(Number(nota!.match(/\d+/)![0])).toBe(await page.locator(".hora input").count());
  expect(elegido! > negocio.diaCerrado).toBe(true);
  await sinDesborde(page, "horarios");
});

test("cliente en otra zona horaria ve horas argentinas (HU-DIS-05)", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 6, 20);
  const p = await persona(browser, baseURL!, `qa6-tz`, info, { timezoneId: "Asia/Tokyo" });
  await p.page.goto(`/${negocio.slug}/reservar?servicio=${negocio.corte}&profesional=any&dia=${h.dia}`);
  await expect(p.page.locator(`.hora input[value="${h.hora}"]`)).toBeAttached();
  await expect(p.page.locator(".hora input").first()).toHaveAttribute("value", "00:00");
  await expect(p.page.getByText("Horarios en hora de Argentina.")).toBeVisible();
});

/* ---------- Reserva ---------- */

test("'cualquiera' asigna al menos cargado; confirmación, .ics, emails y D-47", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 7, 4);
  // El profesional 1 (primero por orden) ya tiene un turno ese día: "cualquiera" tiene que asignar a Zulma.
  const previo = await reservar(request, pedido(`${h.dia}T15:00:00-03:00`, { professionalId: negocio.pros[0]!.id }));
  expect(previo.status, JSON.stringify(previo.json)).toBe(201);

  const p = await persona(browser, baseURL!, `qa6-res`, info);
  const page = p.page;
  const telefono = tel();
  const email = `qa6-a-${RUN}-${proyecto}@example.com`;
  const nombre = `Ana ${MARCA}`;
  await page.goto(urlDatos(h));
  await expect(page.locator("main h1")).toHaveText("Tus datos");
  await completar(page, nombre, telefono, email);
  await page.getByLabel("Comentario").fill("Llego 5 min antes <b>ok</b>");
  const r = await confirmar(page);
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  expect(r.json.professional.displayName).toBe("Zulma QA");
  expect(r.json.emailSent).toBe(true);
  await expect(page.locator("main h1")).toHaveText("Te esperamos, Ana");
  await expect(page.locator("main")).toContainText("Zulma QA");
  await expect(page.locator("main")).toContainText("Hora de Argentina");
  await expect(page.locator("main")).toContainText(email);
  await expect(page.locator('a[href^="https://wa.me"]')).toHaveCount(0);
  await axe(page, "confirmación");
  await sinDesborde(page, "confirmación");

  const descarga = page.waitForEvent("download");
  await page.getByRole("button", { name: "Agregar a mi calendario" }).click();
  const ics = (await readFile((await (await descarga).path())!, "utf8")).replace(/\r\n /g, "");
  const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
  expect(ics).toContain(`DTSTART:${utc(h.startsAt)}`);
  expect(ics).toContain(`DTEND:${utc(new Date(Date.parse(h.startsAt) + 30 * 60_000).toISOString())}`);
  expect(ics).toContain(`SUMMARY:Corte QA en Estudio ${MARCA}`);
  expect(ics).toContain("LOCATION:Calle Ficticia 123\\, Ciudad Demo");

  const [conf, ...resto] = await messagesTo(email);
  expect(resto).toHaveLength(0);
  for (const parte of [`Estudio ${MARCA}`, "Corte QA", "Zulma QA", h.hora, "30 min", "12.500,50", "Calle Ficticia 123", "+54 11 4555-1234"]) {
    expect.soft(conf!.text, `confirmación: ${parte}`).toContain(parte);
  }
  const avisos = (await messagesTo(dueno.email)).filter((m) => m.text.includes(nombre));
  expect(avisos.length, "aviso al negocio (HU-EML-05)").toBe(1);
  // Literal propio (tel() da "11 7NNN-NNNN"): lo esperado no se calcula con el formateador de la app.
  expect(avisos[0]!.text).toContain(`+54 9 ${telefono}`);
  expect(avisos[0]!.html).not.toContain("<b>ok</b>");

  // D-47: mismo teléfono, otro nombre y email: el email usa los del turno y la ficha no cambia.
  const email2 = `qa6-b-${RUN}-${proyecto}@example.com`;
  const otro = await reservar(
    request,
    pedido(`${h.dia}T18:00:00-03:00`, { client: { name: `Berta ${MARCA}`, phone: telefono, email: email2 } }),
  );
  expect(otro.status, JSON.stringify(otro.json)).toBe(201);
  const [conf2] = await messagesTo(email2);
  expect(conf2, "confirmación al email de este pedido").toBeTruthy();
  expect(await messagesTo(email)).toHaveLength(1);
  const [turno] = await sql<{ client_name: string; client_email: string; ficha: string; ficha_email: string }[]>`
    select a.client_name, a.client_email, c.name as ficha, c.email as ficha_email
    from appointment a join client c on c.id = a.client_id where a.id = ${otro.json.appointmentId}`;
  expect(turno).toEqual({ client_name: `Berta ${MARCA}`, client_email: email2, ficha: nombre, ficha_email: email });
});

test("cliente con teléfono fijo puede reservar (CA-TEL-10)", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 8, 2);
  const p = await persona(browser, baseURL!, `qa6-cfijo`, info);
  await p.page.goto(urlDatos(h));
  await completar(p.page, `Fito ${MARCA}`, "+54 11 4666-7788");
  const r = await confirmar(p.page);
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  await expect(p.page.locator('a[href*="1146667788"]')).toHaveCount(0);
  const [fila] = await sql<{ phone_e164: string }[]>`
    select c.phone_e164 from appointment a join client c on c.id = a.client_id where a.id = ${r.json.appointmentId}`;
  expect(fila!.phone_e164).toBe("+541146667788");
});

test("409 conserva todo lo escrito; validación junto al campo; 422 real tras un bloqueo", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 9, 6);
  const p = await persona(browser, baseURL!, `qa6-409`, info);
  const page = p.page;
  await page.goto(urlDatos(h, negocio.pros[0]!.id));
  await expect(page.locator("main h1")).toHaveText("Tus datos");

  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByLabel("Nombre y apellido")).toHaveAttribute("aria-invalid", "true");
  await completar(page, `Caro ${MARCA}`, "5555-0000", "mal@");
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByLabel("Teléfono")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await axe(page, "datos con errores");

  const telefono = tel();
  await completar(page, `Caro ${MARCA}`, telefono, `caro-${RUN}@example.com`);
  await page.getByLabel("Comentario").fill("Texto que no se tiene que perder");
  const t = await reservar(request, pedido(h.startsAt, { professionalId: negocio.pros[0]!.id }));
  expect(t.status).toBe(201);
  const r = await confirmar(page);
  expect([r.status, r.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
  await expect(page.locator("main h1")).toHaveText("Ese horario ya no está disponible");
  await axe(page, "409");
  await page.getByRole("button", { name: "Elegir otro día" }).click();
  await page.locator(".hora input").first().check({ force: true });
  await page.getByRole("button", { name: /^Seguir con el / }).click();
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(`Caro ${MARCA}`);
  await expect(page.getByLabel("Teléfono")).toHaveValue(telefono);
  await expect(page.getByLabel("Comentario")).toHaveValue("Texto que no se tiene que perder");

  // 422 real: el dueño bloquea ese momento mientras el cliente está en el formulario.
  const hora = new URL(page.url()).searchParams.get("hora")!;
  const dia = new URL(page.url()).searchParams.get("dia")!;
  const inicio = Date.parse(`${dia}T${hora}:00-03:00`);
  const bloqueo = await dueno.post("/api/v1/panel/time-off", {
    kind: "bloqueo",
    professionalId: negocio.pros[0]!.id,
    startsAt: new Date(inicio).toISOString(),
    endsAt: new Date(inicio + 3_600_000).toISOString(),
  });
  expect(bloqueo.status, JSON.stringify(bloqueo.json)).toBe(201);
  const b = await confirmar(page);
  expect([b.status, b.json.error.code]).toEqual([422, "OUTSIDE_WORKING_HOURS"]);
  await expect(page.getByRole("alert").filter({ hasText: "Ese horario no está disponible" })).toBeVisible();
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(`Caro ${MARCA}`);
  expect((await dueno.del(`/api/v1/panel/time-off/${bloqueo.json.id}`)).status).toBe(204);
});

test("límite de 3 turnos futuros por teléfono: el cuarto se explica en pantalla", async ({ browser, baseURL, request }, info) => {
  const telefono = tel();
  for (let i = 0; i < 3; i += 1) {
    const h = await hueco(request, 10, 2 * i);
    const t = await reservar(request, pedido(h.startsAt, {}, telefono));
    expect(t.status, JSON.stringify(t.json)).toBe(201);
  }
  const h = await hueco(request, 11, 3);
  const p = await persona(browser, baseURL!, `qa6-lim`, info);
  await p.page.goto(urlDatos(h));
  await completar(p.page, `Lia ${MARCA}`, telefono);
  const r = await confirmar(p.page);
  expect([r.status, r.json.error.code]).toEqual([422, "TOO_MANY_FUTURE_APPOINTMENTS"]);
  await expect(p.page.getByRole("alert").filter({ hasText: "No podemos reservar otro turno con este teléfono" })).toBeVisible();
  await expect(p.page.getByLabel("Teléfono")).toHaveValue(telefono);
  await axe(p.page, "límite de turnos");
});

test("doble clic, recarga, atrás y parámetros basura en la dirección", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 12, 5);
  const p = await persona(browser, baseURL!, `qa6-dbl`, info);
  const page = p.page;
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.goto(`/${negocio.slug}`);
  await page.goto(urlDatos(h));
  const nombre = `Doble ${MARCA} 😀 O'Brien`;
  await completar(page, nombre);
  let posts = 0;
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/appointments") && (posts += 1));
  await page.getByRole("button", { name: "Confirmar turno" }).dblclick();
  await expect(page.locator("main h1")).toHaveText("Te esperamos, Doble");
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from appointment where business_id = ${negocio.id} and client_name = ${nombre}`;
  expect([posts, n]).toEqual([1, 1]);

  await page.goBack();
  await expect(page.locator("main h1")).toBeVisible();
  await page.reload();
  await expect(page.locator("main h1")).toBeVisible();

  for (const q of ["servicio=zzz&profesional=zzz&dia=hoy&hora=99:99", `servicio=${negocio.corte}&profesional=any&dia=2001-01-01`, `servicio=${negocio.corte}&profesional=any&dia=2099-02-30&hora=10:00`]) {
    const r = await page.goto(`/${negocio.slug}/reservar?${q}`);
    expect(r!.status()).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
  }
  expect(errores).toEqual([]);
});

test("423: negocio suspendido (solo ese id)", async ({ browser, baseURL, request }, info) => {
  const h = await hueco(request, 13, 5);
  const p = await persona(browser, baseURL!, `qa6-susp`, info);
  const page = p.page;
  await page.goto(urlDatos(h));
  await completar(page, `Susi ${MARCA}`);
  const [sub] = await sql<{ id: string; status: string }[]>`select id, status from subscription where business_id = ${negocio.id}`;
  await sql`update subscription set status = 'suspendida' where id = ${sub!.id}`;
  try {
    const r = await confirmar(page);
    expect([r.status, r.json.error.code]).toEqual([423, "BOOKING_UNAVAILABLE"]);
    await expect(page.getByRole("heading", { name: /no .*turnos online/i })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/deuda|pago|suspend|suscrip|venci/i);
    await axe(page, "423");
    const d = await disponibilidad(request, negocio.slug, negocio.corte, "any", h.dia);
    expect(d.status).toBe(423);
    const dto = await (await request.get(`/api/v1/public/${negocio.slug}`, { headers: { "x-real-ip": ipNueva() } })).json();
    expect(dto).toMatchObject({ bookingOpen: false, bookingClosedReason: "unavailable", nextFreeSlot: null });
  } finally {
    await sql`update subscription set status = ${sub!.status} where id = ${sub!.id}`;
  }
});

test("reserva completa SOLO con teclado, con foco visible", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, `qa6-kb`, info);
  const page = p.page;
  await page.goto("/demo-pestanas");
  const sinFoco: string[] = [];

  /** Tabula hasta que el elemento enfocado cumpla; anota los que no muestran el foco. */
  async function tabHasta(cumple: (e: { tag: string; type: string; texto: string; name: string }) => boolean, que: string) {
    for (let i = 0; i < 80; i += 1) {
      await page.keyboard.press("Tab");
      const e = await page.evaluate(() => {
        const el = document.activeElement as HTMLInputElement;
        const visibles = [el, el.nextElementSibling, el.closest("label")].filter(Boolean) as HTMLElement[];
        const foco = visibles.some((v) => {
          const s = getComputedStyle(v);
          return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
        });
        return { tag: el.tagName, type: el.type ?? "", texto: (el.textContent ?? "").trim(), name: el.name ?? "", foco };
      });
      if (!e.foco && e.tag !== "BODY") sinFoco.push(`${e.tag} ${e.type} ${e.name} ${e.texto.slice(0, 30)}`);
      if (cumple(e)) return e;
    }
    throw new Error(`Con Tab no se llega a: ${que}`);
  }

  await tabHasta((e) => e.tag === "A" && /Reservar turno|Ver otros días/.test(e.texto), "Reservar");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/demo-pestanas\/reservar/);
  await expect(page.locator("main h1:visible")).toHaveText(/./);
  if (!/servicio=/.test(page.url())) {
    await tabHasta((e) => e.name === "servicio", "servicio");
    await page.keyboard.press("Space");
    await tabHasta((e) => e.texto === "Seguir", "Seguir");
    await page.keyboard.press("Enter");
    await expect(page.locator("main h1:visible")).toHaveText("¿Con quién?");
    await tabHasta((e) => e.name === "profesional", "profesional");
    await page.keyboard.press("Space");
    await tabHasta((e) => e.texto === "Seguir", "Seguir");
    await page.keyboard.press("Enter");
    await expect(page.locator("main h1:visible")).toHaveText("¿Qué día te queda bien?");
    await expect(page.locator(".hora input").first()).toBeAttached();
    const inicial = await page.locator(".dia input:checked").getAttribute("value");
    await tabHasta((e) => e.name === "dia", "día");
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".dia input:checked")).not.toHaveAttribute("value", inicial!);
    await expect(page.locator(".hora input").first()).toBeAttached();
    await tabHasta((e) => e.name === "hora", "hora");
    await page.keyboard.press("Space");
    await tabHasta((e) => e.texto.startsWith("Seguir con el"), "Seguir con el");
    await page.keyboard.press("Enter");
  }
  await expect(page.locator("main h1:visible")).toHaveText("Tus datos");
  await tabHasta((e) => e.name === "nombre", "nombre");
  await page.keyboard.type(`Tecla ${MARCA}`);
  await tabHasta((e) => e.name === "telefono", "teléfono");
  await page.keyboard.type(tel());
  await tabHasta((e) => e.name === "privacidad", "privacidad");
  await page.keyboard.press("Space");
  await tabHasta((e) => e.texto === "Confirmar turno", "Confirmar turno");
  const espera = page.waitForResponse((r) => r.url().endsWith("/appointments") && r.request().method() === "POST");
  await page.keyboard.press("Enter");
  const r = await espera;
  const json = await r.json();
  expect(r.status(), JSON.stringify(json)).toBe(201);
  demoTurnos.push(json.appointmentId);
  await expect(page.locator("main h1:visible")).toHaveText("Te esperamos, Tecla");
  await expect(page.locator("main h1:visible")).toBeFocused();
  await tabHasta((e) => /Agregar a mi calendario/.test(e.texto), "calendario");
  expect(sinFoco, "elementos sin foco visible").toEqual([]);
});

/* ---------- Concurrencia y abuso (una sola vez) ---------- */

test("HU-DIS-06: 20 reservas simultáneas por HTTP; límite de 10 por IP", async ({ request }, info) => {
  test.skip(info.project.name !== "escritorio", "HTTP puro: una vez alcanza");
  test.setTimeout(120_000);
  const h = await hueco(request, 14, 8);
  const fijo = await Promise.all(Array.from({ length: 20 }, () => reservar(request, pedido(h.startsAt, { professionalId: negocio.pros[0]!.id }))));
  const cuenta = (rs: { status: number }[]) => rs.reduce<Record<number, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
  console.log("[DIS-06 profesional fijo]", JSON.stringify(cuenta(fijo)));
  expect(cuenta(fijo)).toEqual({ 201: 1, 409: 19 });
  for (const r of fijo.filter((x) => x.status === 409)) {
    expect(r.json.error.code).toBe("SLOT_TAKEN");
    expect(r.json.availability.days).toHaveLength(1);
    expect(JSON.stringify(r.json)).not.toContain(MARCA);
  }
  const h2 = await hueco(request, 15, 8);
  const cualquiera = await Promise.all(Array.from({ length: 20 }, () => reservar(request, pedido(h2.startsAt))));
  console.log("[DIS-06 cualquiera, 2 profesionales]", JSON.stringify(cuenta(cualquiera)));
  expect(cuenta(cualquiera)).toEqual({ 201: 2, 409: 18 });
  const filas = await sql<{ starts_at: Date; n: number; pros: number }[]>`
    select starts_at, count(*)::int as n, count(distinct professional_id)::int as pros from appointment
    where business_id = ${negocio.id} and starts_at in (${h.startsAt}, ${h2.startsAt}) group by starts_at order by starts_at`;
  expect(filas.map((f) => [f.n, f.pros])).toEqual([[1, 1], [2, 2]]);

  const ip = ipNueva();
  const h3 = await hueco(request, 16, 0);
  const rafaga = [];
  for (let i = 0; i < 11; i += 1) rafaga.push(await reservar(request, pedido(h3.startsAt, { acceptPrivacy: false }), negocio.slug, ip));
  expect(rafaga.at(-1)!.status).toBe(429);
  expect(rafaga.at(-1)!.headers["retry-after"]).toBeTruthy();
});

/* ---------- Panel en celular (regresión 4-5) ---------- */

test("panel en celular: campos de 16px, objetivos de 44px, barra inferior, sin desborde y axe", async () => {
  test.skip(!esMovil(), "solo celular");
  test.setTimeout(120_000);
  const page = dueno.page;
  const servicios = `/panel/servicios/${negocio.corte}`;
  const rutas = [
    "/panel",
    "/panel/agenda",
    "/panel/clientes",
    "/panel/servicios",
    "/panel/servicios/nuevo",
    servicios,
    "/panel/equipo",
    `/panel/equipo/${negocio.pros[1]!.id}`,
    "/panel/horarios",
    "/panel/bloqueos",
    "/panel/pagina",
    "/panel/configuracion",
    "/panel/mas",
  ];
  for (const ruta of rutas) {
    const r = await page.goto(ruta);
    expect.soft(r!.status(), ruta).toBe(200);
    await page.waitForLoadState("networkidle");
    await expect.soft(page.locator("main h1").first(), ruta).toBeAttached();
    const problemas = await page.evaluate(() => {
      const out: string[] = [];
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[aria-hidden=true], .sr-only, nextjs-portal");
      };
      for (const el of document.querySelectorAll<HTMLInputElement>("input, select, textarea")) {
        if (!visible(el) || ["checkbox", "radio", "range", "file", "color", "hidden"].includes(el.type)) continue;
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px < 16) out.push(`campo ${el.name || el.id} ${px}px`);
      }
      const nodos = document.querySelectorAll<HTMLElement>("button, a.btn, input, select, textarea, .app-tabs a, .app-cabecera a");
      for (const el of nodos) {
        if (!visible(el)) continue;
        let alto = el.getBoundingClientRect().height;
        if (el.matches("input[type=checkbox], input[type=radio], input[type=file], input[type=color]")) {
          alto = Math.max(alto, el.closest("label")?.getBoundingClientRect().height ?? 0);
        }
        if (alto < 43.5) out.push(`${el.tagName} "${(el.textContent || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 30)}" ${Math.round(alto)}px`);
      }
      return out;
    });
    expect.soft(problemas, `${ruta}: campos y objetivos`).toEqual([]);
    const tabs = page.locator(".app-tabs a");
    await expect.soft(tabs, `${ruta}: barra inferior`).toHaveCount(4);
    const caja = await page.locator(".app-tabs").boundingBox();
    expect.soft(caja && caja.y + caja.height, `${ruta}: barra pegada abajo`).toBeCloseTo(page.viewportSize()!.height, -1);
    await sinDesborde(page, ruta);
    await axe(page, ruta);
  }
});

/* ---------- Cambios del dueño en la página pública ---------- */

test("HU-COL-02: después de guardar el color, la página pública lo usa en la siguiente carga", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, `qa6-color`, info);
  const color = () => p.page.locator(".barra-reserva a").evaluate((el) => getComputedStyle(el).backgroundColor);
  await p.page.goto(`/${negocio.slug}`);
  const antes = await color();
  const nuevo = antes === "rgb(4, 120, 87)" ? { hex: "#b45309", rgb: "rgb(180, 83, 9)" } : { hex: "#047857", rgb: "rgb(4, 120, 87)" };
  const put = await dueno.put("/api/v1/panel/business/brand", { brandColor: nuevo.hex });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
  await p.page.reload();
  expect(await color(), "color en la siguiente carga").toBe(nuevo.rgb);
});

test("HU-COL-02: nombre, precio y pausa guardados se ven en la siguiente carga", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, `qa6-cache`, info);
  const page = p.page;
  const precios = async () => (await page.locator(".lista-servicios").textContent())!.replace(/\s/g, " ");
  // Primera carga: deja la página en la caché con los datos viejos.
  await page.goto(`/${negocio.slug}`);
  expect(await precios()).toContain("12.500,50");
  try {
    expect((await dueno.patch("/api/v1/panel/business", { name: `Nuevo ${MARCA}` })).status).toBe(200);
    await page.reload();
    await expect(page.locator("main h1")).toHaveText(`Nuevo ${MARCA}`);

    expect((await dueno.patch(`/api/v1/panel/services/${negocio.corte}`, { priceCents: 999_900 })).status).toBe(200);
    await page.reload();
    expect(await precios()).toContain("9.999");

    expect((await dueno.patch("/api/v1/panel/business", { onlineBookingEnabled: false })).status).toBe(200);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Por ahora no tomamos turnos online" })).toBeVisible();
    await expect(page.locator(".barra-reserva")).toHaveCount(0);
  } finally {
    await dueno.patch("/api/v1/panel/business", { name: `Estudio ${MARCA}`, onlineBookingEnabled: true });
    await dueno.patch(`/api/v1/panel/services/${negocio.corte}`, { priceCents: 1_250_050 });
  }
  await page.reload();
  // En escritorio la barra está en el DOM pero oculta: se comprueba que vuelve a existir.
  await expect(page.locator(".barra-reserva a")).toHaveCount(1);
  expect(await precios()).toContain("12.500,50");
});

test("panel: estados de error de los formularios sin violaciones de axe", async () => {
  test.setTimeout(90_000);
  const page = dueno.page;
  const casos: [string, () => Promise<void>][] = [
    ["/panel/servicios/nuevo", async () => page.getByRole("button", { name: /Guardar|Crear/ }).first().click()],
    ["/panel/configuracion", async () => {
      await page.getByLabel("Nombre", { exact: true }).fill("");
      await page.getByRole("button", { name: /^Guardar/ }).first().click();
    }],
    [`/panel/servicios/${negocio.corte}`, async () => {
      await page.getByLabel("Nombre", { exact: true }).fill("");
      await page.getByRole("button", { name: /Guardar/ }).first().click();
    }],
  ];
  for (const [ruta, provocar] of casos) {
    await page.goto(ruta);
    await page.waitForLoadState("networkidle");
    await provocar();
    await expect.soft(page.locator(".msj-error").first(), ruta).toBeVisible();
    await axe(page, `${ruta} con errores`);
  }
});

test("CL-16: la dirección con mayúsculas termina en la normalizada", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, "qa6-mayus", info);
  await p.page.goto("/Demo-Barberia");
  await expect(p.page).toHaveURL(/\/demo-barberia$/);
});

test("negocio sin servicios: estado vacío; nombres largos sin espacios no desbordan a 360 px", async ({ browser, baseURL }, info) => {
  const slug = `${negocio.slug}-v`;
  const alta = await dueno.post("/api/v1/panel/business", { name: "W".repeat(60), slug, category: "otro", phone: "11 4444-0000" });
  expect(alta.status, JSON.stringify(alta.json)).toBe(201);
  tracker.businessIds.push(alta.json.id);
  const p = await persona(browser, baseURL!, "qa6-vacio", info);
  await p.page.setViewportSize({ width: 360, height: 740 });
  try {
    await p.page.goto(`/${slug}`);
    await expect(p.page.getByRole("heading", { name: "Este negocio todavía no tiene turnos disponibles" })).toBeVisible();
    await expect(p.page.locator(".barra-reserva")).toHaveCount(0);
    await axe(p.page, "vacío");
    await sinDesborde(p.page, "nombre largo");
    await p.page.goto(`/${slug}/reservar`);
    await expect(p.page.getByRole("heading", { name: "Este negocio todavía no tiene turnos disponibles" })).toBeVisible();
    await sinDesborde(p.page, "nombre largo, reserva");
  } finally {
    expect((await dueno.put("/api/v1/panel/active-business", { businessId: negocio.id })).status).toBe(200);
  }
});
