import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { createAccount, E2E_PASSWORD, registerOwner, totpFromUri } from "../support/owners";
import { formatDateTime } from "../../../src/ui/format";
import { campos16, nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Etapa 8, Frontend: agenda (día y semana), detalle, turno manual, clientes, permisos por rol, negocio
 * suspendido, QR del 2FA (DIR-06) y `expectedStartsAt` en la gestión (BE-2). Cada proyecto arma su propio
 * negocio por la API real; lo que no se puede producir por la API (email fallido, suspensión) se toca en la
 * base por id y se dice. Con CAPTURAS=1 guarda agenda-*, cliente-* y admin-qr-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const OUTBOX = path.join(process.cwd(), ".data", "outbox");
const MARCA = `Ag${RUN}`;
const ZONA = "America/Argentina/Buenos_Aires";
const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
const horaFmt = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const diaAR = (offset = 0) => diaFmt.format(new Date(Date.now() + offset * 86_400_000));
const iso = (dia: string, hora: string) => `${dia}T${hora}:00-03:00`;
const minutosAhora = () => {
  const [h, m] = horaFmt.format(new Date()).split(":").map(Number);
  return h! * 60 + m!;
};
const aHora = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const SERVICIOS = [
  { dur: 15, nombre: "Lifting de pestañas con tinte, nutrición con keratina y diseño de cejas con hena" },
  { dur: 30, nombre: "Pedicura completa con semipermanente, exfoliación, hidratación profunda y masaje" },
  { dur: 45, nombre: "Kapping en gel sobre uña natural con diseño francés, nivelación y esmalte en gel" },
  { dur: 60, nombre: "Esculpidas en acrílico con decoración a mano alzada, francesita y brillo, piedra" },
  { dur: 15, nombre: "Retiro de semipermanente, limado de uñas" },
  { dur: 30, nombre: "Kapping en gel con diseño francés brillo" },
  { dur: 45, nombre: "Esculpidas en acrílico y francesita lisa" },
  { dur: 60, nombre: "Pedicura con semipermanente, exfoliación" },
] as const;
const EQUIPO = ["Romina Duarte", "Jazmín Ocampo", "Valeria Sosa", "Micaela Ríos"];

const tracker = new Tracker();
const actores: Actor[] = [];
let sql: Sql;
let telefono = Number(String(Date.now()).slice(-6)) + 700_000;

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

function nuevoTelefono(): string {
  telefono += 1;
  const n = String(telefono % 10_000_000).padStart(7, "0");
  return `11 6${n.slice(0, 3)}-${n.slice(3)}`;
}

async function capturar(page: Page, nombre: string) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const ancho = page.viewportSize()?.width ?? 0;
  const dialogo = await page.locator("dialog[open]").count();
  const estilo = dialogo === 0 ? await page.addStyleTag({ content: ".app-tabs,.nav-dia{position:static!important}" }) : null;
  const png = await page.screenshot({ fullPage: dialogo === 0, animations: "disabled", caret: "hide" });
  await estilo?.evaluate((el) => (el as HTMLElement).remove());
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${ancho}.png`));
}

/** axe sin violaciones serias, rojo solo sobre paper, sin scroll horizontal y, en el celular, 44 px y campos de 16 px. */
async function revisar(page: Page, nombre: string, info: TestInfo) {
  await expect(page.locator("[role=status] .esqueleto, [aria-busy=true]").filter({ visible: true })).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (esMovil(info)) {
    await objetivos44(page, nombre);
    await campos16(page, nombre);
  }
  await capturar(page, nombre);
}

/**
 * PP-1: ninguna tarjeta visible recorta su texto (ni por alto ni por ancho), el nombre del servicio está
 * completo y ninguna tarjeta tapa a otra.
 */
async function sinCortes(page: Page, pantalla: string, nombres: string[]) {
  const r = await page.evaluate((nombres) => {
    const tarjetas = [...document.querySelectorAll<HTMLElement>("[data-agenda-lista] [data-turno]")].filter((el) => el.checkVisibility());
    const problemas: string[] = [];
    for (const t of tarjetas) {
      if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) problemas.push(`recorta (${t.scrollWidth}x${t.scrollHeight} en ${t.clientWidth}x${t.clientHeight}): ${t.textContent?.slice(0, 50)}`);
      for (const s of t.querySelectorAll<HTMLElement>(".turno__serv, .turno__cliente")) {
        const cs = getComputedStyle(s);
        if (s.scrollWidth > s.clientWidth + 1 || cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") problemas.push(`texto cortado: ${s.textContent?.slice(0, 50)}`);
      }
    }
    const cajas = tarjetas.map((t) => t.getBoundingClientRect());
    for (let i = 0; i < cajas.length; i++)
      for (let j = i + 1; j < cajas.length; j++) {
        const a = cajas[i]!;
        const b = cajas[j]!;
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) problemas.push(`se tapan: ${tarjetas[i]!.dataset.turno} y ${tarjetas[j]!.dataset.turno}`);
      }
    const texto = tarjetas.map((t) => t.innerText.replace(/\s+/g, " ")).join(" | ");
    const faltan = nombres.filter((n) => !texto.includes(n));
    return { problemas, faltan, cantidad: tarjetas.length };
  }, nombres);
  expect(r.problemas, `${pantalla}: cortes`).toEqual([]);
  expect(r.faltan, `${pantalla}: nombres de servicio completos y visibles`).toEqual([]);
  return r.cantidad;
}

/* ---------- Negocio propio por proyecto ---------- */

interface Negocio {
  id: string;
  slug: string;
  dueno: Actor;
  pros: { id: string; nombre: string }[];
  servicios: string[];
}

const negocios = new Map<string, Negocio>();

async function persona(browser: Browser, baseURL: string, label: string, info: TestInfo, nombre: string | null) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  await actor.page.goto("/");
  if (nombre) await registerOwner(sql, actor, tracker, nombre);
  return actor;
}

async function negocio(browser: Browser, baseURL: string, info: TestInfo, aparte = ""): Promise<Negocio> {
  const clave = `${info.project.name}${aparte}`;
  const existente = negocios.get(clave);
  if (existente) return existente;
  const d = await persona(browser, baseURL, `ag-dueno${aparte}`, info, `Dueña ${MARCA}`);
  const slug = `fe-${RUN}-ag${aparte}-${sufijo(info)}`;
  const b = await d.post("/api/v1/panel/business", { name: `Uñas ${MARCA}`, slug, category: "unas", phone: "11 4444-0000" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await d.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  expect((await d.patch("/api/v1/panel/business", { minAdvanceMin: 0, maxAdvanceDays: 60, slotIntervalMin: 15 })).status).toBe(200);
  const propio = (await d.get("/api/v1/panel/professionals")).json[0] as { id: string; displayName: string };
  const pros = [{ id: propio.id, nombre: propio.displayName }];
  for (const nombre of EQUIPO) {
    const p = await d.post("/api/v1/panel/professionals", { displayName: nombre });
    expect(p.status, JSON.stringify(p.json)).toBe(201);
    pros.push({ id: p.json.id, nombre });
  }
  const semana = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "19:00" }));
  for (const p of pros) expect((await d.put(`/api/v1/panel/professionals/${p.id}/schedule`, { weekly: semana })).status).toBe(200);
  const servicios: string[] = [];
  for (const s of SERVICIOS) {
    const r = await d.post("/api/v1/panel/services", { name: s.nombre, durationMin: s.dur, priceCents: 1_800_000, professionalIds: pros.map((p) => p.id) });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    servicios.push(r.json.id);
  }
  const n = { id: b.json.id as string, slug, dueno: d, pros, servicios };
  negocios.set(clave, n);
  return n;
}

async function cargar(
  n: Negocio,
  datos: { servicio: number; pro: number; dia: string; hora: string; nombre: string; email?: string | null; telefono?: string; clienteId?: string },
) {
  const client = datos.clienteId ? { id: datos.clienteId } : { name: datos.nombre, phone: datos.telefono ?? nuevoTelefono(), email: datos.email ?? null };
  const r = await n.dueno.post("/api/v1/panel/appointments", {
    client,
    serviceId: n.servicios[datos.servicio],
    professionalId: n.pros[datos.pro]!.id,
    startsAt: iso(datos.dia, datos.hora),
    comment: null,
    allowOutsideHours: true,
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  const a = r.json.appointment as { id: string; client: { id: string }; startsAt: string; version: string };
  return { ...a, clientId: a.client.id };
}

async function aAgenda(page: Page, query: string) {
  await page.goto(`/panel/agenda?${query}`);
  await expect(page.locator("[data-agenda-lista]")).toBeVisible();
}

const tarjeta = (page: Page, id: string) => page.locator(`[data-agenda-lista] [data-turno="${id}"]`).filter({ visible: true }).first();

async function abrirDetalle(page: Page, id: string): Promise<Locator> {
  await tarjeta(page, id).click();
  const hoja = page.getByRole("dialog");
  await expect(hoja).toBeVisible();
  await expect(hoja.locator("#detalle-titulo")).toBeFocused();
  await expect(hoja.getByRole("heading", { name: "Emails al cliente" })).toBeVisible();
  return hoja;
}

/* ---------- Pruebas ---------- */

test("PP-1: turnos de 15/30/45/60 min con servicios de 40 y 80 caracteres, sin cortes (día y semana)", async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  for (const s of SERVICIOS) expect([40, 80]).toContain(s.nombre.length);
  const n = await negocio(browser, baseURL!, info);
  const dia = diaAR(1);
  const plan = [
    { servicio: 0, pro: 0, hora: "10:00" },
    { servicio: 4, pro: 0, hora: "10:15" },
    { servicio: 1, pro: 0, hora: "10:30" },
    { servicio: 5, pro: 1, hora: "10:00" },
    { servicio: 2, pro: 1, hora: "10:30" },
    { servicio: 6, pro: 2, hora: "10:00" },
    { servicio: 3, pro: 2, hora: "11:00" },
    { servicio: 7, pro: 3, hora: "10:00" },
  ];
  for (const [i, p] of plan.entries()) await cargar(n, { ...p, dia, nombre: `Clienta ${String.fromCharCode(65 + i)} ${MARCA}` });
  const page = n.dueno.page;

  await aAgenda(page, `dia=${dia}`);
  expect(await sinCortes(page, "agenda-dia", SERVICIOS.map((s) => s.nombre))).toBe(plan.length);
  await revisar(page, "agenda-dia", info);
  if (esMovil(info)) {
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await sinCortes(page, "agenda-dia-360", SERVICIOS.map((s) => s.nombre))).toBe(plan.length);
    await sinDesborde(page, "agenda-dia-360");
    await capturar(page, "agenda-dia");
    await page.setViewportSize({ width: 375, height: 812 });
  }

  await test.step("filtro por profesional y vista semana", async () => {
    if (esMovil(info)) {
      await page.getByRole("group", { name: "Profesional" }).getByRole("button", { name: new RegExp(`^${EQUIPO[0]}`) }).click();
      await expect(page.locator("[data-agenda-lista] [data-turno]").filter({ visible: true })).toHaveCount(2);
      await page.getByRole("group", { name: "Profesional" }).getByRole("button", { name: /^Todos/ }).click();
    }
    await page.getByRole("navigation", { name: "Vista" }).getByRole("link", { name: "Semana" }).click();
    await expect(page.getByRole("link", { name: "Semana" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("[data-agenda-lista]")).toBeVisible();
    await sinCortes(page, "agenda-semana", []);
    await revisar(page, "agenda-semana", info);
    await page.getByRole("link", { name: "Día", exact: true }).click();
  });

  await test.step("Hoy, días anterior y siguiente", async () => {
    await page.getByRole("button", { name: "Hoy" }).click();
    await expect(page.getByRole("button", { name: "Hoy" })).toHaveAttribute("aria-current", "date");
    await page.getByRole("button", { name: "Día siguiente" }).click();
    await expect(page).toHaveURL(new RegExp(`dia=${dia}`));
    await expect(page.locator("[data-agenda-lista] [data-turno]").filter({ visible: true })).toHaveCount(plan.length);
  });
});

test("hoy: Vino / No vino, y un turno nuevo encima de un No vino: se ven los dos", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const ahora = minutosAhora();
  test.skip(ahora < 5, "Necesita turnos ya empezados del día de hoy: no corre entre las 0:00 y las 0:05");
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const hoy = diaAR(0);
  const inicio = aHora(Math.floor(Math.max(0, ahora - 60) / 5) * 5);
  const vino = await cargar(n, { servicio: 5, pro: 0, dia: hoy, hora: inicio, nombre: `Vino ${MARCA}` });
  const falto = await cargar(n, { servicio: 5, pro: 1, dia: hoy, hora: inicio, nombre: `Faltó ${MARCA}` });

  await aAgenda(page, `dia=${hoy}`);
  let hoja = await abrirDetalle(page, vino.id);
  await hoja.getByRole("button", { name: "Vino", exact: true }).click();
  await expect(hoja.getByText("Marcado: vino.")).toBeVisible();
  await expect(hoja.getByRole("button", { name: "Quitar la marca" })).toBeVisible();
  await revisar(page, "agenda-detalle-vino", info);
  await hoja.getByRole("button", { name: "Cerrar" }).click();
  await expect(hoja).toBeHidden();
  await expect(tarjeta(page, vino.id)).toBeFocused();

  hoja = await abrirDetalle(page, falto.id);
  await hoja.getByRole("button", { name: "No vino", exact: true }).click();
  await expect(hoja.getByText("Marcado: no vino.")).toBeVisible();
  const detalle = await n.dueno.get(`/api/v1/panel/appointments/${falto.id}`);
  const puedeCorregir = detalle.json.can.attendance as boolean;
  info.annotations.push({ type: "can.attendance de un no_vino", description: String(puedeCorregir) });
  console.log(`[hallazgo] ${info.project.name} can.attendance de un turno no_vino: ${puedeCorregir}`);
  await expect(hoja.getByRole("button", { name: "Vino", exact: true })).toHaveCount(puedeCorregir ? 1 : 0);
  await hoja.getByRole("button", { name: "Cerrar" }).click();

  const encima = await cargar(n, { servicio: 5, pro: 1, dia: hoy, hora: inicio, nombre: `Encima ${MARCA}` });
  await page.reload();
  await expect(page.locator("[data-agenda-lista]")).toBeVisible();
  await expect(tarjeta(page, falto.id)).toBeVisible();
  await expect(tarjeta(page, encima.id)).toBeVisible();
  await sinCortes(page, "agenda-encimados", []);
  await revisar(page, "agenda-hoy", info);
});

test("turno manual: cliente nuevo, hora de a 5 minutos, bloqueo y fuera de horario con confirmación", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const dia = diaAR(3);
  const bloqueo = await n.dueno.post("/api/v1/panel/time-off", {
    professionalId: n.pros[1]!.id,
    startsAt: iso(dia, "16:00"),
    endsAt: iso(dia, "17:00"),
    kind: "bloqueo",
    reason: "Capacitación",
  });
  expect(bloqueo.status, JSON.stringify(bloqueo.json)).toBe(201);

  await page.goto(`/panel/agenda/nuevo?dia=${dia}`);
  await expect(page.getByRole("heading", { name: "Nuevo turno", level: 1 })).toBeVisible();
  await revisar(page, "agenda-nuevo", info);

  await test.step("sin elegir cliente no se manda", async () => {
    await page.getByRole("button", { name: "Guardar turno" }).click();
    await expect(page.getByText("Elegí un cliente o cargá uno nuevo.")).toBeVisible();
  });

  const nombre = `Lucía Benítez ${MARCA}`;
  await test.step("cliente nuevo, 16:05 sobre un bloqueo: pide confirmación", async () => {
    await page.getByLabel("Buscar por nombre o teléfono").fill("Zz" + MARCA);
    await expect(page.getByText(`No encontramos a nadie con «Zz${MARCA}».`)).toBeVisible();
    await page.getByRole("button", { name: "Cliente nuevo" }).click();
    await expect(page.getByLabel("Nombre")).toHaveValue(`Zz${MARCA}`);
    await page.getByLabel("Nombre").fill(nombre);
    await page.getByLabel("Teléfono", { exact: true }).fill(nuevoTelefono());
    await page.getByLabel("Email").fill(`lucia-${sufijo(info)}-${RUN}@example.com`);
    await page.getByLabel("Servicio").selectOption({ label: SERVICIOS[1].nombre });
    await page.getByLabel("Quién lo hace").selectOption({ label: EQUIPO[0]! });
    await page.getByLabel("Horas").selectOption("16");
    await page.getByLabel("Minutos").selectOption("05");
    await expect(page.getByLabel("Minutos").locator("option")).toHaveCount(12);
    await page.getByRole("button", { name: "Guardar turno" }).click();
    const aviso = page.getByRole("alert").filter({ hasText: "Ese horario está bloqueado. ¿Cargarlo igual?" });
    await expect(aviso).toBeVisible();
    await revisar(page, "agenda-nuevo-confirmar", info);
    await page.getByRole("button", { name: "Sí, cargarlo igual" }).click();
    await expect(page).toHaveURL(/\/panel\/agenda\?dia=.+&turno=.+&cargado=1/);
    const hoja = page.getByRole("dialog");
    await expect(hoja.getByText("Turno cargado.")).toBeVisible();
    await expect(hoja.locator("#detalle-titulo")).toHaveText(nombre);
    await expect(hoja.getByText(/, 16:05 a 16:35$/)).toBeVisible();
    await revisar(page, "agenda-nuevo-cargado", info);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
  });

  await test.step("cliente que ya vino, 20:00 fuera de horario: pide confirmación", async () => {
    await page.goto(`/panel/agenda/nuevo?dia=${dia}`);
    await page.getByLabel("Buscar por nombre o teléfono").fill("Lucía Ben");
    await page.getByRole("list", { name: "Clientes encontrados" }).getByRole("button", { name: new RegExp(nombre) }).click();
    await expect(page.getByRole("button", { name: "Cambiar cliente" })).toBeVisible();
    await expect(page.getByLabel("Nombre")).toHaveValue(nombre);
    await page.getByLabel("Quién lo hace").selectOption({ label: EQUIPO[0]! });
    await page.getByLabel("Horas").selectOption("20");
    await page.getByLabel("Minutos").selectOption("00");
    await page.getByRole("button", { name: "Guardar turno" }).click();
    await expect(page.getByRole("alert").filter({ hasText: `Está fuera del horario de atención de ${EQUIPO[0]}. ¿Cargarlo igual?` })).toBeVisible();
    await page.getByRole("button", { name: "Sí, cargarlo igual" }).click();
    await expect(page.getByRole("dialog").getByText("Turno cargado.")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await expect(page.locator("[data-agenda-lista] [data-turno]").filter({ visible: true })).toHaveCount(2);
  });
});

test("detalle: mover, cancelar con motivo y reenviar un email no enviado", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const dia = diaAR(4);
  const email = `marta-${sufijo(info)}-${RUN}@example.com`;
  const t = await cargar(n, { servicio: 2, pro: 0, dia, hora: "11:00", nombre: `Marta Giménez ${MARCA}`, email });
  const fallidos = await sql`update notification set status = 'fallido', last_error = 'prueba e2e' where appointment_id = ${t.id} and kind = 'confirmacion' returning id`;
  expect(fallidos).toHaveLength(1);

  await aAgenda(page, `dia=${dia}`);
  const hoja = await abrirDetalle(page, t.id);
  await test.step("email no enviado y reenviar", async () => {
    const fallido = hoja.locator(".email-fallido");
    await expect(fallido).toContainText("No enviado:");
    const at = ((await n.dueno.get(`/api/v1/panel/appointments/${t.id}`)).json.notifications as { kind: string; at: string }[]).find((x) => x.kind === "confirmacion")!.at;
    await expect(fallido, "06.5: tipo, fecha y estado").toContainText(formatDateTime(new Date(at)));
    await expect(fallido).toContainText("Avisale al cliente por teléfono o WhatsApp.");
    await revisar(page, "agenda-detalle", info);
    await fallido.getByRole("button", { name: "Reenviar" }).click();
    await expect(hoja.getByText("Lo estamos enviando.")).toBeVisible();
    await expect(hoja.locator(".email-fallido")).toHaveCount(0);
  });

  await test.step("mover a las 12:30 con otra profesional", async () => {
    await hoja.getByRole("button", { name: "Mover" }).click();
    await expect(hoja.getByRole("heading", { name: /^Mover el turno de/ })).toBeFocused();
    await hoja.getByLabel("Horas").selectOption("12");
    await hoja.getByLabel("Minutos").selectOption("30");
    await hoja.getByLabel("Profesional").selectOption({ label: EQUIPO[1]! });
    await revisar(page, "agenda-mover", info);
    const pedido = page.waitForRequest((r) => r.url().endsWith(`/appointments/${t.id}/move`));
    await hoja.getByRole("button", { name: "Guardar cambio" }).click();
    const body = (await pedido).postDataJSON() as { version: string };
    expect(body.version).toBe(t.version);
    await expect(hoja.getByText("Turno movido.")).toBeVisible();
    await expect(hoja.getByText("12:30").first()).toBeVisible();
  });

  await test.step("version vieja: avisa que cambió y vuelve a pedir", async () => {
    const vieja = (await n.dueno.get(`/api/v1/panel/appointments/${t.id}`)).json.version as string;
    const otro = await n.dueno.post(`/api/v1/panel/appointments/${t.id}/move`, { version: vieja, startsAt: iso(dia, "13:00"), professionalId: n.pros[1]!.id });
    expect(otro.status, JSON.stringify(otro.json)).toBe(200);
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await expect(hoja.getByText("Este turno cambió", { exact: false })).toBeVisible();
    await expect(hoja.getByText("13:00").first()).toBeVisible();
  });

  await test.step("cancelar con motivo", async () => {
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await expect(hoja.getByRole("heading", { name: /^¿Cancelar el turno de/ })).toBeFocused();
    await hoja.getByLabel("Motivo (opcional, solo lo ve tu equipo)").fill("Se enfermó la profesional");
    await revisar(page, "agenda-cancelar", info);
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await expect(hoja.getByText("Turno cancelado.")).toBeVisible();
    await expect(hoja.getByText("Se enfermó la profesional")).toBeVisible();
    await expect(hoja.getByRole("heading", { name: "Acciones" })).toHaveCount(0);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
    await expect(tarjeta(page, t.id)).toHaveClass(/turno--cancelado/);
    await expect(page.getByRole("region", { name: "Cancelados del día" })).toHaveCount(0);
    const nuevo = await cargar(n, { servicio: 2, pro: 1, dia, hora: "13:00", nombre: `Inés Ocupa ${MARCA}` });
    await page.reload();
    await expect(page.locator("[data-agenda-lista]")).toBeVisible();
    await expect(tarjeta(page, nuevo.id)).toBeVisible();
    const cancelados = page.getByRole("region", { name: "Cancelados del día" });
    await expect(cancelados.locator(`[data-turno="${t.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-agenda-lista] [data-turno="${t.id}"]`).filter({ visible: true })).toHaveCount(1);
    await sinCortes(page, "agenda-cancelado-aparte", []);
    await revisar(page, "agenda-cancelados", info);
  });
});

