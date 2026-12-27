import { createHash } from "node:crypto";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { registerVerified, type Actor } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { realPng } from "./support/images";
import { linkIn, messagesTo, waitForMessage, type OutboxMessage } from "./support/outbox";
import { nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./frontend/ayuda";

/**
 * QA de la etapa 7 (emails y link de gestión) y de DIR-01..04, contra los criterios de aceptación.
 * Todo corre sobre un negocio propio por perfil. La base solo se toca por id y solo para lo que el reloj
 * o una pantalla que no existe no permiten producir (adelantar un recordatorio, vencer un link, turno pasado,
 * cancelado por el negocio, suspensión, bloqueo sin autor). La falla de envío se provoca poniendo un archivo
 * donde va la carpeta .data/outbox: no se toca código.
 */
const AR = "America/Argentina/Buenos_Aires";
const DIA = 86_400_000;
const HORA = 3_600_000;
const MARCA = `Q7${RUN}`;
const OUTBOX = path.join(process.cwd(), ".data", "outbox");
const CRON = process.env.CRON_SECRET ?? "qa-cron-secret-solo-para-pruebas-locales";
const TOKEN = /\/gestion\/([A-Za-z0-9_-]{43})$/;
const NO_VALIDO = "Este link no es válido";
const SUSPENDIDO = "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.";
const EXTRANJERO = "Por ahora solo aceptamos teléfonos de Argentina.";

const cuandoEmail = (iso: string) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: AR, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const horaDe = (iso: string) => new Intl.DateTimeFormat("es-AR", { timeZone: AR, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const diaAR = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: AR }).format(new Date(ms));
const hash = (token: string) => createHash("sha256").update(token).digest();
const tokenDe = (url: string) => new URL(url, "http://x").pathname.split("/").at(-1)!;

const tracker = new Tracker();
const actores: Actor[] = [];
let sql: Sql;
let dueno: Actor;
let pro: Actor;
let neg: { id: string; slug: string; nombre: string; contacto: string; servicio: string; pro1: string; pro2: string };
let serie = Number(String(Date.now()).slice(-6));
let base = "";

const esMovil = (info: TestInfo) => info.project.name.startsWith("movil");
const telefono = () => {
  serie += 1;
  const n = String(serie % 10_000_000).padStart(7, "0");
  return `11 5${n.slice(0, 3)}-${n.slice(3)}`;
};
const ipAzar = () => `10.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

async function persona(browser: Browser, info: TestInfo, etiqueta: string) {
  const a = await nuevaPersona(browser, base, `${etiqueta}-${info.project.name}-${serie++}`, info);
  actores.push(a);
  await a.page.goto("/");
  return a;
}

const ajustar = async (cambios: Record<string, unknown>) => {
  const r = await dueno.patch("/api/v1/panel/business", cambios);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
};

async function suscripcion(estado: "suspendida" | "activa") {
  const filas = await sql`update subscription set status = ${estado}::subscription_status where business_id = ${neg.id} returning id`;
  expect(filas).toHaveLength(1);
}

/** Huecos libres desde `horas` en adelante, por la API pública. */
async function huecos(actor: Actor, horas: number, profesional = neg.pro1): Promise<string[]> {
  const from = diaAR(Date.now() + horas * HORA);
  const r = await actor.api("GET", `/api/v1/public/${neg.slug}/availability?serviceId=${neg.servicio}&professionalId=${profesional}&from=${from}&days=3`, { headers: { "x-real-ip": ipAzar() } });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const min = Date.now() + horas * HORA;
  return r.json.days.flatMap((d: { slots: { startsAt: string }[] }) => d.slots.map((s) => s.startsAt)).filter((s: string) => Date.parse(s) >= min);
}

interface Turno {
  id: string;
  manageUrl: string;
  token: string;
  emailSent: boolean;
  startsAt: string;
  email: string | null;
  nombre: string;
  telefono: string;
}

async function reservar(actor: Actor, startsAt: string, extra: { profesional?: string; email?: string | null; nombre?: string; comentario?: string | null } = {}): Promise<Turno> {
  const nombre = extra.nombre ?? `Cliente ${MARCA} ${serie}`;
  const tel = telefono();
  const email = extra.email === undefined ? `q7-cli-${RUN}-${serie}@example.com` : extra.email;
  const r = await actor.api("POST", `/api/v1/public/${neg.slug}/appointments`, {
    headers: { "x-real-ip": ipAzar() },
    body: { serviceId: neg.servicio, professionalId: extra.profesional ?? neg.pro1, startsAt, client: { name: nombre, phone: tel, email }, comment: extra.comentario ?? null, acceptPrivacy: true, website: "" },
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  expect(r.json.manageUrl).toMatch(TOKEN);
  return { id: r.json.appointmentId, manageUrl: r.json.manageUrl, token: tokenDe(r.json.manageUrl), emailSent: r.json.emailSent, startsAt, email, nombre, telefono: tel };
}

const pedirGestion = (actor: Actor, token: string, accion: "" | "cancel" | "reschedule" = "", body?: unknown) =>
  actor.api(accion ? "POST" : "GET", `/api/v1/manage/${token}${accion ? `/${accion}` : ""}`, { headers: { "x-real-ip": ipAzar() }, ...(accion ? { body: body ?? {} } : {}) });

/** BE-2 (etapa 8): reprogramar exige `expectedStartsAt`, el horario que la persona está viendo. */
async function gestion(actor: Actor, token: string, accion: "" | "cancel" | "reschedule" = "", body?: unknown) {
  if (accion !== "reschedule") return pedirGestion(actor, token, accion, body);
  const visto = (await pedirGestion(actor, token)).json.appointment.startsAt as string;
  return pedirGestion(actor, token, accion, { expectedStartsAt: visto, ...(body as object) });
}

interface Fila {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  cancel_reason: string | null;
  last_error: string | null;
  scheduled_for: Date;
  next_attempt_at: Date | null;
  to_email: string;
}
const filas = (turno: string) => sql<Fila[]>`select id, kind, status, attempts, cancel_reason, last_error, scheduled_for, next_attempt_at, to_email from notification where appointment_id = ${turno} order by scheduled_for, kind`;

async function cron(actor: Actor, secreto = CRON) {
  return actor.api("POST", "/api/cron/notifications", { headers: { authorization: `Bearer ${secreto}` } });
}

/** Adelanta SOLO las filas indicadas, por id. */
async function adelantar(ids: string[]) {
  for (const id of ids) await sql`update notification set scheduled_for = least(scheduled_for, now() - interval '1 second'), next_attempt_at = now() - interval '1 second' where id = ${id} and status = 'pendiente'`;
}

async function revisar(page: Page, nombre: string, info: TestInfo) {
  await expect(page.locator("[role=status] .esqueleto")).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (esMovil(info)) await objetivos44(page, nombre);
}

const titulo = (page: Page, texto: string | RegExp) => expect(page.locator("main h1")).toHaveText(texto);

/** Contenido común de un email del turno: HTML y texto, pie, nombre del negocio, sin datos ajenos. */
function revisarEmail(m: OutboxMessage, esperado: string[], prohibido: string[]) {
  for (const parte of [neg.nombre, "Enviado por BENi", ...esperado]) {
    expect.soft(m.text, `texto de "${m.subject}" contiene ${parte}`).toContain(parte);
    expect.soft(m.html.replace(/&amp;/g, "&"), `html de "${m.subject}" contiene ${parte}`).toContain(parte);
  }
  // El texto plano no lleva marcado de la plantilla (lo que escribió el usuario sí puede traer "<").
  expect(m.text).not.toMatch(/<\/?(p|div|a|strong|img)\b/);
  expect(m.html).toContain("<p");
  for (const ajeno of prohibido) {
    expect.soft(`${m.subject}\n${m.text}\n${m.html}`, `"${m.subject}" no filtra ${ajeno}`).not.toContain(ajeno);
  }
  expect((m as OutboxMessage & { fromName?: string }).fromName).toBe(`${neg.nombre} por BENi`);
}

test.describe.configure({ mode: "default" });

test.beforeAll(async ({ browser, baseURL }, info) => {
  test.setTimeout(120_000);
  base = baseURL!;
  sql = openSql();
  dueno = await persona(browser, info, "q7-dueno");
  await registerVerified(dueno, tracker, `Dueña ${MARCA}`);
  const corto = info.project.name.slice(-3);
  const slug = `q7-${RUN}-${corto}`;
  const nombre = `Peluquería ${MARCA}`;
  const contacto = `q7-contacto-${RUN}-${corto}@example.com`;
  const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug, category: "peluqueria", phone: "+54 11 4555-1234", whatsapp: "11 5555-0000", address: "Calle Ficticia 742, Ciudad Demo" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  await ajustar({ minAdvanceMin: 0, maxAdvanceDays: 60, slotIntervalMin: 30, bufferMin: 0, cancelLimitHours: 2, reminderEnabled: true, reminderHoursBefore: 24, contactEmail: contacto, maxFuturePerPhone: 3 });
  const pro1 = (await dueno.get("/api/v1/panel/professionals")).json[0].id as string;
  const p2 = await dueno.post("/api/v1/panel/professionals", { displayName: "Marcos QA" });
  expect(p2.status).toBe(201);
  const pro2 = p2.json.id as string;
  const semana = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "00:00", end: "23:30" }));
  for (const p of [pro1, pro2]) expect((await dueno.put(`/api/v1/panel/professionals/${p}/schedule`, { weekly: semana })).status).toBe(200);
  const s = await dueno.post("/api/v1/panel/services", { name: "Corte y brushing", durationMin: 30, priceCents: 1_250_000, professionalIds: [pro1, pro2] });
  expect(s.status, JSON.stringify(s.json)).toBe(201);
  neg = { id: b.json.id, slug, nombre, contacto, servicio: s.json.id, pro1, pro2 };

  pro = await persona(browser, info, "q7-pro");
  expect((await dueno.post(`/api/v1/panel/professionals/${pro2}/invite`, { email: pro.email })).status).toBe(201);
  const inv = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(inv.file);
  await registerVerified(pro, tracker, "Marcos QA");
  expect((await pro.post(`/api/v1/invitations/${linkIn(inv).split("/").at(-1)}/accept`)).status).toBe(200);
  await pro.put("/api/v1/panel/active-business", { businessId: neg.id });
});

test.afterAll(async () => {
  test.setTimeout(60_000);
  for (const a of actores) await a.context.close().catch(() => undefined);
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  for (const n of await readdir(OUTBOX).catch(() => [] as string[])) {
    const f = path.join(OUTBOX, n);
    if ((await readFile(f, "utf8").catch(() => "")).includes(RUN)) await rm(f, { force: true });
  }
  await sql.end();
});

test("EML-01/03/04/05 y GES-01/02/03: reserva, reprogramación y cancelación con sus emails", async ({ browser }, info) => {
  const otro = await persona(browser, info, "q7-otro");
  const cli = await persona(browser, info, "q7-ana");
  const libres = await huecos(cli, 72);
  const ajeno = await reservar(otro, libres[0]!, { nombre: `Zoraida ${MARCA}` });
  const t = await reservar(cli, libres[2]!, { profesional: neg.pro2, nombre: `Ana ${MARCA}`, comentario: "Llego en bici" });
  const prohibido = [ajeno.nombre, "Zoraida", ajeno.email!, ajeno.telefono.slice(3)];
  const comun = ["Corte y brushing", "Marcos QA", cuandoEmail(t.startsAt)];

  const conf = await waitForMessage(t.email!, `Tu turno en ${neg.nombre}`);
  revisarEmail(conf, [...comun, "30 min", "12.500", "Calle Ficticia 742, Ciudad Demo", "11 4555-1234", "hasta 2 horas antes", "hora de Argentina"], prohibido);
  expect((conf as OutboxMessage & { replyTo?: string }).replyTo).toBe(neg.contacto);
  const linkEmail = linkIn(conf);
  expect(new URL(linkEmail).origin).toBe(new URL(base).origin);
  expect(new URL(linkEmail).pathname).toMatch(TOKEN);
  expect(conf.html).toContain(`href="${linkEmail}"`);

  for (const destino of [neg.contacto, pro.email]) {
    const aviso = (await messagesTo(destino)).filter((m) => m.subject.startsWith("Nueva reserva") && m.text.includes(t.nombre));
    expect(aviso, `aviso de reserva a ${destino}`).toHaveLength(1);
    revisarEmail(aviso[0]!, [...comun, t.nombre, t.telefono.slice(3), "Nueva reserva", "Llego en bici"], [...prohibido, "/gestion/"]);
  }

  await test.step("el link del email abre el turno y no expone datos de contacto ni ids", async () => {
    await cli.page.goto(linkEmail);
    await titulo(cli.page, "Hola, Ana");
    await revisar(cli.page, "turno", info);
    const dto = await gestion(cli, tokenDe(linkEmail));
    const cuerpo = JSON.stringify(dto.json);
    for (const dato of [t.email!, t.telefono.slice(3), t.id, ajeno.id, "Zoraida"]) expect(cuerpo).not.toContain(dato);
    expect(dto.headers["cache-control"]).toBe("no-store");
  });

  const [viejo] = (await filas(t.id)).filter((f) => f.kind === "recordatorio");
  expect(viejo!.status).toBe("pendiente");
  expect(viejo!.scheduled_for.getTime()).toBe(Date.parse(t.startsAt) - 24 * HORA);

  let nuevaHora = "";
  let nuevoInicio = "";
  let linkNuevo = "";
  await test.step("reprogramar por pantalla: doble clic manda un solo pedido", async () => {
    const page = cli.page;
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await titulo(page, "Elegí el nuevo horario");
    await revisar(page, "reprogramar", info);
    const libre = page.locator(".hora:not(.hora--actual) input").last();
    nuevaHora = await libre.inputValue();
    await libre.check({ force: true });
    let posts = 0;
    page.on("request", (r) => void (r.url().endsWith("/reschedule") && posts++));
    const resp = page.waitForResponse((r) => r.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: new RegExp(`^Pasar al .+ a las ${nuevaHora}$`) }).dblclick();
    const json = await (await resp).json();
    nuevoInicio = json.appointment.startsAt;
    linkNuevo = json.manageUrl;
    await titulo(page, new RegExp(`^Nuevo horario: .+ a las ${nuevaHora}$`));
    expect(posts).toBe(1);
    await revisar(page, "reprogramado", info);
    await page.goBack();
    await expect(page.locator("main h1")).toBeVisible();
  });

  const repro = await waitForMessage(t.email!, "cambió de horario");
  revisarEmail(repro, ["Corte y brushing", "Marcos QA", `Antes: ${cuandoEmail(t.startsAt)}`, `Fecha y hora: ${cuandoEmail(nuevoInicio)}`], prohibido);
  const linkRepro = linkIn(repro);
  expect(linkRepro).not.toBe(linkEmail);
  for (const destino of [neg.contacto, pro.email]) {
    const aviso = (await messagesTo(destino)).filter((m) => m.subject.startsWith("Turno reprogramado") && m.text.includes(t.nombre));
    expect(aviso).toHaveLength(1);
    revisarEmail(aviso[0]!, [t.nombre, `Antes: ${cuandoEmail(t.startsAt)}`, `Ahora: ${cuandoEmail(nuevoInicio)}`, "cambió el horario"], [...prohibido, "/gestion/"]);
  }
  await cli.page.goto(linkRepro);
  await titulo(cli.page, "Hola, Ana");
  await expect(cli.page.locator(".talon__hora")).toHaveText(nuevaHora);

  const recordatorios = (await filas(t.id)).filter((f) => f.kind === "recordatorio");
  expect(recordatorios.map((f) => f.status).sort()).toEqual(["cancelado", "pendiente"]);
  expect(recordatorios.find((f) => f.status === "pendiente")!.scheduled_for.getTime()).toBe(Date.parse(nuevoInicio) - 24 * HORA);

  await test.step("cancelar dentro de plazo, con motivo; repetir no manda otro email", async () => {
    const page = cli.page;
    await page.getByRole("button", { name: "Cancelar turno" }).click();
    await titulo(page, /^¿Cancelás el turno/);
    await revisar(page, "cancelar", info);
    await page.getByLabel(/^Motivo/).fill("Viaje <b>ñandú</b> ✂");
    let posts = 0;
    page.on("request", (r) => void (r.url().endsWith("/cancel") && posts++));
    await page.getByRole("button", { name: "Sí, cancelar el turno" }).dblclick();
    await titulo(page, "Listo, cancelamos tu turno");
    expect(posts).toBe(1);
    await revisar(page, "cancelado", info);
    const token = tokenDe(linkRepro);
    const repetidos = await Promise.all([gestion(cli, token, "cancel"), gestion(cli, token, "cancel")]);
    expect(repetidos.map((r) => r.status)).toEqual([200, 200]);
  });

  const cancel = await waitForMessage(t.email!, "Turno cancelado");
  revisarEmail(cancel, ["Cancelaste tu turno", "Corte y brushing", "Marcos QA", cuandoEmail(nuevoInicio), "Reservar otro turno"], prohibido);
  expect(linkIn(cancel)).toBe(`${base}/${neg.slug}`);
  expect((await messagesTo(t.email!)).filter((m) => m.subject.startsWith("Turno cancelado"))).toHaveLength(1);
  for (const destino of [neg.contacto, pro.email]) {
    const aviso = (await messagesTo(destino)).filter((m) => m.subject.startsWith("Turno cancelado") && m.text.includes(t.nombre));
    expect(aviso, `un solo aviso de cancelación a ${destino}`).toHaveLength(1);
    revisarEmail(aviso[0]!, [t.nombre, t.telefono.slice(3), cuandoEmail(nuevoInicio), "canceló su turno", "Motivo: Viaje"], [...prohibido, "/gestion/"]);
    expect(aviso[0]!.html).not.toContain("<b>ñandú");
  }
  const finales = await filas(t.id);
  expect(finales.filter((f) => f.kind === "recordatorio").map((f) => f.status)).toEqual(["cancelado", "cancelado"]);
  expect(finales.filter((f) => f.kind === "cancelacion")).toHaveLength(1);

  await cli.page.goto(linkIn(cancel));
  await expect(cli.page.getByRole("heading", { name: neg.nombre })).toBeVisible();
  expect((await huecos(cli, (Date.parse(nuevoInicio) - Date.now()) / HORA - 1, neg.pro2)).includes(nuevoInicio), "el hueco se libera").toBe(true);
  expect(linkNuevo).toMatch(TOKEN);
});

test("EML-02: recordatorio (se agenda, se omite, sale por cron y se vuelve a verificar al enviar)", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-rec");
  const lejos = await huecos(cli, 96);
  const cerca = await huecos(cli, 6);

  const con = await reservar(cli, lejos[0]!, { nombre: `Rita ${MARCA}` });
  const sinTiempo = await reservar(cli, cerca[0]!);
  expect((await filas(sinTiempo.id)).filter((f) => f.kind === "recordatorio"), "faltan menos de X horas").toEqual([]);
  const sinEmail = await reservar(cli, lejos[1]!, { email: null });
  expect((await filas(sinEmail.id)).filter((f) => f.kind !== "aviso_negocio_nueva")).toEqual([]);
  await ajustar({ reminderEnabled: false });
  const apagado = await reservar(cli, lejos[2]!);
  expect((await filas(apagado.id)).filter((f) => f.kind === "recordatorio"), "recordatorio apagado").toEqual([]);
  await ajustar({ reminderEnabled: true });

  const [r] = (await filas(con.id)).filter((f) => f.kind === "recordatorio");
  expect(r!.scheduled_for.getTime()).toBe(Date.parse(con.startsAt) - 24 * HORA);
  expect((await cron(cli, "otro-secreto")).status).toBe(401);
  await cron(cli);
  expect((await messagesTo(con.email!)).filter((m) => m.subject.startsWith("Recordatorio")), "antes de hora no sale").toHaveLength(0);

  await adelantar([r!.id]);
  const corrida = await Promise.all([cron(cli), cron(cli)]);
  expect(corrida.map((c) => c.status)).toEqual([200, 200]);
  const mensajes = (await messagesTo(con.email!)).filter((m) => m.subject.startsWith("Recordatorio"));
  expect(mensajes, "dos corridas a la vez, un solo email").toHaveLength(1);
  revisarEmail(mensajes[0]!, ["Corte y brushing", cuandoEmail(con.startsAt), "30 min", "12.500", "Calle Ficticia 742", "11 4555-1234", "hasta 2 horas antes"], ["Zoraida"]);
  await cli.page.goto(linkIn(mensajes[0]!));
  await titulo(cli.page, "Hola, Rita");

  const apagadoDespues = await reservar(cli, lejos[3]!);
  const [r2] = (await filas(apagadoDespues.id)).filter((f) => f.kind === "recordatorio");
  await ajustar({ reminderEnabled: false });
  await adelantar([r2!.id]);
  await cron(cli);
  await ajustar({ reminderEnabled: true });
  const [despues] = (await filas(apagadoDespues.id)).filter((f) => f.kind === "recordatorio");
  expect([despues!.status, despues!.cancel_reason]).toEqual(["cancelado", "recordatorio_desactivado"]);
  expect((await messagesTo(apagadoDespues.email!)).filter((m) => m.subject.startsWith("Recordatorio"))).toHaveLength(0);
});

test("EML-06 y CL-10: con la bandeja rota la reserva no se pierde, se reintenta y queda 'fallido'", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-falla");
  const lejos = await huecos(cli, 120);
  const respaldo = `${OUTBOX}.qa-bak`;
  let t: Turno | undefined;
  let recupera: Turno | undefined;
  await rename(OUTBOX, respaldo);
  await writeFile(OUTBOX, "bloqueo de QA");
  try {
    t = await reservar(cli, lejos[0]!);
    expect(t.emailSent).toBe(false);
    recupera = await reservar(cli, lejos[1]!);
    let conf = (await filas(t.id)).find((f) => f.kind === "confirmacion")!;
    expect([conf.status, conf.attempts]).toEqual(["pendiente", 1]);
    expect(conf.last_error).toBeTruthy();
    expect(conf.last_error).not.toContain("@");
    expect(conf.last_error).not.toContain("/gestion/");
    expect((await gestion(cli, t.token)).status, "el link de la pantalla sigue vivo").toBe(200);

    const esperas: number[] = [];
    for (let intento = 2; intento <= 4; intento += 1) {
      esperas.push(Math.round((conf.next_attempt_at!.getTime() - Date.now()) / 60_000));
      await adelantar([conf.id]);
      expect((await cron(cli)).json.failed).toBeGreaterThanOrEqual(1);
      conf = (await filas(t.id)).find((f) => f.kind === "confirmacion")!;
      expect(conf.attempts).toBe(intento);
    }
    expect(esperas).toEqual([1, 5, 30]);
    expect([conf.status, conf.next_attempt_at]).toEqual(["fallido", null]);
    const [{ vivos }] = await sql<{ vivos: number }[]>`select count(*)::int as vivos from manage_token where appointment_id = ${t.id} and revoked_at is null`;
    expect(vivos, "los links de envíos fallidos se revocan; queda el de la pantalla").toBe(1);
    const cancelada = await gestion(cli, t.token, "cancel");
    expect(cancelada.status, "la acción no falla por el email").toBe(200);
  } finally {
    await rm(OUTBOX, { force: true });
    // En Windows el nombre puede seguir tomado un instante después de borrar el archivo (EPERM).
    await expect(async () => rename(respaldo, OUTBOX)).toPass({ timeout: 10_000 });
  }
  const pendiente = (await filas(recupera!.id)).find((f) => f.kind === "confirmacion")!;
  await adelantar([pendiente.id]);
  await cron(cli);
  expect((await filas(recupera!.id)).find((f) => f.kind === "confirmacion")!.status).toBe("enviado");
  const m = await waitForMessage(recupera!.email!, "Tu turno en");
  expect((await gestion(cli, tokenDe(linkIn(m)))).status).toBe(200);
});

test("CL-09 y confirmación: link destacado sin email, discreto con email", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-conf");
  const page = cli.page;
  for (const email of [null, `q7-conf-${RUN}-${serie}@example.com`]) {
    const [h] = await huecos(cli, 144 + (email ? 5 : 0));
    const hora = horaDe(h!);
    await page.goto(`/${neg.slug}/reservar?servicio=${neg.servicio}&profesional=${neg.pro1}&dia=${diaAR(Date.parse(h!))}&hora=${encodeURIComponent(hora)}`);
    await page.getByLabel("Nombre y apellido").fill(`Caro ${MARCA}`);
    await page.getByLabel("Teléfono").fill(telefono());
    if (email) await page.getByLabel("Email").fill(email);
    await page.getByLabel(/^Acepto que /).check();
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    await titulo(page, "Te esperamos, Caro");
    await revisar(page, "confirmación", info);
    const link = page.getByRole("link", { name: "Ver, cancelar o reprogramar tu turno" });
    await expect(link).toBeVisible();
    await expect(page.locator(".link-guardar")).toHaveCount(email ? 0 : 1);
    await link.click();
    await titulo(page, "Hola, Caro");
  }
});

test("GES-02/04, P8/P10/P27, D-55: fuera de plazo, vencido, inválido, realizado, cancelado por el negocio, suspendido y pausado", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-estados");
  const page = cli.page;
  const lejos = await huecos(cli, 168);
  const t = await reservar(cli, lejos[0]!, { nombre: `Dora ${MARCA}` });
  const otroHueco = lejos[4]!;
  const ir = async () => {
    await page.goto(t.manageUrl);
    await expect(page.locator("main h1")).toBeVisible();
  };

  await test.step("fuera de plazo: sin botones, con contacto; la API responde 409", async () => {
    const [pronto] = await huecos(cli, 30);
    const p = await reservar(cli, pronto!);
    await ajustar({ cancelLimitHours: 72 });
    await page.goto(p.manageUrl);
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
    await expect(page.getByText("Para cancelar, comunicate con el negocio.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Cancelar turno|Cambiar día/ })).toHaveCount(0);
    await revisar(page, "fuera de plazo", info);
    for (const [accion, body] of [["cancel", {}], ["reschedule", { startsAt: otroHueco, professionalId: neg.pro1 }]] as const) {
      const r = await gestion(cli, p.token, accion, body);
      expect([r.status, r.json.error.code, r.json.reason]).toEqual([409, "ACTION_NOT_ALLOWED", "deadline_passed"]);
    }
    await ajustar({ cancelLimitHours: 2 });
  });

  await test.step("suspendido y pausado: puede cancelar, no reprogramar", async () => {
    for (const estado of ["suspendido", "pausado"] as const) {
      if (estado === "suspendido") await suscripcion("suspendida");
      else await ajustar({ onlineBookingEnabled: false });
      await ir();
      await expect(page.getByRole("button", { name: "Cancelar turno" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
      await expect(page.getByText("Por ahora no se puede cambiar el horario desde acá.")).toBeVisible();
      await expect(page.getByText(/suspend|deuda|pago/i)).toHaveCount(0);
      await revisar(page, estado, info);
      const r = await gestion(cli, t.token, "reschedule", { startsAt: otroHueco, professionalId: neg.pro1 });
      expect([r.status, r.json.reason]).toEqual([409, "unavailable"]);
      if (estado === "suspendido") await suscripcion("activa");
      else await ajustar({ onlineBookingEnabled: true });
    }
    await suscripcion("suspendida");
    const s = await huecos(cli, 0).catch(() => []);
    expect(s.length, "suspendido no ofrece huecos públicos").toBe(0);
    await suscripcion("activa");
    const aCancelar = await reservar(cli, lejos[6]!);
    await suscripcion("suspendida");
    expect((await gestion(cli, aCancelar.token, "cancel")).status).toBe(200);
    await suscripcion("activa");
  });

  await test.step("token inexistente, mal formado y vencido: misma respuesta", async () => {
    const v = await reservar(cli, lejos[8]!);
    const [fila] = await sql<{ dias: number }[]>`select extract(epoch from (m.expires_at - a.ends_at))/86400 as dias from manage_token m join appointment a on a.id = m.appointment_id where m.token_hash = ${hash(v.token)}`;
    expect(Number(fila!.dias), "P27: vence a fin del turno + 7 días").toBe(7);
    expect(await sql`update manage_token set expires_at = now() - interval '1 second' where token_hash = ${hash(v.token)} returning id`).toHaveLength(1);
    const respuestas = [await gestion(cli, v.token), await gestion(cli, "A".repeat(43)), await gestion(cli, "corto"), await gestion(cli, v.token, "cancel")];
    for (const r of respuestas) expect([r.status, r.json.error.message]).toEqual([404, `${NO_VALIDO}.`]);
    await page.goto(v.manageUrl);
    await titulo(page, NO_VALIDO);
    await expect(page.getByText(neg.nombre)).toHaveCount(0);
    await revisar(page, "no válido", info);
  });

  await test.step("turno realizado (pasado en la base): solo lectura", async () => {
    const r = await reservar(cli, lejos[10]!);
    await sql`update appointment set starts_at = now() - interval '3 hours', ends_at = now() - interval '150 minutes', occupied_until = now() - interval '150 minutes' where id = ${r.id}`;
    await page.goto(r.manageUrl);
    await titulo(page, "Este turno ya pasó");
    await expect(page.getByRole("button", { name: /Cancelar turno|Cambiar día/ })).toHaveCount(0);
    await revisar(page, "realizado", info);
    for (const marca of ["asistio", "no_vino"]) {
      await sql`update appointment set status = ${marca}::appointment_status where id = ${r.id}`;
      expect((await gestion(cli, r.token)).json.appointment.status).toBe("realizado");
    }
    const c = await gestion(cli, r.token, "cancel");
    expect([c.status, c.json.reason]).toEqual([409, "finished"]);
  });

  await test.step("cancelado por el negocio (en la base; el panel llega en la etapa 8)", async () => {
    await sql`update appointment set status = 'cancelado_por_negocio', cancelled_at = now(), cancelled_by = 'negocio' where id = ${t.id}`;
    await ir();
    await expect(page.locator(".badge")).toHaveText("Cancelado por el negocio");
    await revisar(page, "cancelado por el negocio", info);
    const c = await gestion(cli, t.token, "cancel");
    expect([c.status, c.json.reason]).toEqual([409, "cancelled"]);
  });
});

test("GES-03: hueco ocupado (409 sin cambios), 'cualquiera', otro profesional y sin conexión", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-repro");
  const otro = await persona(browser, info, "q7-repro2");
  const libres = await huecos(cli, 216);
  const [a, b, c] = [libres[0]!, libres[2]!, libres[4]!];
  const fijo = await reservar(cli, a);
  await reservar(otro, b);

  const ocupado = await gestion(cli, fijo.token, "reschedule", { startsAt: b, professionalId: neg.pro1 });
  expect([ocupado.status, ocupado.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
  const intacto = await gestion(cli, fijo.token);
  expect(intacto.json.appointment.startsAt).toBe(a);
  expect((await filas(fijo.id)).filter((f) => f.kind.includes("reprogramacion"))).toEqual([]);
  const ajeno = await gestion(cli, fijo.token, "reschedule", { startsAt: c, professionalId: neg.pro2 });
  expect(ajeno.status).toBe(422);
  const cualquiera = await gestion(cli, fijo.token, "reschedule", { startsAt: c, professionalId: "any" });
  expect(cualquiera.status, "'any' solo si se reservó con cualquiera").toBe(422);
  const fuera = await gestion(cli, fijo.token, "reschedule", { startsAt: new Date(Date.now() - DIA).toISOString(), professionalId: neg.pro1 });
  expect(fuera.status).toBe(422);

  const auto = await reservar(cli, c, { profesional: "any" });
  expect((await gestion(cli, auto.token)).json.appointment.professionalAuto).toBe(true);
  const movido = await gestion(cli, auto.token, "reschedule", { startsAt: b, professionalId: "any" });
  expect(movido.status, JSON.stringify(movido.json)).toBe(200);
  expect(movido.json.appointment.professional.id, "pro1 está ocupado en b: toma al otro").toBe(neg.pro2);

  await test.step("sin conexión al reprogramar: conserva la elección y el reintento funciona", async () => {
    const page = cli.page;
    await page.goto(fijo.manageUrl);
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    const libre = page.locator(".hora:not(.hora--actual) input").last();
    const valor = await libre.inputValue();
    await libre.check({ force: true });
    await cli.context.setOffline(true);
    await page.getByRole("button", { name: /^Pasar al / }).click();
    const aviso = page.getByRole("alert").filter({ hasText: "Revisá tu conexión" });
    await expect(aviso).toBeVisible();
    await expect(libre).toBeChecked();
    await revisar(page, "sin conexión", info);
    await cli.context.setOffline(false);
    await aviso.getByRole("button", { name: "Reintentar" }).click();
    await titulo(page, new RegExp(`a las ${valor}$`));
  });
});

test("GES-03: reprogramar a un horario dentro del plazo de cancelación confirma el cambio y deja el link", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-cerca");
  const page = cli.page;
  const [lejos] = await huecos(cli, 30);
  const t = await reservar(cli, lejos!, { email: null, nombre: `Elsa ${MARCA}` });
  await ajustar({ cancelLimitHours: 12 });
  try {
    await page.goto(t.manageUrl);
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await titulo(page, "Elegí el nuevo horario");
    await page.locator(".dia input:not([disabled])").first().click({ force: true });
    const libre = page.locator(".hora:not(.hora--actual) input").first();
    await expect(libre).toBeAttached();
    await libre.check({ force: true });
    const resp = page.waitForResponse((r) => r.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: /^Pasar al / }).click();
    const r = await resp;
    expect(r.status()).toBe(200);
    const json = await r.json();
    expect(Date.parse(json.appointment.startsAt) - Date.now()).toBeLessThan(12 * HORA);
    await expect(page.locator("main h1")).toBeVisible();
    if (process.env.CAPTURAS) await page.screenshot({ path: path.join(process.cwd(), "docs", "evidencia", `etapa-7-qa-retest-dentro-del-plazo-${info.project.name}.png`), fullPage: true, animations: "disabled" });
    await expect.soft(page.locator("main h1"), "confirma que el cambio se hizo").toHaveText(/^Nuevo horario: /);
    await expect.soft(page.locator(".link-guardar"), "sin email, el link queda a mano para guardarlo (F10)").toHaveCount(1);
    const guardar = page.locator(".link-guardar");
    await expect(guardar.getByRole("heading")).toHaveText("Guardá este link para volver a tu turno");
    await expect(guardar.getByLabel("Link de tu turno")).toHaveValue(page.url());
    await expect(guardar.getByRole("button", { name: "Copiar link" })).toBeVisible();
    expect(tokenDe(page.url()), "la dirección pasa al link nuevo").not.toBe(t.token);
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toHaveCount(0);
    await revisar(page, "reprogramado dentro del plazo, sin email", info);

    // Después de la confirmación manda el plazo: ver el turno, recargar y el link anterior.
    const hora = horaDe(json.appointment.startsAt);
    const fueraDePlazo = async () => {
      await titulo(page, new RegExp(`^Tu turno es .+ a las ${hora}$`));
      await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
      await expect(page.getByRole("button", { name: "Cambiar día u hora" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
    };
    await page.getByRole("button", { name: "Ver mi turno" }).click();
    await fueraDePlazo();
    await page.reload();
    await fueraDePlazo();
    await page.goto(t.manageUrl);
    await fueraDePlazo();
  } finally {
    await ajustar({ cancelLimitHours: 2 });
  }
});

test("GES-03: dentro del plazo con email: confirma, avisa del email y el link nuevo abre", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-cerca-mail");
  const page = cli.page;
  const [lejos] = await huecos(cli, 30);
  const t = await reservar(cli, lejos!, { nombre: `Gabi ${MARCA}` });
  await ajustar({ cancelLimitHours: 12 });
  try {
    await page.goto(t.manageUrl);
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await titulo(page, "Elegí el nuevo horario");
    await page.locator(".dia input:not([disabled])").first().click({ force: true });
    const libre = page.locator(".hora:not(.hora--actual) input").first();
    await expect(libre).toBeAttached();
    await libre.check({ force: true });
    const resp = page.waitForResponse((r) => r.url().endsWith("/reschedule"));
    await page.getByRole("button", { name: /^Pasar al / }).dblclick();
    const r = await resp;
    expect(r.status()).toBe(200);
    const json = await r.json();
    expect(Date.parse(json.appointment.startsAt) - Date.now()).toBeLessThan(12 * HORA);
    expect(json.reason).toBe("deadline_passed");
    expect(json.emailSent).toBe(true);
    await titulo(page, /^Nuevo horario: /);
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.getByText("Te mandamos un email con el link nuevo.")).toBeVisible();
    await expect(page.locator(".link-guardar")).toHaveCount(0);
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toHaveCount(0);
    if (process.env.CAPTURAS) await page.screenshot({ path: path.join(process.cwd(), "docs", "evidencia", `etapa-7-qa-retest-dentro-del-plazo-con-email-${info.project.name}.png`), fullPage: true, animations: "disabled" });
    await revisar(page, "reprogramado dentro del plazo, con email", info);

    const cambio = (await messagesTo(t.email!)).filter((m) => m.subject.includes("cambió de horario"));
    expect(cambio, "un solo email con el link nuevo, aun con doble clic").toHaveLength(1);
    await page.goto(linkIn(cambio[0]!));
    await titulo(page, new RegExp(`^Tu turno es .+ a las ${horaDe(json.appointment.startsAt)}$`));
    await expect(page.getByText("Ya no se puede cambiar desde acá")).toBeVisible();
  } finally {
    await ajustar({ cancelLimitHours: 2 });
  }
});

/** Tab hasta que el foco quede en el elemento pedido; comprueba que el foco se ve. */
async function tabHasta(page: Page, destino: Locator, nombre: string) {
  for (let i = 0; i < 80; i += 1) {
    if (await destino.evaluate((el) => el === document.activeElement).catch(() => false)) {
      const visible = await destino.evaluate((el) => {
        const marcado = [el, el.nextElementSibling, el.closest("label")].filter(Boolean) as Element[];
        return marcado.some((n) => {
          const s = getComputedStyle(n);
          return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
        });
      });
      expect.soft(visible, `${nombre}: foco visible`).toBe(true);
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error(`No se llega con Tab a ${nombre}`);
}

test("accesibilidad: gestión completa solo con teclado", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-teclado");
  const page = cli.page;
  const [h] = await huecos(cli, 264);
  const t = await reservar(cli, h!, { nombre: `Fabi ${MARCA}` });
  await page.goto(t.manageUrl);
  await titulo(page, "Hola, Fabi");
  await tabHasta(page, page.getByRole("button", { name: "Cambiar día u hora" }), "Cambiar día u hora");
  await page.keyboard.press("Enter");
  await titulo(page, "Elegí el nuevo horario");
  await expect(page.locator("main h1")).toBeFocused();
  await tabHasta(page, page.locator(".dia input:checked"), "día");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".hora input").first()).toBeAttached();
  await tabHasta(page, page.locator(".hora input:not([disabled])").first(), "hora");
  await page.keyboard.press("Space");
  await tabHasta(page, page.getByRole("button", { name: /^Pasar al / }), "confirmar cambio");
  await page.keyboard.press("Enter");
  await titulo(page, /^Nuevo horario: /);
  await expect(page.locator("main h1")).toBeFocused();
  await tabHasta(page, page.getByRole("button", { name: "Ver mi turno" }), "Ver mi turno");
  await page.keyboard.press("Enter");
  await titulo(page, "Hola, Fabi");
  await tabHasta(page, page.getByRole("button", { name: "Cancelar turno" }), "Cancelar turno");
  await page.keyboard.press("Enter");
  await titulo(page, /^¿Cancelás el turno/);
  await tabHasta(page, page.getByLabel(/^Motivo/), "motivo");
  await page.keyboard.type("Sin mouse");
  await tabHasta(page, page.getByRole("button", { name: "Sí, cancelar el turno" }), "confirmar cancelación");
  await page.keyboard.press("Enter");
  await titulo(page, "Listo, cancelamos tu turno");
  await tabHasta(page, page.getByRole("link", { name: "Reservar otro turno" }), "Reservar otro turno");
});

test("DIR-01: dueño suspendido, alta bloqueada en pantalla y en el servidor", async ({}, info) => {
  const page = dueno.page;
  await suscripcion("suspendida");
  try {
    await page.goto("/panel/alta");
    await expect(page.getByText(SUSPENDIDO)).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear mi negocio" })).toHaveCount(0);
    await revisar(page, "alta bloqueada", info);
    await page.goto("/panel/mas");
    await expect(page.getByText(SUSPENDIDO)).toBeVisible();
    await expect(page.getByRole("link", { name: "Crear otro negocio" })).toHaveCount(0);
    const r = await dueno.post("/api/v1/panel/business", { name: "Otro", slug: `q7-${RUN}-no`, category: "otro", phone: "11 4555-0001" });
    expect([r.status, r.json.error.code]).toEqual([403, "OWNER_SUSPENDED"]);
    expect((await sql`select id from business where slug = ${`q7-${RUN}-no`}`).length).toBe(0);
    expect((await pro.get("/api/v1/panel/me")).json.canCreateBusiness, "un profesional de ese negocio no queda bloqueado").toBe(true);
  } finally {
    await suscripcion("activa");
  }
});

test("DIR-02: el profesional borra solo sus bloqueos; el dueño, todos; los viejos sin autor, solo el dueño", async ({}, info) => {
  const fecha = (n: number) => diaAR(Date.now() + n * DIA);
  const crear = async (a: Actor, n: number, motivo: string, professionalId: string | null = neg.pro2) => {
    const r = await a.post("/api/v1/panel/time-off", { professionalId, allDay: true, date: fecha(n), kind: professionalId ? "bloqueo" : "feriado", reason: motivo });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json.id as string;
  };
  const delDueno = await crear(dueno, 40, `Dueno ${MARCA}`);
  const propio = await crear(pro, 41, `Propio ${MARCA}`);
  const viejo = await crear(pro, 42, `Viejo ${MARCA}`);
  const general = await crear(dueno, 43, `General ${MARCA}`, null);
  const paraDueno = await crear(pro, 44, `ParaDueno ${MARCA}`);
  expect(await sql`update time_off set created_by = null where id = ${viejo} returning id`).toHaveLength(1);

  const lista = (await pro.get(`/api/v1/panel/time-off?from=${fecha(39)}&to=${fecha(50)}`)).json as { id: string; canDelete: boolean }[];
  const puede = Object.fromEntries(lista.map((x) => [x.id, x.canDelete]));
  expect(puede).toMatchObject({ [delDueno]: false, [propio]: true, [viejo]: false, [general]: false, [paraDueno]: true });
  for (const id of [delDueno, viejo, general]) {
    const r = await pro.del(`/api/v1/panel/time-off/${id}`);
    expect(r.status, "el profesional no puede").toBe(403);
  }
  await pro.page.goto("/panel/bloqueos");
  await expect(pro.page.getByText("Lo cargó el negocio").first()).toBeVisible();
  await revisar(pro.page, "bloqueos del profesional", info);
  expect((await pro.del(`/api/v1/panel/time-off/${propio}`)).status).toBeLessThan(300);
  for (const id of [delDueno, viejo, general, paraDueno]) expect((await dueno.del(`/api/v1/panel/time-off/${id}`)).status, "el dueño puede todos").toBeLessThan(300);
});

test("DIR-03: teléfonos extranjeros rechazados en reserva, alta y configuración; no se guarda nada", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-tel");
  const [h] = await huecos(cli, 288);
  const extranjeros = ["+1 212 555 0000", "+34 600 000 000", "0034 600000000", "+598 99 123 456", "  +55 11 99999-9999", "00 1 212 555 0000"];
  const respuestas: string[] = [];
  for (const phone of extranjeros) {
    const r = await cli.api("POST", `/api/v1/public/${neg.slug}/appointments`, {
      headers: { "x-real-ip": ipAzar() },
      body: { serviceId: neg.servicio, professionalId: neg.pro1, startsAt: h, client: { name: `Ext ${MARCA}`, phone, email: null }, comment: null, acceptPrivacy: true, website: "" },
    });
    respuestas.push(`reserva ${JSON.stringify(phone)} -> ${r.status} ${JSON.stringify(r.json.error?.fields ?? {})}`);
    expect.soft(r.status, phone).toBe(422);
    expect.soft(JSON.stringify(r.json), phone).toContain(EXTRANJERO);
    for (const campo of ["phone", "whatsapp", "alta"]) {
      const p =
        campo === "alta"
          ? await dueno.post("/api/v1/panel/business", { name: "X", slug: `q7-${RUN}-tel`, category: "otro", phone })
          : await dueno.patch("/api/v1/panel/business", { [campo]: phone });
      respuestas.push(`${campo} ${JSON.stringify(phone)} -> ${p.status}`);
      expect.soft(p.status, `${campo} ${phone}`).toBe(422);
    }
  }
  // No empieza con "+" (fuera de la letra de CA-TEL-12): se rechaza igual, con el mensaje genérico de formato.
  const conParentesis = await dueno.patch("/api/v1/panel/business", { phone: "(+34) 600 000 000" });
  expect(conParentesis.status).toBe(400);
  respuestas.push(`phone "(+34) 600 000 000" -> ${conParentesis.status} ${JSON.stringify(conParentesis.json.error.fields)}`);
  await info.attach("dir-03", { body: respuestas.join("\n") });
  expect((await sql`select id from appointment where business_id = ${neg.id} and client_name = ${`Ext ${MARCA}`}`).length).toBe(0);
  const [n] = await sql<{ phone: string; whatsapp: string }[]>`select phone, whatsapp from business where id = ${neg.id}`;
  expect(n).toEqual({ phone: "+541145551234", whatsapp: "+5491155550000" });
  for (const phone of ["+54 9 11 6000-0001", "0054 9 11 6000-0002"]) {
    const [libre] = await huecos(cli, 312 + (phone.startsWith("0") ? 3 : 0));
    const r = await cli.api("POST", `/api/v1/public/${neg.slug}/appointments`, {
      headers: { "x-real-ip": ipAzar() },
      body: { serviceId: neg.servicio, professionalId: neg.pro1, startsAt: libre, client: { name: `Ar ${MARCA}`, phone, email: null }, comment: null, acceptPrivacy: true, website: "" },
    });
    expect(r.status, `argentino ${phone}: ${JSON.stringify(r.json)}`).toBe(201);
  }
});

test("DIR-04: el ícono del rubro en la página pública y en la gestión", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-rubro");
  const [h] = await huecos(cli, 336);
  const t = await reservar(cli, h!);
  const rubros = { barberia: "scissors", unas: "paintbrush-vertical", pestanas_cejas: "eye", estetica: "flower-2", peluqueria: "mirror-round", otro: "store" };
  for (const [category, icono] of Object.entries(rubros)) {
    await ajustar({ category });
    await cli.page.goto(t.manageUrl);
    await expect.soft(cli.page.locator(`.talon svg.lucide-${icono}`), `gestión ${category}`).toHaveCount(1);
    await cli.page.goto(`/${neg.slug}`);
    await expect.soft(cli.page.locator(`.meta-negocio svg.lucide-${icono}`), `pública ${category}`).toHaveCount(1);
  }
  await ajustar({ category: "peluqueria" });
});

test("emails: logo, color de marca con contraste, nombres con emoji, comillas y marcado (CL-19, HU-COL-01)", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-logo");
  const logo = await dueno.api("PUT", "/api/v1/panel/business/images/logo", { form: { field: "file", bytes: await realPng(), type: "image/png" } });
  expect(logo.status, JSON.stringify(logo.json)).toBe(200);
  const color = await dueno.put("/api/v1/panel/business/brand", { brandColor: "#f5e642" });
  expect(color.status).toBe(200);
  const [marca] = await sql<{ brand_color: string; brand_foreground: string; brand_strong: string }[]>`select brand_color, brand_foreground, brand_strong from business where id = ${neg.id}`;
  const [h] = await huecos(cli, 360);
  const t = await reservar(cli, h!, { nombre: `O'Brien 💈 <i>${MARCA}</i>` });
  const m = await waitForMessage(t.email!, "Tu turno en");
  const src = /<img src="([^"]+)"/.exec(m.html)?.[1];
  expect(src, "el email lleva el logo").toBeTruthy();
  expect(src!.startsWith(`${base}/media/`)).toBe(true);
  const imagen = await cli.context.request.get(src!);
  expect([imagen.status(), imagen.headers()["content-type"]]).toEqual([200, "image/webp"]);
  expect(m.html).toContain(`background:${marca!.brand_color}`);
  expect(m.html).toContain(`color:${marca!.brand_foreground}`);
  expect(m.html).toContain(`solid ${marca!.brand_strong}`);
  const aviso = (await messagesTo(neg.contacto)).filter((x) => x.text.includes("O'Brien"));
  expect(aviso).toHaveLength(1);
  expect(aviso[0]!.text).toContain("💈");
  expect(aviso[0]!.html).toContain("O&#39;Brien 💈 &lt;i&gt;");
  await cli.page.goto(t.manageUrl);
  await titulo(cli.page, "Hola, O'Brien");
  await revisar(cli.page, "gestión con logo y amarillo", info);
  expect((await dueno.api("DELETE", "/api/v1/panel/business/images/logo")).status).toBe(204);
});

