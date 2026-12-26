import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { campos16, nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Página pública y reserva (etapa 6) con los negocios demo del seed y negocios propios creados por la API.
 * Cada turno creado en un negocio demo se anota y se borra por id al final (con su cliente y notificaciones).
 * Con CAPTURAS=1 guarda capturas publica-* y reserva-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const OUTBOX = path.join(process.cwd(), ".data", "outbox");
const MARCA = `Fe${RUN}`;

const tracker = new Tracker();
const turnos: string[] = [];
const actores: Actor[] = [];
let sql: Sql;
let telefono = Number(String(Date.now()).slice(-6));

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  if (turnos.length > 0) {
    const clientes = await sql<{ client_id: string }[]>`select distinct client_id from appointment where id in ${sql(turnos)}`;
    await sql`delete from notification where appointment_id in ${sql(turnos)}`;
    await sql`delete from appointment_change where appointment_id in ${sql(turnos)}`;
    await sql`delete from manage_token where appointment_id in ${sql(turnos)}`;
    await sql`delete from appointment where id in ${sql(turnos)}`;
    const ids = clientes.map((c) => c.client_id);
    if (ids.length > 0) {
      await sql`delete from client where id in ${sql(ids)} and not exists (select 1 from appointment a where a.client_id = client.id)`;
    }
    const [{ quedan }] = await sql<{ quedan: number }[]>`select count(*)::int as quedan from appointment where id in ${sql(turnos)}`;
    expect(quedan).toBe(0);
  }
  try {
    for (const nombre of await readdir(OUTBOX)) {
      const archivo = path.join(OUTBOX, nombre);
      if ((await readFile(archivo, "utf8")).includes(MARCA)) await rm(archivo, { force: true });
    }
  } catch {
    // Sin bandeja de salida no hay nada que limpiar.
  }
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

const esMovil = (info: TestInfo) => info.project.name.startsWith("movil");
const anchoDe = (info: TestInfo) => info.project.use.viewport?.width ?? 0;

function nuevoTelefono(): string {
  telefono += 1;
  const n = String(telefono % 10_000_000).padStart(7, "0");
  return `11 6${n.slice(0, 3)}-${n.slice(3)}`;
}

async function capturar(page: Page, nombre: string, info: TestInfo) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  const estilo = await page.addStyleTag({
    content: ".barra-reserva,.flujo-cabecera,.acciones-paso{position:static!important}nextjs-portal{display:none!important}",
  });
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${anchoDe(info)}.png`));
  await estilo.evaluate((el) => (el as HTMLElement).remove());
}

/** axe sin violaciones serias, sin scroll horizontal y, en el celular, 44px y campos de 16px. */
async function revisar(page: Page, nombre: string, info: TestInfo) {
  await expect(page.locator("[role=status] .esqueleto")).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeAttached();
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (esMovil(info)) {
    await objetivos44(page, nombre);
    await campos16(page, nombre);
  }
  await capturar(page, nombre, info);
}

/** El cambio de paso se anuncia: "Paso N de M" en una región de estado y el foco en el título. */
async function enPaso(page: Page, titulo: string | RegExp, paso: string) {
  const h1 = page.locator("main h1");
  await expect(h1).toHaveText(titulo);
  await expect(h1).toBeFocused();
  await expect(page.locator(".flujo-cabecera [role=status]")).toHaveText(paso);
}

async function elegirOpcion(page: Page, nombre: string) {
  await page
    .locator("label.opcion")
    .filter({ has: page.locator(".opcion__titulo", { hasText: new RegExp(`^${nombre}$`) }) })
    .click();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
}

async function elegirDiaYHora(page: Page, indiceDia = 0) {
  const dias = page.locator(".dia input:not([disabled])");
  await expect(dias.first()).toBeAttached();
  await dias.nth(indiceDia).click({ force: true });
  await expect(dias.nth(indiceDia)).toBeChecked();
  const horas = page.locator(".hora input");
  await expect(horas.first()).toBeAttached();
  await expect(page.getByText("Horarios en hora de Argentina.")).toBeVisible();
  await horas.first().check({ force: true });
  await page.getByRole("button", { name: /^Seguir con el / }).click();
}

async function completarDatos(page: Page, nombre: string, tel = nuevoTelefono()) {
  await page.getByLabel("Nombre y apellido").fill(nombre);
  await page.getByLabel("Teléfono").fill(tel);
  await page.getByLabel(/^Acepto que /).check();
  return tel;
}

async function confirmar(page: Page) {
  const respuesta = page.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  const r = await respuesta;
  const json = await r.json().catch(() => null);
  if (r.status() === 201 && json?.appointmentId) turnos.push(json.appointmentId);
  return { status: r.status(), json };
}

async function honeypotOculto(page: Page) {
  const trampa = page.locator("input[name=website]");
  await expect(trampa).toHaveAttribute("autocomplete", "off");
  await expect(trampa).toHaveAttribute("tabindex", "-1");
  await expect(trampa).toHaveAttribute("aria-hidden", "true");
  await expect(trampa).not.toBeInViewport();
}

const DEMOS = [
  { slug: "demo-barberia", servicio: "Corte", profesional: "Cualquiera con lugar", pasos: 5 },
  { slug: "demo-unas", servicio: "Esmaltado semipermanente", profesional: null, pasos: 4 },
  { slug: "demo-pestanas", servicio: "Lifting de pestanas", profesional: "Cualquiera con lugar", pasos: 5 },
] as const;

for (const demo of DEMOS) {
  test(`reserva completa en ${demo.slug}`, async ({ browser, baseURL }, info) => {
    const persona = await nuevaPersona(browser, baseURL!, `res-${demo.slug}-${esMovil(info) ? "m" : "d"}`, info);
    actores.push(persona);
    const page = persona.page;
    const corto = demo.slug.replace("demo-", "");

    await test.step("página pública", async () => {
      const r = await page.goto(`/${demo.slug}`);
      expect(r?.status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Servicios" })).toBeVisible();
      await expect(page.locator("#proximo-titulo")).toHaveText(/Próximo lugar libre|No quedan lugares/);
      await expect(page.locator(".talon input, .talon [role=radio], .talon__marca")).toHaveCount(0);
      const color = await page.locator(".publica").evaluate((el) => getComputedStyle(el).getPropertyValue("--color-brand").trim());
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
      await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/549/);
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Reservá tu turno/);
      await revisar(page, `publica-${corto}`, info);
    });

    await test.step("servicio", async () => {
      await page.goto(`/${demo.slug}/reservar`);
      await expect(page.locator("main h1")).toHaveText("¿Qué te querés hacer?");
      await expect(page.locator(".flujo-cabecera [role=status]")).toHaveText(`Paso 1 de ${demo.pasos}`);
      if (demo.slug === "demo-barberia") await revisar(page, "reserva-servicio", info);
      else await revisarAxe(page, `${demo.slug} servicio`);
      await elegirOpcion(page, demo.servicio);
    });

    if (demo.profesional) {
      await test.step("profesional", async () => {
        await enPaso(page, "¿Con quién?", `Paso 2 de ${demo.pasos}`);
        await expect(page).toHaveURL(/servicio=/);
        if (demo.slug === "demo-barberia") await revisar(page, "reserva-profesional", info);
        else await revisarAxe(page, `${demo.slug} profesional`);
        await elegirOpcion(page, demo.profesional!);
      });
    }

    await test.step("día y hora", async () => {
      await enPaso(page, "¿Qué día te queda bien?", `Paso ${demo.pasos - 2} de ${demo.pasos}`);
      await expect(page).toHaveURL(demo.profesional ? /profesional=any/ : /servicio=/);
      if (!demo.profesional) await expect(page).not.toHaveURL(/profesional=/);
      await expect(page.locator(".dia").first()).toBeVisible();
      await expect(page.locator(".dia__nota").first()).toHaveText(/lugar|sin lugar|cerrado/);
      if (demo.slug === "demo-barberia") await revisar(page, "reserva-horario", info);
      else await revisarAxe(page, `${demo.slug} horario`);
      await elegirDiaYHora(page, 1);
    });

    await test.step("datos", async () => {
      await enPaso(page, "Tus datos", `Paso ${demo.pasos - 1} de ${demo.pasos}`);
      await expect(page).toHaveURL(/dia=\d{4}-\d{2}-\d{2}&hora=\d{2}%3A\d{2}/);
      await honeypotOculto(page);
      if (demo.slug === "demo-barberia") {
        await page.getByRole("button", { name: "Confirmar turno" }).click();
        await expect(page.getByText("Escribí tu nombre (al menos 2 letras).")).toBeVisible();
        await expect(page.getByLabel("Nombre y apellido")).toBeFocused();
        await revisar(page, "reserva-datos-error", info);
      }
      await completarDatos(page, `Ana ${MARCA}`);
      if (demo.slug === "demo-barberia") await revisar(page, "reserva-datos", info);
      else await revisarAxe(page, `${demo.slug} datos`);
      const r = await confirmar(page);
      expect(r.status, JSON.stringify(r.json)).toBe(201);
    });

    await test.step("confirmación con .ics y el link de gestión destacado (sin email, F13)", async () => {
      await expect(page.locator("main h1")).toHaveText("Te esperamos, Ana");
      await expect(page.locator("main h1")).toBeFocused();
      await expect(page.locator(".flujo-cabecera [role=status]")).toHaveText("Listo");
      const caja = page.locator(".link-guardar");
      await expect(caja.getByRole("heading")).toHaveText("Guardá este link: con él podés cambiar o cancelar tu turno.");
      await expect(caja.getByRole("link", { name: "Ver, cancelar o reprogramar tu turno" })).toHaveAttribute("href", /^\/gestion\/[A-Za-z0-9_-]{43}$/);
      await expect(caja.getByRole("button", { name: "Copiar link" })).toBeVisible();
      const descarga = page.waitForEvent("download");
      await page.getByRole("button", { name: "Agregar a mi calendario" }).click();
      const archivo = await descarga;
      expect(archivo.suggestedFilename()).toMatch(new RegExp(`^turno-${demo.slug}-\\d{4}-\\d{2}-\\d{2}\\.ics$`));
      const ics = await readFile((await archivo.path())!, "utf8");
      expect(ics).toContain("BEGIN:VCALENDAR");
      expect(ics).toMatch(/DTSTART:\d{8}T\d{6}Z/);
      expect(ics).not.toMatch(/https?:\/\//);
      if (demo.slug === "demo-barberia") await revisar(page, "reserva-confirmacion", info);
      else await revisarAxe(page, `${demo.slug} confirmación`);
    });
  });
}

test("409 real: dos personas toman el mismo horario y la segunda conserva sus datos", async ({ browser, baseURL, request }, info) => {
  const s = esMovil(info) ? "m" : "d";
  const ana = await nuevaPersona(browser, baseURL!, `res-409-ana-${s}`, info);
  const beto = await nuevaPersona(browser, baseURL!, `res-409-beto-${s}`, info);
  actores.push(ana, beto);

  const negocio = await (await request.get("/api/v1/public/demo-barberia", { headers: { "x-real-ip": ana.ip } })).json();
  const servicio = negocio.services.find((x: { name: string }) => x.name === "Corte y barba");
  const pro = negocio.professionals[0].id as string;
  const desde = new Date(Date.now() + (esMovil(info) ? 4 : 3) * 86_400_000).toISOString().slice(0, 10);
  const disp = await (
    await request.get(`/api/v1/public/demo-barberia/availability?serviceId=${servicio.id}&professionalId=${pro}&from=${desde}&days=7`, {
      headers: { "x-real-ip": ana.ip },
    })
  ).json();
  const dia = disp.days.find((d: { status: string }) => d.status === "open");
  expect(dia, "un día con lugar").toBeTruthy();
  const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(dia.slots[0].startsAt),
  );
  const url = `/demo-barberia/reservar?servicio=${servicio.id}&profesional=${pro}&dia=${dia.date}&hora=${encodeURIComponent(hora)}`;

  for (const p of [ana, beto]) {
    await p.page.goto(url);
    await expect(p.page.locator("main h1")).toHaveText("Tus datos");
  }
  await completarDatos(ana.page, `Ana ${MARCA}`);
  const nombreBeto = `Beto ${MARCA}`;
  const telBeto = await completarDatos(beto.page, nombreBeto);
  await beto.page.getByLabel("Comentario").fill("Vengo con mi hijo");

  expect((await confirmar(ana.page)).status).toBe(201);
  const segundo = await confirmar(beto.page);
  expect(segundo.status).toBe(409);
  expect(segundo.json.error.code).toBe("SLOT_TAKEN");

  const page = beto.page;
  await expect(page.locator("main h1")).toHaveText("Ese horario ya no está disponible");
  await expect(page.locator("main h1")).toBeFocused();
  await expect(page.getByText(`Alguien reservó el`)).toBeVisible();
  const nuevas = page.locator(".hora input");
  await expect(nuevas.first()).toBeAttached();
  await expect(page.locator(".hora__caja", { hasText: new RegExp(`^${hora}$`) })).toHaveCount(0);
  await revisar(page, "reserva-tomado", info);

  await nuevas.first().check({ force: true });
  const respuesta = page.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
  await page.getByRole("button", { name: /^Confirmar a las / }).click();
  const r = await respuesta;
  const json = await r.json();
  expect(r.status()).toBe(201);
  turnos.push(json.appointmentId);
  await expect(page.locator("main h1")).toHaveText("Te esperamos, Beto");

  const [fila] = await sql<{ name: string; phone_key: string; client_comment: string | null }[]>`
    select c.name, c.phone_key, a.client_comment from appointment a join client c on c.id = a.client_id where a.id = ${json.appointmentId}`;
  expect(fila!.name).toBe(nombreBeto);
  expect(fila!.phone_key).toBe(telBeto.replace(/\D/g, ""));
  expect(fila!.client_comment).toBe("Vengo con mi hijo");
});

test("profesional único: el paso del profesional no aparece", async ({ browser, baseURL }, info) => {
  const persona = await nuevaPersona(browser, baseURL!, `res-unico-${esMovil(info) ? "m" : "d"}`, info);
  actores.push(persona);
  const page = persona.page;
  await page.goto("/demo-unas/reservar");
  await expect(page.locator(".flujo-cabecera [role=status]")).toHaveText("Paso 1 de 4");
  await expect(page.locator(".progreso span")).toHaveCount(4);
  await elegirOpcion(page, "Unas esculpidas");
  await enPaso(page, "¿Qué día te queda bien?", "Paso 2 de 4");
  await expect(page.getByRole("heading", { name: "¿Con quién?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Servicio" })).toBeVisible();
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("¿Qué te querés hacer?");
});

test("estados del envío: 422, 429 y error de red con reintento", async ({ browser, baseURL }, info) => {
  const persona = await nuevaPersona(browser, baseURL!, `res-estados-${esMovil(info) ? "m" : "d"}`, info);
  actores.push(persona);
  const page = persona.page;
  await page.goto("/demo-pestanas/reservar");
  await elegirOpcion(page, "Perfilado de cejas");
  await elegirOpcion(page, "Cualquiera con lugar");
  await elegirDiaYHora(page, 2);
  await expect(page.locator("main h1")).toHaveText("Tus datos");
  const nombre = `Caro ${MARCA}`;
  await completarDatos(page, nombre);

  const casos = [
    { status: 422, code: "OUTSIDE_BOOKING_WINDOW", texto: "Ese horario está fuera del plazo para reservar. Elegí otro." },
    { status: 422, code: "OUTSIDE_WORKING_HOURS", texto: "Ese horario no está disponible. Elegí otro." },
    { status: 422, code: "TOO_MANY_FUTURE_APPOINTMENTS", texto: "No podemos reservar otro turno con este teléfono" },
  ];
  for (const caso of casos) {
    await page.route("**/api/v1/public/*/appointments", (route) =>
      route.fulfill({ status: caso.status, contentType: "application/json", body: JSON.stringify({ error: { code: caso.code, message: "x" } }) }),
    );
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    await expect(page.getByRole("alert").filter({ hasText: caso.texto })).toBeVisible();
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(nombre);
    await page.unroute("**/api/v1/public/*/appointments");
  }
  await revisar(page, "reserva-error-limite", info);

  await page.route("**/api/v1/public/*/appointments", (route) =>
    route.fulfill({
      status: 429,
      headers: { "retry-after": "90" },
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "RATE_LIMITED", message: "x" } }),
    }),
  );
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Muchos intentos seguidos" })).toContainText("Tus datos quedan guardados");
  await expect(page.getByRole("button", { name: /^Probá de nuevo en 1:[23]\d$/ })).toBeDisabled();
  await page.unroute("**/api/v1/public/*/appointments");

  await page.reload();
  await expect(page.locator("main h1")).toHaveText("Tus datos");
  await completarDatos(page, nombre);
  await page.route("**/api/v1/public/*/appointments", (route) => route.abort("internetdisconnected"));
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  const aviso = page.getByRole("alert").filter({ hasText: "No pudimos confirmar el turno" });
  await expect(aviso).toBeVisible();
  await revisar(page, "reserva-error-red", info);
  await page.unroute("**/api/v1/public/*/appointments");
  const respuesta = page.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
  await aviso.getByRole("button", { name: "Reintentar" }).click();
  const r = await respuesta;
  expect(r.status()).toBe(201);
  turnos.push((await r.json()).appointmentId);
  await expect(page.locator("main h1")).toHaveText("Te esperamos, Caro");
});

test("sin horarios en la ventana: ofrece el próximo día con lugar", async ({ browser, baseURL }, info) => {
  const persona = await nuevaPersona(browser, baseURL!, `res-sinhor-${esMovil(info) ? "m" : "d"}`, info);
  actores.push(persona);
  const page = persona.page;
  let siguiente = "";
  await page.route("**/api/v1/public/*/availability?*", async (route) => {
    const url = new URL(route.request().url());
    const from = url.searchParams.get("from")!;
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
    if (from !== hoy) return route.fallback();
    const real = await (await route.fetch()).json();
    siguiente = new Date(Date.parse(from) + 16 * 86_400_000).toISOString().slice(0, 10);
    const days = real.days.map((d: { date: string; status: string }) => ({
      ...d,
      status: d.status === "closed" ? "closed" : "full",
      freeCount: 0,
      slots: [],
    }));
    return route.fulfill({ json: { ...real, days, nextAvailableDate: siguiente } });
  });
  await page.goto("/demo-barberia/reservar");
  await elegirOpcion(page, "Corte");
  await elegirOpcion(page, "Cualquiera con lugar");
  await expect(page.locator("main h1")).toHaveText("¿Qué día te queda bien?");
  await expect(page.locator(".dia__nota").first()).toHaveText(/sin lugar|cerrado/);
  await expect(page.locator("main").getByText(/El próximo día con horarios es el/)).toBeVisible();
  await revisar(page, "reserva-sin-horarios", info);
  await page.locator("main").getByRole("button", { name: /^Ver el / }).click();
  await expect(page).toHaveURL(new RegExp(`dia=${siguiente}`));
  await expect(page.locator(".dia input:checked")).toHaveValue(siguiente);
});

test("reservas pausadas (página) y 423 al confirmar", async ({ browser, baseURL }, info) => {
  const s = esMovil(info) ? "m" : "d";
  const dueno = await nuevaPersona(browser, baseURL!, `res-dueno-${s}`, info);
  const cliente = await nuevaPersona(browser, baseURL!, `res-cliente-${s}`, info);
  actores.push(dueno, cliente);
  await dueno.page.goto("/");
  await registerOwner(sql, dueno, tracker, `Dueña ${MARCA}`);

  const crear = async (sufijo: string, nombre: string) => {
    const slug = `fe-${RUN}-${sufijo}-${s}`;
    const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug, category: "unas", phone: "11 4444-0000" });
    expect(b.status, JSON.stringify(b.json)).toBe(201);
    tracker.businessIds.push(b.json.id);
    expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
    const pro = (await dueno.get("/api/v1/panel/professionals")).json[0].id;
    const semana = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "08:00", end: "22:00" }));
    expect((await dueno.put(`/api/v1/panel/professionals/${pro}/schedule`, { weekly: semana })).status).toBe(200);
    expect((await dueno.post("/api/v1/panel/services", { name: "Manicura", durationMin: 30, priceCents: 0, professionalIds: [pro] })).status).toBe(201);
    return slug;
  };

  const pausado = await crear("pausa", "Uñas Pausadas");
  expect((await dueno.patch("/api/v1/panel/business", { onlineBookingEnabled: false })).status).toBe(200);
  const page = cliente.page;
  await page.goto(`/${pausado}`);
  await expect(page.getByRole("heading", { name: "Por ahora no tomamos turnos online" })).toBeVisible();
  await expect(page.locator(".barra-reserva")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toHaveCount(0);
  await expect(page.getByText("Consultar")).toBeVisible();
  await revisar(page, "publica-pausada", info);

  const abierto = await crear("423", "Uñas Abiertas");
  await page.goto(`/${abierto}/reservar`);
  await elegirOpcion(page, "Manicura");
  await elegirDiaYHora(page, 1);
  await completarDatos(page, `Dani ${MARCA}`);
  expect((await dueno.patch("/api/v1/panel/business", { onlineBookingEnabled: false })).status).toBe(200);
  const r = await confirmar(page);
  expect(r.status).toBe(423);
  await expect(page.locator("main h1")).toHaveText(/Reservar turno en Uñas Abiertas/);
  await expect(page.getByRole("heading", { name: "Por ahora no tomamos turnos online" })).toBeVisible();
  await revisarAxe(page, "423 cerrado");
});

test("slug inexistente: 404 sin color de marca", async ({ browser, baseURL }, info) => {
  const persona = await nuevaPersona(browser, baseURL!, `res-404-${esMovil(info) ? "m" : "d"}`, info);
  actores.push(persona);
  const page = persona.page;
  const r = await page.goto(`/fe-no-existe-${RUN}`);
  expect([404, 200]).toContain(r?.status());
  await expect(page.getByRole("heading", { name: "No encontramos este negocio" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await expect(page.locator(".publica")).toHaveCount(0);
  const marca = await page.evaluate(() => {
    const conMarca = [...document.querySelectorAll<HTMLElement>("[style]")].filter((el) => el.style.getPropertyValue("--color-brand"));
    return conMarca.length;
  });
  expect(marca).toBe(0);
  await revisar(page, "publica-404", info);
  const r2 = await page.goto(`/fe-no-existe-${RUN}/reservar`);
  expect([404, 200]).toContain(r2?.status());
  await expect(page.getByRole("heading", { name: "No encontramos este negocio" })).toBeVisible();
});