test("clientes: lista con búsqueda, ficha, nota, edición, cancelar turnos futuros y borrar datos", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const nombre = `Carla Ferreyra ${MARCA}`;
  const tel = nuevoTelefono();
  const a = await cargar(n, { servicio: 5, pro: 0, dia: diaAR(5), hora: "10:00", nombre, telefono: tel, email: `carla-${sufijo(info)}-${RUN}@example.com` });
  await cargar(n, { servicio: 6, pro: 3, dia: diaAR(6), hora: "15:00", nombre, clienteId: a.clientId });
  const otro = await cargar(n, { servicio: 4, pro: 2, dia: diaAR(5), hora: "17:00", nombre: `Sofía Paz ${MARCA}` });
  void otro;

  await page.goto("/panel/clientes");
  await expect(page.getByRole("heading", { name: "Clientes", level: 1 })).toBeVisible();
  await expect(page.locator(".fila-cliente").filter({ visible: true }).first()).toBeVisible();
  await revisar(page, "cliente-lista", info);
  await page.getByLabel("Buscar por nombre o teléfono").fill("nadie-así-" + RUN);
  await expect(page.getByText(`No encontramos a nadie con «nadie-así-${RUN}»`)).toBeVisible();
  await page.getByLabel("Buscar por nombre o teléfono").fill("Carla Ferr");
  await expect(page.locator(".fila-cliente").filter({ visible: true })).toHaveCount(1);
  await page.getByRole("link", { name: new RegExp(nombre) }).click();
  await expect(page.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Próximos" }).locator("li")).toHaveCount(2);
  await revisar(page, "cliente-ficha", info);

  await test.step("nota interna", async () => {
    await page.getByLabel("Solo la ve el dueño").fill("Prefiere los sábados a la mañana.");
    await page.getByRole("button", { name: "Guardar nota" }).click();
    await expect(page.getByText("Nota guardada.")).toBeVisible();
  });

  await test.step("editar datos; teléfono de otro cliente", async () => {
    await page.getByRole("button", { name: "Editar datos" }).click();
    await expect(page.getByRole("heading", { name: "Editar datos" })).toBeFocused();
    const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Editar datos" }) });
    const telOtro = (await n.dueno.get(`/api/v1/panel/appointments/${otro.id}`)).json.client.phone as string;
    await form.getByLabel("Teléfono").fill(telOtro);
    await page.getByRole("button", { name: "Guardar datos" }).click();
    await expect(page.getByText("Ya hay un cliente con ese teléfono.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver la ficha de ese cliente" })).toBeVisible();
    await revisar(page, "cliente-editar", info);
    await form.getByLabel("Teléfono").fill(tel);
    await form.getByLabel("Email").fill(`carla2-${sufijo(info)}-${RUN}@example.com`);
    await page.getByRole("button", { name: "Guardar datos" }).click();
    await expect(page.getByText("Datos guardados.")).toBeVisible();
  });

  await test.step("borrar está bloqueado mientras tenga turnos futuros", async () => {
    await expect(page.getByRole("region", { name: "Borrar datos del cliente" }).getByText("Primero cancelá sus turnos futuros.")).toBeVisible();
  });

  await test.step("cancelar turnos futuros en lote", async () => {
    await page.getByRole("region", { name: "Próximos" }).getByRole("button", { name: "Cancelar turnos futuros" }).click();
    await expect(page.getByRole("heading", { name: "Cancelar turnos futuros", level: 3 })).toBeFocused();
    await expect(page.getByRole("button", { name: "Cancelar 2 turnos" })).toBeVisible();
    await revisar(page, "cliente-cancelar", info);
    await page.getByRole("button", { name: "Cancelar 2 turnos" }).click();
    await expect(page.getByText("Cancelamos 2 turnos.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Borrar datos del cliente" })).toBeVisible();
  });

  await test.step("borrar datos con la casilla", async () => {
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByRole("checkbox", { name: "Entiendo que no se puede deshacer" })).toBeFocused();
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByText("Marcá la casilla para confirmar.")).toBeVisible();
    await revisar(page, "cliente-borrar", info);
    await page.getByRole("checkbox", { name: "Entiendo que no se puede deshacer" }).check();
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByRole("heading", { name: "Cliente eliminado", level: 1 })).toBeVisible();
    await expect(page.getByText(/^Datos borrados el /)).toBeVisible();
    await revisar(page, "cliente-borrado", info);
  });
});

