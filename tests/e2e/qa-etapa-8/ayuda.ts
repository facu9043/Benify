/**
 * Utilidades de las pruebas de QA de la etapa 8. Cada archivo arma su propio negocio por la API real y
 * borra solo lo que creó, por id. La base se toca por SQL únicamente para lo que la API no permite
 * producir (turnos en el pasado, antigüedad de filas, suspensión) y siempre por id.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import type { Actor } from "../support/actor";
import type { Sql, Tracker } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { registerOwner } from "../support/owners";
import { nuevaPersona } from "../frontend/ayuda";

export const RUN = Date.now().toString(36);
export const ZONA = "America/Argentina/Buenos_Aires";
export const OUTBOX = path.join(process.cwd(), ".data", "outbox");
export const CRON = "qa-cron-secret-solo-para-pruebas-locales";
/** Capturas de evidencia: solo si se pide (QA_CAPTURAS=<carpeta>). */
export const CAPTURAS = process.env.QA_CAPTURAS;

const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA });
const horaFmt = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const diaAR = (offset = 0) => diaFmt.format(new Date(Date.now() + offset * 86_400_000));
export const horaAR = (instante: string | number | Date) => horaFmt.format(new Date(instante));
export const iso = (dia: string, hora: string) => `${dia}T${hora}:00-03:00`;
export const aHora = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const minutosAhora = () => {
  const [h, m] = horaAR(Date.now()).split(":").map(Number);
  return h! * 60 + m!;
};

let serie = Number(String(Date.now()).slice(-6)) + 100_000;
export function telefono() {
  serie += 1;
  const n = String(serie % 10_000_000).padStart(7, "0");
  return `11 4${n.slice(0, 3)}-${n.slice(3)}`;
}

const abiertos: BrowserContext[] = [];

export async function persona(browser: Browser, info: TestInfo, etiqueta: string) {
  const a = await nuevaPersona(browser, info.project.use.baseURL!, `q8-${etiqueta}-${serie++}`, info);
  abiertos.push(a.context);
  await a.page.goto("/");
  return a;
}

/** Cierra los navegadores de la prueba: así la captura de un fallo es la de la pantalla que falló. */
export async function cerrarPersonas() {
  for (const c of abiertos.splice(0)) await c.close().catch(() => undefined);
}

export interface Negocio {
  id: string;
  slug: string;
  nombre: string;
  contacto: string;
  dueno: Actor;
  pros: { id: string; nombre: string }[];
  servicios: Record<string, string>;
}

export interface NegocioOpts {
  pros?: string[];
  servicios?: { clave: string; nombre: string; min: number }[];
  horario?: [string, string];
  ajustes?: Record<string, unknown>;
}

export async function armarNegocio(browser: Browser, info: TestInfo, sql: Sql, tracker: Tracker, etiqueta: string, opts: NegocioOpts = {}): Promise<Negocio> {
  const dueno = await persona(browser, info, `${etiqueta}-d`);
  await registerOwner(sql, dueno, tracker, `Dueña Q8 ${RUN}`);
  const slug = `q8-${etiqueta}-${RUN}-${randomUUID().slice(0, 4)}`.toLowerCase();
  const nombre = `Salón Q8 ${etiqueta} ${RUN}`;
  const contacto = `q8-contacto-${slug}@example.com`;
  const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug, category: "peluqueria", phone: "11 4555-1234" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  const aj = await dueno.patch("/api/v1/panel/business", { minAdvanceMin: 120, maxAdvanceDays: 60, slotIntervalMin: 30, bufferMin: 0, contactEmail: contacto, reminderEnabled: true, reminderHoursBefore: 24, ...opts.ajustes });
  expect(aj.status, JSON.stringify(aj.json)).toBe(200);
  const propio = (await dueno.get("/api/v1/panel/professionals")).json[0] as { id: string; displayName: string };
  const pros = [{ id: propio.id, nombre: propio.displayName }];
  for (const p of opts.pros ?? ["Bruno Paz", "Celia Ríos"]) {
    const r = await dueno.post("/api/v1/panel/professionals", { displayName: p });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    pros.push({ id: r.json.id, nombre: p });
  }
  const [start, end] = opts.horario ?? ["09:00", "19:00"];
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start, end }));
  for (const p of pros) expect((await dueno.put(`/api/v1/panel/professionals/${p.id}/schedule`, { weekly })).status).toBe(200);
  const servicios: Record<string, string> = {};
  for (const s of opts.servicios ?? [{ clave: "corte", nombre: "Corte Q8", min: 30 }, { clave: "color", nombre: "Color Q8", min: 60 }]) {
    const r = await dueno.post("/api/v1/panel/services", { name: s.nombre, durationMin: s.min, priceCents: 900_000, professionalIds: pros.map((p) => p.id) });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    servicios[s.clave] = r.json.id;
  }
  return { id: b.json.id, slug, nombre, contacto, dueno, pros, servicios };
}

