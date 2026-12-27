import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type Page, type Response, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { campos16, nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Etapa 7, Frontend: /gestion/[token] y el link en la confirmación de la reserva, en build de producción.
 * Todo corre sobre negocios propios creados por la API (se borran por id con Tracker). Los estados que no se
 * pueden producir sin tocar la base o el reloj (realizado, cancelado por el negocio, plazo de 0 horas,
 * error de red y 429) se arman interceptando la respuesta real del GET y se dicen como tales.
 * Con CAPTURAS=1 guarda gestion-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const OUTBOX = path.join(process.cwd(), ".data", "outbox");
const MARCA = `Ge${RUN}`;
const TOKEN = /\/gestion\/([A-Za-z0-9_-]{43})$/;
const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const horaDe = (iso: string) => hora.format(new Date(iso));

const tracker = new Tracker();
const actores: Actor[] = [];
let sql: Sql;
let telefono = Number(String(Date.now()).slice(-6)) + 500_000;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  try {
    for (const nombre of await readdir(OUTBOX)) {
      const archivo = path.join(OUTBOX, nombre);
      if ((await readFile(archivo, "utf8")).includes(MARCA)) await rm(archivo, { force: true });
    }
  } catch {
    // Sin bandeja de salida no hay nada que limpiar.
  }
  await sql.end();
});