test("profesional: ve solo su agenda y no tiene Clientes", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const pro = await persona(browser, baseURL!, "ag-pro", info, EQUIPO[2]!);
  const dia = diaAR(7);
  const suyo = await cargar(n, { servicio: 3, pro: 3, dia, hora: "10:00", nombre: `Paula Suya ${MARCA}` });
  const ajeno = await cargar(n, { servicio: 3, pro: 1, dia, hora: "10:00", nombre: `Nora Ajena ${MARCA}` });
  expect((await n.dueno.post(`/api/v1/panel/professionals/${n.pros[3]!.id}/invite`, { email: pro.email })).status).toBe(201);
  const mail = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(mail.file);
  expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
  expect((await pro.put("/api/v1/panel/active-business", { businessId: n.id })).status).toBe(200);

  const page = pro.page;
  await aAgenda(page, `dia=${dia}`);
  await expect(tarjeta(page, suyo.id)).toBeVisible();
  await expect(page.locator(`[data-turno="${ajeno.id}"]`)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Clientes" })).toHaveCount(0);
  await revisar(page, "agenda-profesional", info);
  const hoja = await abrirDetalle(page, suyo.id);
  await expect(hoja.getByRole("heading", { name: "Turnos de este cliente con vos" })).toBeVisible();
  await expect(hoja.getByRole("link", { name: "Ver ficha del cliente" })).toHaveCount(0);
  await revisar(page, "agenda-profesional-detalle", info);
  await page.goto("/panel/clientes");
  await expect(page.getByRole("heading", { name: "Esta sección es del dueño del negocio" })).toBeVisible();
});