test("exploratorio: dos pestañas, mismo horario, motivo largo, navegador en Tokio, 360 px y atrás", async ({ browser }, info) => {
  const cli = await persona(browser, info, "q7-expl");
  const [h, , h2] = await huecos(cli, 384);
  const t = await reservar(cli, h!, { nombre: `Gael ${MARCA}` });

  const mismo = await gestion(cli, t.token, "reschedule", { startsAt: h, professionalId: neg.pro1 });
  expect(mismo.status).toBe(200);
  expect((await filas(t.id)).filter((f) => f.kind.includes("reprogramacion")), "mismo horario: sin emails").toEqual([]);
  expect((await gestion(cli, t.token, "cancel", { reason: "x".repeat(201) })).status).toBe(400);
  expect((await gestion(cli, t.token)).json.appointment.status).toBe("confirmado");

  const otra = await browser.newContext({ baseURL: base, viewport: { width: 360, height: 720 }, timezoneId: "Asia/Tokyo", locale: "en-US" });
  try {
    const p = await otra.newPage();
    await p.goto(`/${neg.slug}`);
    await p.goto(t.manageUrl);
    await expect(p.locator(".talon__hora"), "hora argentina aunque el navegador esté en Tokio").toHaveText(horaDe(h!));
    await sinDesborde(p, "360 px");
    await p.goBack();
    await expect(p).toHaveURL(`${base}/${neg.slug}`);
    await p.goForward();
    await titulo(p, "Hola, Gael");

    const page = cli.page;
    await page.goto(t.manageUrl);
    await titulo(page, "Hola, Gael");
    await p.getByRole("button", { name: "Cancelar turno" }).click();
    await p.getByRole("button", { name: "Sí, cancelar el turno" }).click();
    await titulo(p, "Listo, cancelamos tu turno");
    await page.getByRole("button", { name: "Cambiar día u hora" }).click();
    await titulo(page, "Este turno está cancelado");
    expect((await gestion(cli, t.token, "reschedule", { startsAt: h2, professionalId: neg.pro1 })).status).toBe(409);
  } finally {
    await otra.close();
  }
});