const esMovil = (info: TestInfo) => info.project.name.startsWith("movil");
const sufijo = (info: TestInfo) => (esMovil(info) ? "m" : "d");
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
  const estilo = await page.addStyleTag({ content: ".flujo-cabecera,.acciones-paso{position:static!important}" });
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${anchoDe(info)}.png`));
  await estilo.evaluate((el) => (el as HTMLElement).remove());
}

/** axe sin violaciones serias, rojo solo sobre paper, sin scroll horizontal y, en el celular, 44 px y campos de 16 px. */
async function revisar(page: Page, nombre: string, info: TestInfo) {
  await expect(page.locator("[role=status] .esqueleto, [aria-busy=true]")).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeAttached();
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (esMovil(info)) {
    await objetivos44(page, nombre);
    await campos16(page, nombre);
  }
  await capturar(page, nombre, info);
}

/** Cada pedido de la página va al mismo origen: nada de recursos de terceros. */
function soloMismoOrigen(page: Page, baseURL: string) {
  const ajenos: string[] = [];
  const origen = new URL(baseURL).origin;
  page.on("request", (r) => {
    const url = r.url();
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    if (new URL(url).origin !== origen) ajenos.push(url);
  });
  return ajenos;
}

function cabecerasPrivadas(r: Response | null) {
  expect(r, "respuesta de la página").not.toBeNull();
  const h = r!.headers();
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["cache-control"]).toBe("no-store");
  expect(h["x-robots-tag"]).toBe("noindex");
}

/* ---------- Negocios propios ---------- */

interface Negocio {
  id: string;
  slug: string;
  nombre: string;
  servicio: string;
  pro: string;
  dueno: Actor;
}

const duenos = new Map<string, Actor>();

async function dueno(browser: Browser, baseURL: string, info: TestInfo) {
  const clave = info.project.name;
  const existente = duenos.get(clave);
  if (existente) return existente;
  const actor = await nuevaPersona(browser, baseURL, `ges-dueno-${sufijo(info)}`, info);
  actores.push(actor);
  await actor.page.goto("/");
  await registerOwner(sql, actor, tracker, `Dueño ${MARCA}`);
  duenos.set(clave, actor);
  return actor;
}

async function crearNegocio(d: Actor, info: TestInfo, etiqueta: string, cancelLimitHours: number): Promise<Negocio> {
  const slug = `fe-${RUN}-ges-${etiqueta}-${sufijo(info)}`;
  const nombre = `Barbería ${MARCA} ${etiqueta}`;
  const b = await d.post("/api/v1/panel/business", {
    name: nombre,
    slug,
    category: "barberia",
    phone: "+54 11 4444-0000",
    whatsapp: "11 5555-0000",
    address: "Av. Los Ombúes 1450, local 2",
  });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await d.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  const ajustes = await d.patch("/api/v1/panel/business", { minAdvanceMin: 0, maxAdvanceDays: 60, slotIntervalMin: 30, cancelLimitHours });
  expect(ajustes.status, JSON.stringify(ajustes.json)).toBe(200);
  expect((await d.put("/api/v1/panel/business/brand", { brandColor: "#1d4ed8" })).status).toBe(200);
  const pro = (await d.get("/api/v1/panel/professionals")).json[0].id as string;
  const semana = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "08:00", end: "22:00" }));
  expect((await d.put(`/api/v1/panel/professionals/${pro}/schedule`, { weekly: semana })).status).toBe(200);
  const s = await d.post("/api/v1/panel/services", { name: "Corte y barba", durationMin: 45, priceCents: 1350000, professionalIds: [pro] });
  expect(s.status, JSON.stringify(s.json)).toBe(201);
  return { id: b.json.id, slug, nombre, servicio: s.json.id, pro, dueno: d };
}

/** El dueño tiene dos negocios (el límite diario de altas es por usuario): cada cambio va al que corresponde. */
async function ajustar(n: Negocio, cambios: Record<string, unknown>) {
  expect((await n.dueno.put("/api/v1/panel/active-business", { businessId: n.id })).status).toBe(200);
  const r = await n.dueno.patch("/api/v1/panel/business", cambios);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
}

async function horarios(cliente: Actor, n: Negocio, desdeDias: number) {
  await cliente.page.goto(`/${n.slug}`);
  const desde = new Date(Date.now() + desdeDias * 86_400_000).toISOString().slice(0, 10);
  const r = await cliente.get(`/api/v1/public/${n.slug}/availability?serviceId=${n.servicio}&professionalId=${n.pro}&from=${desde}&days=7`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const dia = r.json.days.find((d: { status: string }) => d.status === "open");
  expect(dia, "un día con lugar").toBeTruthy();
  return dia as { date: string; slots: { startsAt: string }[] };
}

/** Reserva por la API pública (desde la página del negocio, con Origin) y devuelve el link de gestión. */
async function reservar(cliente: Actor, n: Negocio, startsAt: string, nombre: string, email: string | null = null) {
  await cliente.page.goto(`/${n.slug}`);
  const r = await cliente.post(`/api/v1/public/${n.slug}/appointments`, {
    serviceId: n.servicio,
    professionalId: n.pro,
    startsAt,
    client: { name: nombre, phone: nuevoTelefono(), email },
    comment: null,
    acceptPrivacy: true,
    website: "",
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  expect(r.json.manageUrl).toMatch(TOKEN);
  return { id: r.json.appointmentId as string, manageUrl: r.json.manageUrl as string };
}

async function persona(browser: Browser, baseURL: string, label: string, info: TestInfo) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  return actor;
}

const negocios = new Map<string, Negocio>();
async function principal(browser: Browser, baseURL: string, info: TestInfo) {
  const clave = `principal-${info.project.name}`;
  const existente = negocios.get(clave);
  if (existente) return existente;
  const n = await crearNegocio(await dueno(browser, baseURL, info), info, "a", 2);
  negocios.set(clave, n);
  return n;
}

async function elegirServicio(page: Page) {
  await page.locator("label.opcion").filter({ hasText: "Corte y barba" }).click();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("¿Qué día te queda bien?");
}

async function enGestion(page: Page, titulo: string | RegExp) {
  await expect(page.locator("main h1")).toHaveText(titulo);
}

/* ---------- Pruebas ---------- */

test("link no válido: misma pantalla sin marca para un token inexistente o mal formado, con las cabeceras privadas", async ({ browser, baseURL }, info) => {
  const p = await persona(browser, baseURL!, "ges-invalido", info);
  const page = p.page;
  const ajenos = soloMismoOrigen(page, baseURL!);
  const r = await page.goto(`/gestion/${"Q".repeat(43)}`);
  cabecerasPrivadas(r);
  await enGestion(page, "Este link no es válido");
  await expect(page.getByText("Puede que haya vencido o que esté incompleto.")).toBeVisible();
  await expect(page).toHaveTitle("Tu turno · BENi");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  const marca = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[style]")].filter((el) => el.style.getPropertyValue("--color-brand")).length);
  expect(marca).toBe(0);
  await revisar(page, "gestion-invalido", info);

  await page.goto("/gestion/abc");
  await enGestion(page, "Este link no es válido");
  expect(ajenos).toEqual([]);
});

test("recorrido: reserva con email → email en la bandeja → link → reprogramar → cancelar", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-ana", info);
  const page = p.page;
  const ajenos = soloMismoOrigen(page, baseURL!);
  const email = p.email;

  let primerLink = "";
  let linkConfirmacion = "";
  await test.step("reserva por pantalla y confirmación con el link", async () => {
    await page.goto(`/${n.slug}/reservar`);
    await elegirServicio(page);
    await page.locator(".dia input:not([disabled])").nth(1).click({ force: true });
    // El negocio abre 08:00: hasta que aparezca, la lista todavía es la de hoy (carrera de la prueba, QA etapa 7).
    await expect(page.locator(".hora input").first()).toHaveValue("08:00");
    await page.locator(".hora input").first().check({ force: true });
    await page.getByRole("button", { name: /^Seguir con el / }).click();
    await page.getByLabel("Nombre y apellido").fill(`Ana ${MARCA}`);
    await page.getByLabel("Teléfono").fill(nuevoTelefono());
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/^Acepto que /).check();
    const respuesta = page.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    const r = await respuesta;
    expect(r.status()).toBe(201);
    const json = await r.json();
    expect(json.emailSent).toBe(true);
    await expect(page.locator("main h1")).toHaveText("Te esperamos, Ana");
    const link = page.getByRole("link", { name: "Ver, cancelar o reprogramar tu turno" });
    await expect(link).toHaveAttribute("href", json.manageUrl);
    linkConfirmacion = json.manageUrl;
    await expect(page.locator(".link-guardar")).toHaveCount(0);
    await revisar(page, "gestion-confirmacion-link", info);
  });

  await test.step("el email trae el link de gestión", async () => {
    const mensaje = await waitForMessage(email, "Tu turno en");
    tracker.files.push(mensaje.file);
    primerLink = linkIn(mensaje);
    expect(new URL(primerLink).pathname).toMatch(TOKEN);
    expect(mensaje.text).toContain("Ver, cancelar o reprogramar tu turno");
  });

  let horaOriginal = "";
  await test.step("turno", async () => {
    const r = await page.goto(primerLink);
    cabecerasPrivadas(r);
    await enGestion(page, "Hola, Ana");
    await expect(page).toHaveTitle("Tu turno · BENi");
    await expect(page.locator(".paso__bajada")).toHaveText(/^Este es tu turno\. Podés cambiarlo o cancelarlo hasta el .+ a las \d{2}:\d{2}\.$/);
    const color = await page.locator(".publica").evaluate((el) => getComputedStyle(el).getPropertyValue("--color-brand").trim());
    expect(color).toBe("#1d4ed8");
    const cabecera = page.locator(".flujo-cabecera a.flujo-negocio");
    await expect(cabecera).toHaveAttribute("href", `/${n.slug}`);
    await expect(cabecera).toHaveAttribute("rel", "noreferrer");
    await expect(page.locator(".talon")).toContainText("Corte y barba");
    await expect(page.locator(".talon")).toContainText("Av. Los Ombúes 1450, local 2");
    await expect(page.locator(".talon svg.lucide-scissors")).toHaveCount(1);
    horaOriginal = (await page.locator(".talon__hora").textContent())!.trim();
    await revisar(page, "gestion-turno", info);
  });

  let segundoLink = "";
  await test.step("reprogramar: el horario actual marcado y deshabilitado", async () => {
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await enGestion(page, "Elegí el nuevo horario");
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.getByText(`Ahora:`)).toBeVisible();
    const propio = page.locator(".hora--actual input");
    await expect(propio).toBeDisabled();
    await expect(propio).toHaveAttribute("aria-label", `${horaOriginal}, tu turno`);
    await expect(page.locator(".hora--actual")).toContainText("tu turno");
    await revisar(page, "gestion-reprogramar", info);

    const libre = page.locator(".hora:not(.hora--actual) input").first();
    const nueva = await libre.inputValue();
    await libre.check({ force: true });
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: new RegExp(`^Pasar al .+ a las ${nueva}$`) }).click();
    const r = await respuesta;
    expect(r.status()).toBe(200);
    const json = await r.json();
    await enGestion(page, new RegExp(`^Nuevo horario: .+ a las ${nueva}$`));
    await expect(page).toHaveURL(new RegExp(`${json.manageUrl}$`));
    expect(new URL(page.url()).pathname).not.toBe(new URL(primerLink).pathname);
    await expect(page.locator(".paso__bajada")).toHaveText(new RegExp(`^Antes era el .+ a las ${horaOriginal}\\. Te mandamos un email con el link nuevo\\.$`));
    await expect(page.locator(".link-guardar")).toHaveCount(0);
    await revisar(page, "gestion-reprogramado", info);
    segundoLink = page.url();

    const mensaje = await waitForMessage(email, "cambió de horario");
    tracker.files.push(mensaje.file);
    expect(new URL(linkIn(mensaje)).pathname).toMatch(TOKEN);

    await page.getByRole("button", { name: "Ver mi turno" }).click();
    await enGestion(page, "Hola, Ana");
    await expect(page.locator(".talon__hora")).toHaveText(nueva);
  });

  await test.step("B9: el link usado sigue sirviendo, el nuevo también y el de la confirmación (no usado) ya no", async () => {
    await page.goto(segundoLink);
    await enGestion(page, "Hola, Ana");
    await page.goto(primerLink);
    await enGestion(page, "Hola, Ana");
    await page.goto(linkConfirmacion);
    await enGestion(page, "Este link no es válido");
    await page.goto(segundoLink);
    await enGestion(page, "Hola, Ana");
  });

  await test.step("cancelar con confirmación y motivo", async () => {
    await page.getByRole("button", { name: "Cancelar turno" }).click();
    await enGestion(page, /^¿Cancelás el turno del .+ a las \d{2}:\d{2}\?$/);
    await expect(page.locator("main h1")).toBeFocused();
    await page.getByLabel(/^Motivo/).fill("Me surgió un viaje");
    await revisar(page, "gestion-cancelar", info);
    await page.getByRole("button", { name: "No, mantenerlo" }).click();
    await enGestion(page, "Hola, Ana");
    await page.getByRole("button", { name: "Cancelar turno" }).click();
    await page.getByLabel(/^Motivo/).fill("Me surgió un viaje");

    await page.route("**/api/v1/manage/*/cancel", (route) => route.abort("internetdisconnected"));
    await page.getByRole("button", { name: "Sí, cancelar el turno" }).click();
    const aviso = page.getByRole("alert").filter({ hasText: "No pudimos cancelar el turno" });
    await expect(aviso).toBeVisible();
    await expect(page.getByLabel(/^Motivo/)).toHaveValue("Me surgió un viaje");
    await page.unroute("**/api/v1/manage/*/cancel");

    const respuesta = page.waitForResponse((r) => r.url().endsWith("/cancel"));
    await aviso.getByRole("button", { name: "Reintentar" }).click();
    expect((await respuesta).status()).toBe(200);
    await enGestion(page, "Listo, cancelamos tu turno");
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.locator(".badge")).toHaveText("Cancelado por vos");
    await expect(page.getByText("Te mandamos un email con el detalle.")).toBeVisible();
    const otro = page.getByRole("link", { name: "Reservar otro turno" });
    await expect(otro).toHaveAttribute("href", `/${n.slug}`);
    await expect(otro).toHaveAttribute("rel", "noreferrer");
    await revisar(page, "gestion-cancelado", info);

    const mensaje = await waitForMessage(email, "Turno cancelado");
    tracker.files.push(mensaje.file);
    const [fila] = await sql<{ status: string; cancel_reason: string | null }[]>`
      select a.status, a.cancel_reason from appointment a join business b on b.id = a.business_id
      where b.slug = ${n.slug} and a.client_email = ${email}`;
    expect(fila).toEqual({ status: "cancelado_por_cliente", cancel_reason: "Me surgió un viaje" });
  });

  await test.step("al volver a abrir el link: cancelado, de solo lectura", async () => {
    await page.reload();
    await enGestion(page, "Este turno está cancelado");
    await expect(page.getByText("Te mandamos un email con el detalle.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
  });

  expect(ajenos).toEqual([]);
});

test("sin email: el link destacado para copiar en la confirmación y al reprogramar", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-beto", info);
  const page = p.page;
  await p.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });

  await page.goto(`/${n.slug}/reservar`);
  await elegirServicio(page);
  await page.locator(".dia input:not([disabled])").nth(2).click({ force: true });
  // El negocio abre 08:00: hasta que aparezca, la lista todavía es la de hoy (carrera de la prueba, QA etapa 7).
  await expect(page.locator(".hora input").first()).toHaveValue("08:00");
  await page.locator(".hora input").nth(1).check({ force: true });
  await page.getByRole("button", { name: /^Seguir con el / }).click();
  await page.getByLabel("Nombre y apellido").fill(`Beto ${MARCA}`);
  await page.getByLabel("Teléfono").fill(nuevoTelefono());
  await page.getByLabel(/^Acepto que /).check();
  const respuesta = page.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  const json = await (await respuesta).json();
  await expect(page.locator("main h1")).toHaveText("Te esperamos, Beto");

  const caja = page.locator(".link-guardar");
  await expect(caja.getByRole("heading")).toHaveText("Guardá este link: con él podés cambiar o cancelar tu turno.");
  const absoluto = new URL(json.manageUrl, baseURL).href;
  await expect(caja.getByLabel("Link de tu turno")).toHaveValue(absoluto);
  await caja.getByRole("button", { name: "Copiar link" }).click();
  await expect(caja.getByText("Link copiado.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(absoluto);
  await revisar(page, "gestion-confirmacion-destacado", info);

  await caja.getByRole("link", { name: "Ver, cancelar o reprogramar tu turno" }).click();
  await enGestion(page, "Hola, Beto");
  await page.getByRole("button", { name: "Cambiar día u hora" }).click();
  await page.locator(".hora:not(.hora--actual) input").first().check({ force: true });
  const r = page.waitForResponse((x) => x.url().endsWith("/reschedule"));
  await page.getByRole("button", { name: /^Pasar al / }).click();
  const nuevo = await (await r).json();
  expect(nuevo.emailSent).toBe(false);
  await enGestion(page, /^Nuevo horario: /);
  await expect(page.locator(".paso__bajada")).not.toContainText("email");
  const guardar = page.locator(".link-guardar");
  await expect(guardar.getByRole("heading")).toHaveText("Guardá este link para volver a tu turno");
  await expect(guardar.getByLabel("Link de tu turno")).toHaveValue(page.url());
  await expect(guardar.getByRole("link")).toHaveCount(0);
  await revisar(page, "gestion-reprogramado-sin-email", info);
});

test("QA-E7-01: reprogramar a un horario dentro del plazo confirma el cambio, deja el link y no ofrece más acciones", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-hugo", info);
  const page = p.page;
  const lejos = await horarios(p, n, 3);
  const { manageUrl } = await reservar(p, n, lejos.slots[0]!.startsAt, `Hugo ${MARCA}`);
  const limite = 12 * 3_600_000;
  const desde = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const r = await p.get(`/api/v1/public/${n.slug}/availability?serviceId=${n.servicio}&professionalId=${n.pro}&from=${desde}&days=3`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const cerca = (r.json.days as { date: string; slots: { startsAt: string }[] }[])
    .flatMap((d) => d.slots.map((s) => ({ date: d.date, startsAt: s.startsAt })))
    .find((s) => Date.parse(s.startsAt) - Date.now() < limite - 15 * 60_000);
  expect(cerca, "un horario libre dentro de las próximas 12 horas (el negocio cierra 10 h por noche)").toBeTruthy();

  await ajustar(n, { cancelLimitHours: 12 });
  try {
    await page.goto(manageUrl);
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await enGestion(page, "Elegí el nuevo horario");
    await page.locator(`.dia input[value="${cerca!.date}"]`).click({ force: true });
    const valor = horaDe(cerca!.startsAt);
    const libre = page.locator(`.hora:not(.hora--actual) input[value="${valor}"]`);
    await expect(libre).toBeAttached();
    await libre.check({ force: true });
    const respuesta = page.waitForResponse((x) => x.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: new RegExp(`^Pasar al .+ a las ${valor}$`) }).click();
    const res = await respuesta;
    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.reason).toBe("deadline_passed");
    expect(json.actions).toEqual({ cancel: false, reschedule: false });
    expect(json.emailSent).toBe(false);

    await enGestion(page, new RegExp(`^Nuevo horario: .+ a las ${valor}$`));
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toHaveCount(0);
    const guardar = page.locator(".link-guardar");
    await expect(guardar.getByRole("heading")).toHaveText("Guardá este link para volver a tu turno");
    await expect(guardar.getByLabel("Link de tu turno")).toHaveValue(page.url());
    await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
    await revisar(page, "gestion-reprogramado-dentro-del-plazo", info);

    await page.getByRole("button", { name: "Ver mi turno" }).click();
    await enGestion(page, new RegExp(`^Tu turno es (hoy|mañana|el .+) a las ${valor}$`));
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
  } finally {
    await ajustar(n, { cancelLimitHours: 2 });
  }
});

test("409: el horario elegido se ocupa antes de confirmar y el turno original queda intacto", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-caro", info);
  const otro = await persona(browser, baseURL!, "ges-dani", info);
  const page = p.page;
  const dia = await horarios(p, n, 5);
  const original = dia.slots[0]!.startsAt;
  const { id, manageUrl } = await reservar(p, n, original, `Caro ${MARCA}`);

  await page.goto(manageUrl);
  await page.getByRole("button", { name: "Cambiar día u hora" }).click();
  await enGestion(page, "Elegí el nuevo horario");
  await expect(page.locator(".dia input:checked")).toHaveValue(dia.date);
  const elegida = page.locator(".hora:not(.hora--actual) input").last();
  const valor = await elegida.inputValue();
  await elegida.check({ force: true });

  const ocupar = dia.slots.find((s) => horaDe(s.startsAt) === valor)!.startsAt;
  await reservar(otro, n, ocupar, `Dani ${MARCA}`);

  const respuesta = page.waitForResponse((r) => r.url().endsWith("/reschedule"));
  await page.getByRole("button", { name: new RegExp(`^Pasar al .+ a las ${valor}$`) }).click();
  const r = await respuesta;
  expect(r.status()).toBe(409);
  expect((await r.json()).error.code).toBe("SLOT_TAKEN");
  const aviso = page.getByRole("alert").filter({ hasText: "Ese horario se acaba de ocupar." });
  await expect(aviso).toContainText(`Tu turno sigue el`);
  await expect(aviso).toContainText(`a las ${horaDe(original)}.`);
  await enGestion(page, "Elegí el nuevo horario");
  await expect(page.locator(".hora__caja", { hasText: new RegExp(`^${valor}$`) })).toHaveCount(0);
  await expect(page.locator(".hora--actual input")).toBeDisabled();
  await revisar(page, "gestion-tomado", info);

  const [fila] = await sql<{ starts_at: Date; status: string }[]>`select starts_at, status from appointment where id = ${id}`;
  expect(fila!.status).toBe("confirmado");
  expect(fila!.starts_at.getTime()).toBe(Date.parse(original));
});

test("fuera de plazo: teléfono y WhatsApp, y el texto del plazo de 0 horas", async ({ browser, baseURL }, info) => {
  const d = await dueno(browser, baseURL!, info);
  const n = await crearNegocio(d, info, "plazo", 72);
  const p = await persona(browser, baseURL!, "ges-eli", info);
  const page = p.page;
  const dia = await horarios(p, n, 1);
  const { manageUrl } = await reservar(p, n, dia.slots.at(-1)!.startsAt, `Eli ${MARCA}`);

  await page.goto(manageUrl);
  await enGestion(page, /^Tu turno es (hoy|mañana|el .+) a las \d{2}:\d{2}$/);
  await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
  await expect(page.getByText(`${n.nombre} acepta cambios hasta 72 horas antes. Para cancelar, comunicate con el negocio.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toHaveAttribute("href", "https://wa.me/5491155550000");
  await expect(page.getByRole("link", { name: "Llamar al +54 11 4444-0000" })).toHaveAttribute("href", "tel:+541144440000");
  await expect(page.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
  await revisar(page, "gestion-fuera-de-plazo", info);

  await page.route("**/api/v1/manage/*", async (route) => {
    const real = await (await route.fetch()).json();
    return route.fulfill({ json: { ...real, appointment: { ...real.appointment, cancelDeadline: real.appointment.startsAt } } });
  });
  await page.reload();
  await expect(page.getByText(`${n.nombre} acepta cambios hasta el horario del turno. Para cancelar, comunicate con el negocio.`)).toBeVisible();
  await page.unroute("**/api/v1/manage/*");
});