test("negocio suspendido: se ve todo, sin botones para cambiar", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const dia = diaAR(8);
  const t = await cargar(n, { servicio: 1, pro: 0, dia, hora: "12:00", nombre: `Ana Suspendida ${MARCA}` });
  const filas = await sql`update subscription set status = 'suspendida'::subscription_status where business_id = ${n.id} returning id`;
  expect(filas).toHaveLength(1);
  try {
    await aAgenda(page, `dia=${dia}`);
    const banner = page.getByText(/^Tu negocio está suspendido: podés ver la agenda y los clientes, pero no hacer cambios\./);
    await expect(banner).toBeVisible();
    await expect(page.getByRole("link", { name: "Escribinos" }).first()).toHaveAttribute("href", /^mailto:.+@example\.com$/);
    await expect(page.getByRole("link", { name: "Nuevo turno" })).toHaveCount(0);
    await revisar(page, "agenda-suspendido", info);
    const hoja = await abrirDetalle(page, t.id);
    await expect(hoja.getByRole("heading", { name: "Acciones" })).toHaveCount(0);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
    await expect(page).not.toHaveURL(/turno=/);
    await page.goto(`/panel/clientes/${t.clientId}`);
    await expect(page.getByRole("heading", { name: `Ana Suspendida ${MARCA}`, level: 1 })).toBeVisible();
    for (const nombre of ["Editar datos", "Cancelar turnos futuros", "Borrar datos del cliente", "Guardar nota"]) {
      await expect(page.getByRole("button", { name: nombre })).toHaveCount(0);
    }
    await revisar(page, "cliente-suspendido", info);
    await page.goto(`/panel/agenda/nuevo?dia=${dia}`);
    await expect(page.getByRole("button", { name: "Guardar turno" })).toHaveCount(0);
  } finally {
    await sql`update subscription set status = 'activa'::subscription_status where business_id = ${n.id}`;
  }
});