export async function profesionalConLogin(browser: Browser, info: TestInfo, sql: Sql, tracker: Tracker, n: Negocio, indice: number) {
  const pro = await persona(browser, info, "pro");
  await registerOwner(sql, pro, tracker, n.pros[indice]!.nombre);
  expect((await n.dueno.post(`/api/v1/panel/professionals/${n.pros[indice]!.id}/invite`, { email: pro.email })).status).toBe(201);
  const mail = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(mail.file);
  expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
  expect((await pro.put("/api/v1/panel/active-business", { businessId: n.id })).status).toBe(200);
  return pro;
}

export interface Turno {
  id: string;
  version: string;
  startsAt: string;
  clientId: string;
  status: string;
}

export interface Carga {
  dia: string;
  hora: string;
  pro?: number;
  servicio?: string;
  nombre?: string;
  telefono?: string;
  email?: string | null;
  comentario?: string | null;
  actor?: Actor;
  extra?: Record<string, unknown>;
}

export function pedirAlta(n: Negocio, c: Carga) {
  return (c.actor ?? n.dueno).post("/api/v1/panel/appointments", {
    client: { name: c.nombre ?? `Cliente ${RUN}`, phone: c.telefono ?? telefono(), email: c.email ?? null },
    serviceId: n.servicios[c.servicio ?? "corte"],
    professionalId: n.pros[c.pro ?? 0]!.id,
    startsAt: iso(c.dia, c.hora),
    comment: c.comentario ?? null,
    allowOutsideHours: true,
    ...c.extra,
  });
}

export async function cargar(n: Negocio, c: Carga): Promise<Turno> {
  const r = await pedirAlta(n, c);
  expect(r.status, `${c.dia} ${c.hora}: ${JSON.stringify(r.json)}`).toBe(201);
  const a = r.json.appointment;
  return { id: a.id, version: a.version, startsAt: a.startsAt, clientId: a.client.id, status: a.status };
}

export const detalle = async (actor: Actor, id: string) => {
  const r = await actor.get(`/api/v1/panel/appointments/${id}`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json;
};

export async function suscripcion(sql: Sql, negocioId: string, estado: "suspendida" | "activa") {
  const filas = await sql`update subscription set status = ${estado}::subscription_status where business_id = ${negocioId} returning id`;
  expect(filas).toHaveLength(1);
}

export async function capturar(page: Page, nombre: string) {
  if (!CAPTURAS) return;
  await mkdir(CAPTURAS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}-${page.viewportSize()?.width}.png`), fullPage: (await page.locator("dialog[open]").count()) === 0, animations: "disabled" });
}

/** Borra los emails de la bandeja local que contengan la marca de esta corrida. */
export async function limpiarOutbox() {
  for (const n of await readdir(OUTBOX).catch(() => [] as string[])) {
    const f = path.join(OUTBOX, n);
    const t = await readFile(f, "utf8").catch(() => "");
    if (t.includes(RUN)) await rm(f, { force: true });
  }
}