test("el estado cambia con la página abierta (409 ACTION_NOT_ALLOWED): se vuelve a pedir el turno", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-fede", info);
  const page = p.page;
  const dia = await horarios(p, n, 1);
  const { manageUrl } = await reservar(p, n, dia.slots.at(-1)!.startsAt, `Fede ${MARCA}`);

  await page.goto(manageUrl);
  await page.getByRole("button", { name: "Cancelar turno" }).click();
  await enGestion(page, /^¿Cancelás el turno/);
  await ajustar(n, { cancelLimitHours: 72 });

  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/manage/")) pedidos.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[A-Za-z0-9_-]{43}/, "{token}")}`);
  });
  const respuesta = page.waitForResponse((r) => r.url().endsWith("/cancel"));
  await page.getByRole("button", { name: "Sí, cancelar el turno" }).click();
  const r = await respuesta;
  expect(r.status()).toBe(409);
  expect((await r.json()).error.code).toBe("ACTION_NOT_ALLOWED");
  await enGestion(page, /^Tu turno es (hoy|mañana|el .+) a las \d{2}:\d{2}$/);
  await expect(page.locator("main h1")).toBeFocused();
  await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
  expect(pedidos).toEqual(["POST /api/v1/manage/{token}/cancel", "GET /api/v1/manage/{token}"]);
  await ajustar(n, { cancelLimitHours: 2 });
});