test("bordes: feriado en un día sin turnos, profesional inactivo y turno que cruza la medianoche en la semana", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info, "-bordes");
  const page = n.dueno.page;
  const lista = page.locator("[data-agenda-lista]");

  await test.step("01.5: el feriado se ve aunque el día no tenga turnos", async () => {
    const libre = diaAR(12);
    const r = await n.dueno.post("/api/v1/panel/time-off", { professionalId: null, startsAt: iso(libre, "00:00"), endsAt: iso(diaAR(13), "00:00"), kind: "feriado", reason: null });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    await aAgenda(page, `dia=${libre}`);
    await expect(lista.getByRole("list", { name: "Bloqueos del día" }).filter({ visible: true }).getByText("Feriado", { exact: true })).toBeVisible();
    await expect(lista.getByText("No hay turnos para este día").filter({ visible: true })).toBeVisible();
    await revisar(page, "agenda-feriado-sin-turnos", info);
  });

  await test.step("E8-02: el profesional desactivado con turnos se rotula Inactivo", async () => {
    const dia = diaAR(11);
    const t = await cargar(n, { servicio: 1, pro: 4, dia, hora: "10:00", nombre: `Lía Inactiva ${MARCA}` });
    expect((await n.dueno.patch(`/api/v1/panel/professionals/${n.pros[4]!.id}`, { active: false })).status).toBe(200);
    await aAgenda(page, `dia=${dia}`);
    await expect(tarjeta(page, t.id)).toBeVisible();
    await expect(lista.getByText("Inactivo").filter({ visible: true }).first()).toBeVisible();
    if (esMovil(info)) await expect(page.getByRole("button", { name: `${EQUIPO[3]} Inactivo` })).toBeVisible();
    await revisar(page, "agenda-inactivo", info);
  });

  await test.step("§0: el turno que cruza la medianoche aparece en los dos días de la semana", async () => {
    const offset = [2, 3, 4, 5, 6, 7, 8].find((o) => new Date(`${diaAR(o)}T12:00:00Z`).getUTCDay() !== 0)!;
    const dia = diaAR(offset);
    const siguiente = diaAR(offset + 1);
    const t = await cargar(n, { servicio: 3, pro: 0, dia, hora: "23:30", nombre: `Noa Trasnoche ${MARCA}` });
    await aAgenda(page, `dia=${dia}&vista=semana&pro=${n.pros[0]!.id}`);
    if (esMovil(info)) {
      const diaSiguiente = page.locator("section.solo-movil ol > li").filter({ has: page.locator(`a[href*="dia=${siguiente}"]`) });
      await expect(diaSiguiente).toContainText(`00:00 Noa Trasnoche ${MARCA}`);
      await expect(diaSiguiente).toContainText(/0 turnos|Cerrado/);
    } else {
      const piezas = lista.locator(`[data-turno="${t.id}"]`).filter({ visible: true });
      await expect(piezas).toHaveCount(2);
      await expect(piezas.nth(0)).toContainText("23:30");
      await expect(piezas.nth(1)).toContainText("Viene de ayer, hasta 00:30");
      await sinCortes(page, "agenda-semana-medianoche", []);
    }
    await revisar(page, "agenda-semana-medianoche", info);
  });
});

test("50 turnos en un día: carga de la agenda en el navegador", async ({ browser, baseURL }, info) => {
  test.setTimeout(300_000);
  const n = await negocio(browser, baseURL!, info, "-50");
  const dia = diaAR(10);
  for (let p = 0; p < 5; p++)
    for (let i = 0; i < 10; i++) await cargar(n, { servicio: 5, pro: p, dia, hora: aHora(9 * 60 + i * 30), nombre: `Clienta ${p}-${i} ${MARCA}` });
  const page = n.dueno.page;
  type Vuelta = { total: number; js: number; agenda: number; bytes: number };
  const medir = async (etiqueta: string) => {
    const vueltas: Vuelta[] = [];
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      await page.goto(`/panel/agenda?dia=${dia}`);
      await page.waitForFunction(
        () => [...document.querySelectorAll<HTMLElement>("[data-agenda-lista] [data-turno]")].filter((el) => el.checkVisibility()).length >= 50,
        undefined,
        { polling: "raf", timeout: 30_000 },
      );
      const total = await page.evaluate(() => performance.now());
      vueltas.push(
        await page.evaluate((total) => {
          const recursos = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
          const yo = recursos.find((e) => e.name.includes("/api/v1/panel/me"));
          const agenda = recursos.find((e) => e.name.includes("/api/v1/panel/agenda?"));
          const bytes = recursos.filter((e) => e.name.includes("/_next/static/")).reduce((s, e) => s + e.transferSize, 0);
          return { total: Math.round(total), js: Math.round(yo?.startTime ?? 0), agenda: Math.round(total - (agenda?.startTime ?? 0)), bytes };
        }, total),
      );
    }
    const mediana = (k: keyof Vuelta) => vueltas.slice(1).map((v) => v[k]).sort((x, y) => x - y)[1]!;
    const texto =
      `${info.project.name} ${etiqueta}: total ${vueltas.map((v) => v.total).join(" / ")} ms (mediana de las 3 últimas ${mediana("total")} ms); ` +
      `app lista para pedir datos a los ${mediana("js")} ms; del pedido de la agenda a 50 tarjetas visibles ${mediana("agenda")} ms; ` +
      `estáticos transferidos ${Math.round(mediana("bytes") / 1024)} KB`;
    info.annotations.push({ type: "medicion", description: texto });
    console.log(`[medicion] 50 turnos (5 profesionales), desde el inicio de la navegación hasta 50 tarjetas visibles. ${texto}`);
    return { total: mediana("total"), agenda: mediana("agenda") };
  };
  expect((await medir("sin limitar")).total).toBeLessThan(2000);
  await sinCortes(page, "agenda-50", []);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  try {
    const limitado = await medir("CPU x4, 150 ms de latencia, 1,6 Mbps");
    expect(limitado.agenda).toBeLessThan(2000);
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.detach();
  }
});