test("sin reprogramar (reservas pausadas), realizado, cancelado por el negocio, error de red y 429", async ({ browser, baseURL }, info) => {
  const n = await principal(browser, baseURL!, info);
  const p = await persona(browser, baseURL!, "ges-gabi", info);
  const page = p.page;
  const dia = await horarios(p, n, 3);
  const { manageUrl } = await reservar(p, n, dia.slots[0]!.startsAt, `Gabi ${MARCA}`);

  await test.step("reservas pausadas: solo cancelar, con el aviso y el contacto", async () => {
    await ajustar(n, { onlineBookingEnabled: false });
    await page.goto(manageUrl);
    await enGestion(page, "Hola, Gabi");
    await expect(page.locator(".paso__bajada")).toHaveText(/^Este es tu turno\. Podés cancelarlo hasta el /);
    await expect(page.getByText("Por ahora no se puede cambiar el horario desde acá. Si necesitás otro día, comunicate con el negocio.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar turno" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toBeVisible();
    await revisar(page, "gestion-sin-reprogramar", info);
  });

  const simular = async (cambio: (real: Record<string, any>) => Record<string, unknown>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    await page.route("**/api/v1/manage/*", async (route) => route.fulfill({ json: cambio(await (await route.fetch()).json()) }));
    await page.reload();
  };

  await test.step("realizado (respuesta interceptada)", async () => {
    await simular((real) => ({ ...real, appointment: { ...real.appointment, status: "realizado" }, actions: { cancel: false, reschedule: false }, reason: "finished" }));
    await enGestion(page, "Este turno ya pasó");
    await expect(page.locator(".badge")).toHaveText("Turno realizado");
    await expect(page.locator(".talon")).toContainText("Corte y barba");
    await expect(page.getByRole("link", { name: "Reservar otro turno" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toBeVisible();
    await page.unroute("**/api/v1/manage/*");
    await ajustar(n, { onlineBookingEnabled: true });
    await simular((real) => ({ ...real, appointment: { ...real.appointment, status: "realizado" }, actions: { cancel: false, reschedule: false }, reason: "finished" }));
    await expect(page.getByRole("link", { name: "Reservar otro turno" })).toHaveAttribute("rel", "noreferrer");
    await revisar(page, "gestion-realizado", info);
    await page.unroute("**/api/v1/manage/*");
  });

  await test.step("cancelado por el negocio (respuesta interceptada)", async () => {
    await simular((real) => ({ ...real, appointment: { ...real.appointment, status: "cancelado_por_negocio" }, actions: { cancel: false, reschedule: false }, reason: "cancelled" }));
    await enGestion(page, "Este turno está cancelado");
    await expect(page.locator(".badge")).toHaveText("Cancelado por el negocio");
    await expect(page.getByText(`${n.nombre} canceló este turno. Si querés, reservá otro horario o escribiles.`)).toBeVisible();
    await expect(page.getByRole("link", { name: "Reservar otro turno" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toBeVisible();
    await revisar(page, "gestion-cancelado-negocio", info);
    await page.unroute("**/api/v1/manage/*");
  });

  await test.step("error de red al cargar, sin marca, con Reintentar", async () => {
    await page.route("**/api/v1/manage/*", (route) => route.abort("internetdisconnected"));
    await page.reload();
    await enGestion(page, "No pudimos cargar tu turno");
    await expect(page.locator(".publica")).toHaveCount(0);
    await revisar(page, "gestion-error-red", info);
    await page.unroute("**/api/v1/manage/*");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await enGestion(page, "Hola, Gabi");
  });

  await test.step("429 al cargar", async () => {
    await page.route("**/api/v1/manage/*", (route) =>
      route.fulfill({ status: 429, headers: { "retry-after": "30" }, json: { error: { code: "RATE_LIMITED", message: "x" } } }),
    );
    await page.reload();
    await enGestion(page, "Muchas consultas seguidas");
    await expect(page.getByText("Esperá 30 segundos y probá de nuevo.")).toBeVisible();
    await revisar(page, "gestion-429", info);
    await page.unroute("**/api/v1/manage/*");
  });
});