test("DIR-06: QR del 2FA en /admin, con la clave a mano y sin que otpauth salga de la página", async ({ browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const admin = await persona(browser, baseURL!, "ag-admin", info, null);
  tracker.userIds.push(await createAccount(sql, { email: admin.email, name: "Director de Prueba", isSuperAdmin: true, canOwnBusiness: false }));
  const p = admin.page;
  const fugas: string[] = [];
  p.on("request", (r) => {
    if (`${r.url()} ${r.postData() ?? ""}`.includes("otpauth")) fugas.push(r.url());
  });
  p.on("console", (m) => {
    if (m.text().includes("otpauth")) fugas.push(`console: ${m.text().slice(0, 40)}`);
  });
  await p.goto("/admin");
  await p.getByLabel("Email").fill(admin.email);
  await p.getByLabel("Contraseña", { exact: true }).fill(E2E_PASSWORD);
  await p.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Configurá la verificación en dos pasos" })).toBeVisible();
  await p.getByLabel("Tu contraseña").fill(E2E_PASSWORD);
  await p.getByRole("button", { name: "Continuar" }).click();
  const qr = p.getByRole("img", { name: "Código QR para agregar BENi a tu app de autenticación" });
  await expect(qr).toBeVisible();
  const caja = await qr.boundingBox();
  expect(caja!.width).toBeGreaterThanOrEqual(180);
  await expect(p.getByText("¿No podés escanearlo? Escribí esta clave:")).toBeVisible();
  await expect(p.locator(".clave-totp")).toBeVisible();
  await revisar(p, "admin-qr", info);
  const secreto = (await p.locator(".clave-totp").textContent())!.replace(/\s/g, "");
  await p.getByLabel("Código de 6 números que muestra la app").fill(totpFromUri(`otpauth://totp/BENi?secret=${secreto}`));
  await p.getByRole("button", { name: "Verificar y activar" }).click();
  await expect(p.getByRole("heading", { name: "Guardá tus códigos de respaldo" })).toBeFocused();
  expect(fugas).toEqual([]);
});

test("BE-2: la gestión manda expectedStartsAt y, si el turno cambió, avisa y vuelve a pedir", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info);
  const cliente = await persona(browser, baseURL!, "ag-cliente", info, null);
  const page = cliente.page;
  const dia = diaAR(12);
  await page.goto(`/${n.slug}`);
  const r = await cliente.post(`/api/v1/public/${n.slug}/appointments`, {
    serviceId: n.servicios[5],
    professionalId: n.pros[0]!.id,
    startsAt: iso(dia, "10:00"),
    client: { name: `Elena ${MARCA}`, phone: nuevoTelefono(), email: null },
    comment: null,
    acceptPrivacy: true,
    website: "",
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  const id = r.json.appointmentId as string;
  const original = new Date(iso(dia, "10:00")).toISOString();

  await page.goto(r.json.manageUrl);
  await page.getByRole("button", { name: "Cambiar día u hora" }).click();
  await expect(page.locator("main h1")).toHaveText("Elegí el nuevo horario");
  const libre = page.locator(".hora:not(.hora--actual) input").first();
  await libre.check({ force: true });

  await test.step("el negocio lo mueve mientras la clienta mira: 409 y aviso", async () => {
    const version = (await n.dueno.get(`/api/v1/panel/appointments/${id}`)).json.version as string;
    const mov = await n.dueno.post(`/api/v1/panel/appointments/${id}/move`, { version, startsAt: iso(dia, "18:00"), professionalId: n.pros[0]!.id });
    expect(mov.status, JSON.stringify(mov.json)).toBe(200);
    const pedido = page.waitForRequest((x) => x.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: /^Pasar al / }).click();
    const body = (await pedido).postDataJSON() as { expectedStartsAt: string };
    expect(new Date(body.expectedStartsAt).toISOString()).toBe(original);
    await expect(page.getByRole("alert").filter({ hasText: "Este turno cambió mientras lo mirabas." })).toBeVisible();
    await expect(page.locator(".talon__hora")).toHaveText("18:00");
    await revisar(page, "agenda-gestion-cambiado", info);
  });
});

/** El día elegido de la tira del celular entra entero en lo visible de la tira. */
async function diaElegidoVisible(page: Page, dia: string) {
  const tira = page.getByRole("navigation", { name: "Días de la semana" });
  const elegido = tira.locator('a[aria-current="date"]');
  await expect(elegido).toHaveAttribute("href", new RegExp(`dia=${dia}`));
  await expect
    .poll(async () => {
      const [t, e] = await Promise.all([tira.boundingBox(), elegido.boundingBox()]);
      return !!t && !!e && e.x >= t.x - 0.5 && e.x + e.width <= t.x + t.width + 0.5;
    }, { message: `el ${dia} queda fuera de la tira` })
    .toBe(true);
}

test("tira de días (celular): el día elegido queda visible al cargar y al cambiar de día", async ({ browser, baseURL }, info) => {
  test.skip(!esMovil(info), "La tira de días es del celular");
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const hoy = diaAR(0);
  const lunes = (() => {
    const semana = new Date(`${hoy}T12:00:00Z`).getUTCDay();
    return diaFmt.format(new Date(Date.parse(`${hoy}T12:00:00Z`) - ((semana + 6) % 7) * 86_400_000));
  })();
  const sumar = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const domingo = sumar(lunes, 6);

  await aAgenda(page, `dia=${domingo}`);
  await diaElegidoVisible(page, domingo);
  await page.reload();
  await expect(page.locator("[data-agenda-lista]")).toBeVisible();
  await diaElegidoVisible(page, domingo);

  await aAgenda(page, `dia=${lunes}`);
  await diaElegidoVisible(page, lunes);
  for (let i = 1; i <= 7; i += 1) {
    await page.getByRole("button", { name: "Día siguiente" }).click();
    await expect(page).toHaveURL(new RegExp(`dia=${sumar(lunes, i)}`));
    await diaElegidoVisible(page, sumar(lunes, i));
  }
  for (let i = 6; i >= 4; i -= 1) {
    await page.getByRole("button", { name: "Día anterior" }).click();
    await diaElegidoVisible(page, sumar(lunes, i));
  }
  await page.getByRole("navigation", { name: "Días de la semana" }).locator("a").first().click();
  await diaElegidoVisible(page, lunes);
});

test("QA8-06: en la semana de escritorio ninguna etiqueta se sale de su tarjeta (1024, 1280 y 1440)", async ({ browser, baseURL }, info) => {
  test.skip(esMovil(info), "La grilla de la semana es de escritorio");
  test.setTimeout(180_000);
  const n = await negocio(browser, baseURL!, info, "-qa806");
  const page = n.dueno.page;
  const dia = diaAR(2);
  const confirmado = await cargar(n, { servicio: 5, pro: 0, dia, hora: "10:00", nombre: `Confirmada ${MARCA}` });
  const cancelado = await cargar(n, { servicio: 5, pro: 0, dia, hora: "11:00", nombre: `Cancelada ${MARCA}` });
  const fuera = await cargar(n, { servicio: 5, pro: 0, dia, hora: "20:00", nombre: `Tarde ${MARCA}` });
  const c = await n.dueno.post(`/api/v1/panel/appointments/${cancelado.id}/cancel`, { version: cancelado.version, reason: null });
  expect(c.status, JSON.stringify(c.json)).toBe(200);

  for (const ancho of [1024, 1280, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await aAgenda(page, `dia=${dia}&vista=semana`);
    const semana = page.locator(".grilla--semana");
    await expect(semana.locator(`[data-turno="${cancelado.id}"]`).getByText("Cancelado por el negocio")).toBeVisible();
    await expect(semana.locator(`[data-turno="${confirmado.id}"]`).getByText("Confirmado")).toBeVisible();
    await expect(semana.locator(`[data-turno="${fuera.id}"]`).getByText("Fuera de horario")).toBeVisible();
    const desbordes = await semana.evaluate((grilla) => {
      const out: string[] = [];
      for (const turno of grilla.querySelectorAll<HTMLElement>(".turno")) {
        const t = turno.getBoundingClientRect();
        for (const badge of turno.querySelectorAll<HTMLElement>(".badge")) {
          const b = badge.getBoundingClientRect();
          if (b.left < t.left - 0.5 || b.right > t.right + 0.5 || badge.scrollWidth > badge.clientWidth + 1) {
            out.push(`"${badge.textContent?.trim()}" ${Math.round(b.left)}-${Math.round(b.right)} fuera de ${Math.round(t.left)}-${Math.round(t.right)}`);
          }
        }
      }
      return out;
    });
    expect(desbordes, `semana a ${ancho} px`).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("detalle del turno: 'Ver ficha del cliente' va en su propio renglón, separado del nombre", async ({ browser, baseURL }, info) => {
  const n = await negocio(browser, baseURL!, info);
  const page = n.dueno.page;
  const dia = diaAR(4);
  const t = await cargar(n, { servicio: 5, pro: 0, dia, hora: "12:00", nombre: `Ficha ${MARCA}` });
  for (const ancho of esMovil(info) ? [390] : [1280]) {
    await page.setViewportSize({ width: ancho, height: esMovil(info) ? 844 : 800 });
    await aAgenda(page, `dia=${dia}`);
    const hoja = await abrirDetalle(page, t.id);
    const enlace = hoja.getByRole("link", { name: "Ver ficha del cliente" });
    await expect(enlace).toBeVisible();
    const separacion = await enlace.evaluate((link) => {
      const valor = link.closest(".dato__val")!;
      const nombre = document.createRange();
      nombre.selectNodeContents(valor.firstChild!);
      const n = nombre.getBoundingClientRect();
      const l = link.getBoundingClientRect();
      return { arriba: l.top - n.bottom, mismaFila: l.top < n.bottom && l.left < n.right + 8 };
    });
    expect(separacion.mismaFila, `a ${ancho} px el enlace sigue pegado al nombre`).toBe(false);
    expect(separacion.arriba).toBeGreaterThanOrEqual(0);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
  }
  await page.setViewportSize(esMovil(info) ? { width: 375, height: 812 } : { width: 1280, height: 800 });
});
