import { randomBytes, randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as maintenanceRoute from "@/app/api/cron/maintenance/route";
import * as manageRoute from "@/app/api/v1/manage/[token]/route";
import * as manageCancelRoute from "@/app/api/v1/manage/[token]/cancel/route";
import * as manageRescheduleRoute from "@/app/api/v1/manage/[token]/reschedule/route";
import * as agendaRoute from "@/app/api/v1/panel/agenda/route";
import * as detailRoute from "@/app/api/v1/panel/appointments/[id]/route";
import * as attendanceRoute from "@/app/api/v1/panel/appointments/[id]/attendance/route";
import * as cancelRoute from "@/app/api/v1/panel/appointments/[id]/cancel/route";
import * as moveRoute from "@/app/api/v1/panel/appointments/[id]/move/route";
import * as createRoute from "@/app/api/v1/panel/appointments/route";
import * as lookupRoute from "@/app/api/v1/panel/client-lookup/route";
import * as clientsRoute from "@/app/api/v1/panel/clients/route";
import * as fileRoute from "@/app/api/v1/panel/clients/[id]/route";
import * as anonymizeRoute from "@/app/api/v1/panel/clients/[id]/anonymize/route";
import * as cancelFutureRoute from "@/app/api/v1/panel/clients/[id]/cancel-future/route";
import * as resendRoute from "@/app/api/v1/panel/notifications/[id]/resend/route";
import * as publicAvailabilityRoute from "@/app/api/v1/public/[slug]/availability/route";
import * as publicBookingRoute from "@/app/api/v1/public/[slug]/appointments/route";
import { OCCUPYING_STATUSES } from "@/domain/appointment-status";
import { addDays, dayInZone, toZonedIso, weekdayOf } from "@/domain/time";
import { emailSender, MemoryEmailSender, setEmailSender, type EmailSender } from "@/server/email";
import { purgeRetention } from "@/server/maintenance";
import { openSql, type Sql } from "../db/helpers";
import { createOwner, createStaff } from "./fixtures";
import { call, ensurePlan, outbox, resetLimits } from "./helpers";

const TZ = "America/Argentina/Buenos_Aires";
const TODAY = dayInZone(new Date(), TZ);
const DAY = addDays(TODAY, 3);
const at = (time: string, day = DAY) => `${day}T${time}:00.000-03:00`;
const date = (time: string, day = DAY) => new Date(at(time, day));
const HOUR = 60 * 60_000;

let sql: Sql;
let original: EmailSender;

beforeAll(async () => {
  sql = openSql(6);
  process.env.TRUSTED_IP_HEADER = "x-real-ip";
  await ensurePlan(sql);
  original = emailSender();
});
afterAll(async () => {
  delete process.env.TRUSTED_IP_HEADER;
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  setEmailSender(new MemoryEmailSender());
  vi.mocked(revalidateTag).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  setEmailSender(original);
});

let counter = 0;
const newIp = () => `10.8.${(++counter >> 8) & 255}.${counter & 255}`;
const newPhone = () => `11 4300-${String(++counter).padStart(4, "0")}`;
const e164 = (phone: string) => `+549${phone.replace(/\D/g, "")}`;
const newEmail = () => `cli-${randomUUID()}@example.com`;

async function addPro(businessId: string, name: string, serviceId?: string) {
  const [pro] = await sql<{ id: string }[]>`
    insert into professional (business_id, display_name, sort_order) values (${businessId}, ${name}, ${++counter}) returning id`;
  for (let weekday = 0; weekday < 7; weekday += 1) {
    await sql`insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
      values (${businessId}, ${pro!.id}, ${weekday}, '09:00', '18:00')`;
  }
  if (serviceId) {
    await sql`insert into service_professional (business_id, service_id, professional_id)
      values (${businessId}, ${serviceId}, ${pro!.id})`;
  }
  return pro!.id;
}

/** Negocio publicado con dueño, dos profesionales (09 a 18 todos los días) y un servicio de 60 min. */
async function world() {
  const owner = await createOwner(sql);
  const { businessId } = owner;
  await sql`update business set published_at = now(), buffer_min = 0, min_advance_min = 0, slot_interval_min = 30,
    contact_email = ${`neg-${owner.slug}@example.com`} where id = ${businessId}`;
  const [svc] = await sql<{ id: string }[]>`
    insert into service (business_id, name, duration_min, price_cents)
    values (${businessId}, 'Corte', 60, 900000) returning id`;
  const serviceId = svc!.id;
  const ana = await addPro(businessId, "Ana", serviceId);
  const beto = await addPro(businessId, "Beto", serviceId);
  setEmailSender(new MemoryEmailSender());
  return { ...owner, serviceId, ana, beto };
}
type World = Awaited<ReturnType<typeof world>>;

async function addStaff(w: World, professionalId = w.ana) {
  const staff = await createStaff(sql, w, professionalId);
  setEmailSender(new MemoryEmailSender());
  return staff;
}

interface Who {
  cookie: string;
}

const get = (handler: Parameters<typeof call>[0], who: Who, path = "/api/v1/test", id?: string) =>
  call(handler, { cookie: who.cookie, path, params: id ? { id } : {} });
const post = (handler: Parameters<typeof call>[0], who: Who, body: unknown, id?: string, method = "POST") =>
  call(handler, { method, cookie: who.cookie, body, params: id ? { id } : {} });

const agenda = (who: Who, from = DAY, days = 1, extra = "") =>
  get(agendaRoute.GET, who, `/api/v1/panel/agenda?from=${from}&days=${days}${extra}`);
const detail = (who: Who, id: string) => get(detailRoute.GET, who, "/api/v1/test", id);

interface NewTurn {
  time?: string;
  day?: string;
  pro?: string;
  name?: string;
  phone?: string;
  email?: string | null;
  body?: Record<string, unknown>;
}

const create = (w: World, who: Who, turn: NewTurn = {}) =>
  post(createRoute.POST, who, {
    client: { name: turn.name ?? "Martín Pérez", phone: turn.phone ?? newPhone(), email: turn.email ?? null },
    serviceId: w.serviceId,
    professionalId: turn.pro ?? w.ana,
    startsAt: at(turn.time ?? "10:00", turn.day),
    ...turn.body,
  });

async function added(w: World, turn: NewTurn = {}) {
  const res = await create(w, w, turn);
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json.appointment as { id: string; version: string; client: { id: string } };
}

/** Turno puesto a mano en la base: para pasados, en curso y estados que la API no permite crear. */
async function seeded(w: World, startsAt: Date, options: { minutes?: number; status?: string; pro?: string; clientId?: string; email?: string | null } = {}) {
  const phone = newPhone();
  const clientId =
    options.clientId ??
    (
      await sql<{ id: string }[]>`insert into client (business_id, name, phone_e164) values (${w.businessId}, 'Cliente Sembrado', ${e164(phone)}) returning id`
    )[0]!.id;
  const endsAt = new Date(startsAt.getTime() + (options.minutes ?? 60) * 60_000);
  const [row] = await sql<{ id: string }[]>`
    insert into appointment (business_id, client_id, client_name, client_email, professional_id, service_id,
      starts_at, ends_at, occupied_until, duration_min, price_cents, status, source)
    values (${w.businessId}, ${clientId}, 'Cliente Sembrado', ${options.email ?? null}, ${options.pro ?? w.ana},
      ${w.serviceId}, ${startsAt}, ${endsAt}, ${endsAt}, ${options.minutes ?? 60}, 900000,
      ${options.status ?? "confirmado"}::appointment_status, 'online') returning id`;
  return { id: row!.id, clientId, version: (await detail(w, row!.id)).json.version as string };
}

const cancel = (who: Who, turn: { id: string; version: string }, reason: string | null = null) =>
  post(cancelRoute.POST, who, { version: turn.version, reason }, turn.id);
const move = (w: World, who: Who, turn: { id: string; version: string }, time: string, pro = w.ana, extra = {}, day = DAY) =>
  post(moveRoute.POST, who, { version: turn.version, startsAt: at(time, day), professionalId: pro, ...extra }, turn.id);
const attendance = (who: Who, turn: { id: string; version: string }, value: string | null) =>
  post(attendanceRoute.POST, who, { version: turn.version, value }, turn.id);
const resend = (who: Who, notificationId: string, version: string) =>
  post(resendRoute.POST, who, { version }, notificationId);

const bookOnline = (w: World, time: string, options: { pro?: string; phone?: string; email?: string | null; day?: string; name?: string } = {}) =>
  call(publicBookingRoute.POST, {
    method: "POST",
    origin: null,
    headers: { "x-real-ip": newIp() },
    params: { slug: w.slug },
    body: {
      serviceId: w.serviceId,
      professionalId: options.pro ?? w.ana,
      startsAt: at(time, options.day),
      client: { name: options.name ?? "Lucía Gómez", phone: options.phone ?? newPhone(), email: options.email ?? null },
      acceptPrivacy: true,
      website: "",
    },
  });
const tokenOf = (res: { json: { manageUrl: string } }) => res.json.manageUrl.replace("/gestion/", "");
const link = (handler: Parameters<typeof call>[0], token: string, body?: unknown) =>
  call(handler, {
    method: body === undefined ? "GET" : "POST",
    origin: body === undefined ? null : undefined,
    body,
    params: { token },
    headers: { "x-real-ip": newIp() },
  });

const emailsOf = (appointmentId: string) =>
  sql`select id, kind, status, to_email, cancel_reason from notification where appointment_id = ${appointmentId}
      order by created_at, kind`;
const row = async (id: string) => (await sql`select * from appointment where id = ${id}`)[0]!;
const notificationOf = async (appointmentId: string, kind: string) =>
  (await sql<{ id: string; status: string }[]>`
    select id, status from notification where appointment_id = ${appointmentId} and kind = ${kind}::notification_kind`)[0]!;
const fail = (id: string) => sql`update notification set status = 'fallido', sent_at = null, next_attempt_at = null where id = ${id}`;
const suspend = (w: World) => sql`update subscription set status = 'suspendida' where business_id = ${w.businessId}`;

async function footprint(w: World) {
  const rows: Record<string, unknown> = {};
  for (const table of ["client", "appointment", "appointment_change", "manage_token", "notification"]) {
    rows[table] = await sql`select * from ${sql(table)} t where business_id = ${w.businessId} order by t::text`;
  }
  return rows;
}

describe("permisos (spec §3)", () => {
  async function setup() {
    const w = await world();
    const staff = await addStaff(w);
    const other = await world();
    const mine = await added(w, { time: "10:00", pro: w.ana, email: newEmail() });
    const theirs = await added(w, { time: "10:00", pro: w.beto, email: newEmail() });
    const mineMail = await notificationOf(mine.id, "confirmacion");
    const theirsMail = await notificationOf(theirs.id, "confirmacion");
    await fail(mineMail.id);
    await fail(theirsMail.id);
    setEmailSender(new MemoryEmailSender());
    return { w, staff, other, mine, theirs, mineMail, theirsMail };
  }

  it("sin sesión, todo es 401", async () => {
    const nobody = { cookie: "" };
    for (const res of [
      await agenda(nobody),
      await detail(nobody, randomUUID()),
      await get(clientsRoute.GET, nobody),
      await create(await world(), nobody),
    ]) {
      expect(res.status).toBe(401);
    }
  });

  it("agenda y detalle: el profesional solo recibe lo suyo, sin datos ajenos en la respuesta", async () => {
    const { w, staff, other, mine, theirs } = await setup();
    const all = (await agenda(w)).json;
    expect(all.appointments.map((a: { id: string }) => a.id).sort()).toEqual([mine.id, theirs.id].sort());
    expect(all.professionals.map((p: { displayName: string }) => p.displayName)).toContain("Beto");

    const own = await agenda(staff);
    expect(own.status).toBe(200);
    expect(own.headers.get("cache-control")).toBe("no-store");
    expect(own.json.appointments.map((a: { id: string }) => a.id)).toEqual([mine.id]);
    expect(own.json.professionals.map((p: { id: string }) => p.id)).toEqual([w.ana]);
    expect(own.json.appointments[0].can).toEqual({ cancel: true, move: false, attendance: false });
    for (const hidden of [theirs.id, w.beto, "Beto"]) expect(JSON.stringify(own.json)).not.toContain(hidden);
    expect((await agenda(staff, DAY, 1, `&professionalId=${w.ana}`)).status).toBe(200);
    expect((await agenda(staff, DAY, 1, `&professionalId=${w.beto}`)).status).toBe(403);

    expect((await agenda(other)).json.appointments).toEqual([]);
    expect((await agenda(other, DAY, 1, `&professionalId=${w.beto}`)).status).toBe(404);

    expect((await detail(w, theirs.id)).status).toBe(200);
    expect((await detail(staff, mine.id)).status).toBe(200);
    expect((await detail(staff, theirs.id)).status).toBe(403);
    expect((await detail(other, mine.id)).status).toBe(404);
    expect((await detail(w, "no-es-un-id")).status).toBe(404);
    expect(JSON.stringify((await detail(w, mine.id)).json)).not.toContain("/gestion/");
  });

  it("acciones: el profesional sobre uno ajeno 403, otro negocio 404, y nada cambia", async () => {
    const { w, staff, other, theirs, mine, theirsMail, mineMail } = await setup();
    const before = await footprint(w);
    const attempts = (who: Who, turn: typeof theirs, mail: { id: string }) => [
      cancel(who, turn),
      attendance(who, turn, "asistio"),
      resend(who, mail.id, turn.version),
    ];
    for (const res of await Promise.all(attempts(staff, theirs, theirsMail))) expect(res.status).toBe(403);
    for (const res of await Promise.all(attempts(other, theirs, theirsMail))) expect(res.status).toBe(404);
    expect((await move(w, staff, mine, "12:00")).status).toBe(403);
    expect((await move(w, other, mine, "12:00")).status).toBe(404);
    expect((await create(w, staff, { time: "14:00", pro: w.beto })).status).toBe(403);
    expect((await create(w, other, { time: "14:00" })).status).toBe(404);
    expect(await footprint(w)).toEqual(before);
    expect(outbox()).toHaveLength(0);

    // Lo suyo sí.
    expect((await resend(staff, mineMail.id, mine.version)).status).toBe(200);
    expect((await create(w, staff, { time: "14:00" })).status).toBe(201);
    expect((await cancel(staff, mine)).status).toBe(200);
  });

  it("clientes: solo el dueño; otro negocio 404", async () => {
    const { w, staff, other, mine } = await setup();
    const id = mine.client.id;
    const writes = (who: Who) => [
      post(fileRoute.PATCH, who, { internalNote: "x" }, id, "PATCH"),
      post(cancelFutureRoute.POST, who, { appointments: [{ id: mine.id, version: mine.version }] }, id),
      post(anonymizeRoute.POST, who, { confirm: true }, id),
    ];
    const before = await footprint(w);
    for (const res of await Promise.all([...writes(staff), get(clientsRoute.GET, staff), get(fileRoute.GET, staff, "/api/v1/test", id)])) {
      expect(res.status).toBe(403);
    }
    for (const res of await Promise.all([...writes(other), get(fileRoute.GET, other, "/api/v1/test", id)])) {
      expect(res.status).toBe(404);
    }
    expect((await get(clientsRoute.GET, other)).json.clients).toEqual([]);
    expect(await footprint(w)).toEqual(before);
    expect((await get(clientsRoute.GET, w)).status).toBe(200);
    expect((await get(fileRoute.GET, w, "/api/v1/test", id)).status).toBe(200);
  });

  it("suspendido: se lee todo y ninguna escritura cambia datos ni manda emails", async () => {
    const { w, staff, mine, mineMail } = await setup();
    const past = await seeded(w, new Date(Date.now() - 2 * HOUR));
    await suspend(w);
    const before = await footprint(w);
    for (const who of [w, staff]) {
      const read = await agenda(who);
      expect(read.status).toBe(200);
      expect(read.json.canCreate).toBe(false);
      expect(read.json.appointments[0].can).toEqual({ cancel: false, move: false, attendance: false });
      const one = await detail(who, mine.id);
      expect(one.status).toBe(200);
      expect(one.json.notifications[0]).toMatchObject({ status: "no_enviado", canResend: false });
      for (const res of [
        await create(w, who, { time: "15:00" }),
        await cancel(who, mine),
        await attendance(who, past, "asistio"),
        await resend(who, mineMail.id, mine.version),
      ]) {
        expect([res.status, res.json.error.code]).toEqual([403, "READ_ONLY"]);
      }
    }
    expect((await move(w, w, mine, "12:00")).json.error.code).toBe("READ_ONLY");
    const file = await get(fileRoute.GET, w, "/api/v1/test", mine.client.id);
    expect(file.json.can).toEqual({ edit: false, cancelFuture: false, anonymize: false });
    expect((await get(clientsRoute.GET, w)).status).toBe(200);
    for (const res of [
      await post(fileRoute.PATCH, w, { name: "Otro Nombre" }, mine.client.id, "PATCH"),
      await post(cancelFutureRoute.POST, w, { appointments: [{ id: mine.id, version: mine.version }] }, mine.client.id),
      await post(anonymizeRoute.POST, w, { confirm: true }, mine.client.id),
    ]) {
      expect(res.json.error.code).toBe("READ_ONLY");
    }
    expect(await footprint(w)).toEqual(before);
    expect(outbox()).toHaveLength(0);
  });

  it("02.2: el profesional no llega a datos de la ficha de un cliente ajeno", async () => {
    const w = await world();
    const staff = await addStaff(w);
    const phone = newPhone();
    const secret = newEmail();
    const theirs = await added(w, { pro: w.beto, phone, name: "Nombre De Ficha", email: secret });
    const lookup = async (q: string) =>
      (await get(lookupRoute.GET, staff, `/api/v1/panel/client-lookup?q=${encodeURIComponent(q)}`)).json.clients;
    expect(await lookup("Ficha")).toEqual([]);
    const byId = await post(createRoute.POST, staff, {
      client: { id: theirs.client.id },
      serviceId: w.serviceId,
      professionalId: w.ana,
      startsAt: at("15:00"),
    });
    expect(byId.status).toBe(404);

    const made = await create(w, staff, { time: "12:00", phone, name: "Como Lo Anoté" });
    expect(made.status).toBe(201);
    expect(made.json.appointment.client).toMatchObject({ id: theirs.client.id, name: "Como Lo Anoté", email: null, fileName: null });
    const found = await lookup("anote");
    expect(found).toEqual([{ id: theirs.client.id, name: "Como Lo Anoté", phone: e164(phone), email: null }]);
    expect(await lookup("Ficha")).toEqual([]);
    const own = (await detail(staff, made.json.appointment.id)).json;
    expect(own.clientHistory.map((t: { id: string }) => t.id)).toEqual([made.json.appointment.id]);
    for (const hidden of ["Nombre De Ficha", secret, theirs.id]) {
      expect(JSON.stringify([own, found, (await agenda(staff)).json])).not.toContain(hidden);
    }
    expect((await sql`select name, email from client where id = ${theirs.client.id}`)[0]).toEqual({ name: "Nombre De Ficha", email: secret });
    // El dueño ve que en la ficha figura otro nombre (06.3).
    expect((await detail(w, made.json.appointment.id)).json.client.fileName).toBe("Nombre De Ficha");
  });
});

describe("turno manual (HU-PAN-02)", () => {
  it("queda confirmado, con origen manual, confirmación y recordatorio; sin aviso al negocio", async () => {
    const w = await world();
    const email = newEmail();
    const res = await create(w, w, { email, body: { comment: "Trae foto" } });
    expect(res.status).toBe(201);
    expect(res.json.emailSent).toBe(true);
    expect(res.json.appointment).toMatchObject({ status: "confirmado", source: "manual", priceCents: 900000 });
    expect(res.json.appointment.client).toMatchObject({ comment: "Trae foto", email });
    expect((await emailsOf(res.json.appointment.id)).map((m) => [m.kind, m.status])).toEqual([
      ["confirmacion", "enviado"],
      ["recordatorio", "pendiente"],
    ]);
    expect(outbox().map((m) => m.to)).toEqual([email]);
    expect(revalidateTag).toHaveBeenCalledWith(`pagina-publica:${w.businessId}`, { expire: 0 });

    const without = await create(w, w, { time: "12:00" });
    expect(without.json.emailSent).toBeNull();
    expect(await emailsOf(without.json.appointment.id)).toEqual([]);
  });

  it("no admite superposición ni con confirmaciones; el descanso cuenta y sin descanso puede ser contiguo", async () => {
    const w = await world();
    await added(w, { time: "10:00", name: "Primero Uno" });
    const clash = await create(w, w, { time: "10:30", body: { allowOverTimeOff: true, allowOutsideHours: true } });
    expect([clash.status, clash.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(clash.json.conflict).toMatchObject({ clientName: "Primero Uno", startsAt: at("10:00"), endsAt: at("11:00") });
    expect(clash.json.error.message).toContain("Primero Uno, de 10:00 a 11:00");
    expect((await create(w, w, { time: "11:00" })).status).toBe(201);
    await sql`update business set buffer_min = 15 where id = ${w.businessId}`;
    expect((await create(w, w, { time: "12:00" })).status).toBe(201);
    expect((await create(w, w, { time: "13:00" })).status).toBe(409);
    expect((await create(w, w, { time: "13:15" })).status).toBe(201);
  });

  it("fuera de horario se confirma; sobre un bloqueo confirma el dueño, y el profesional solo sobre los suyos", async () => {
    const w = await world();
    const staff = await addStaff(w);
    const early = await create(w, staff, { time: "07:00" });
    expect([early.status, early.json.error.code, early.json.canConfirm]).toEqual([409, "OUTSIDE_WORKING_HOURS", true]);
    expect((await create(w, staff, { time: "07:00", body: { allowOutsideHours: true } })).status).toBe(201);

    const [mine] = await sql`insert into time_off (business_id, professional_id, starts_at, ends_at, kind, created_by)
      values (${w.businessId}, ${w.ana}, ${date("10:00")}, ${date("11:00")}, 'bloqueo', ${staff.id}) returning id`;
    await sql`insert into time_off (business_id, professional_id, starts_at, ends_at, kind, created_by)
      values (${w.businessId}, null, ${date("14:00")}, ${date("15:00")}, 'feriado', ${w.id})`;
    const own = await create(w, staff, { time: "10:00" });
    expect([own.json.error.code, own.json.canConfirm]).toEqual(["OVER_TIME_OFF", true]);
    expect((await create(w, staff, { time: "10:00", body: { allowOverTimeOff: true } })).status).toBe(201);
    const holiday = await create(w, staff, { time: "14:00", body: { allowOverTimeOff: true } });
    expect([holiday.json.error.code, holiday.json.canConfirm]).toEqual(["OVER_TIME_OFF", false]);
    expect((await create(w, w, { time: "14:00" })).json.canConfirm).toBe(true);
    expect((await create(w, w, { time: "14:00", body: { allowOverTimeOff: true } })).status).toBe(201);

    const day = (await agenda(w)).json;
    const flags = day.appointments.map((a: { startsAt: string; outsideHours: boolean; overTimeOff: boolean }) => [
      a.startsAt.slice(11, 16),
      a.outsideHours,
      a.overTimeOff,
    ]);
    expect(flags).toEqual([["07:00", true, false], ["10:00", false, true], ["14:00", false, true]]);
    expect(day.timeOff.map((t: { id: string }) => t.id)).toContain(mine!.id);
  });

  it("valida fecha, paso de 5 minutos, profesional activo y que haga el servicio", async () => {
    const w = await world();
    expect((await create(w, w, { day: addDays(TODAY, -1) })).json.error.code).toBe("OUTSIDE_BOOKING_WINDOW");
    expect((await create(w, w, { day: addDays(TODAY, 366) })).status).toBe(422);
    expect((await create(w, w, { day: addDays(TODAY, 365) })).status).toBe(201);
    expect((await create(w, w, { day: TODAY, time: "09:00" })).status).toBe(201);
    expect((await create(w, w, { time: "10:03" })).json.error.fields.startsAt).toContain("múltiplo");
    await sql`update professional set active = false where id = ${w.beto}`;
    expect((await create(w, w, { pro: w.beto })).status).toBe(422);
    const lone = await addPro(w.businessId, "Sin servicio");
    expect((await create(w, w, { pro: lone })).status).toBe(400);
    expect((await create(w, w, { body: { extra: 1 } })).status).toBe(400);
    expect((await create(w, w, { phone: "+1 202 555 0100" })).status).toBe(422);
    await sql`update service set active = false where id = ${w.serviceId}`;
    expect((await create(w, w)).status).toBe(422);
    expect((await agenda(w)).json.hasBookableService).toBe(false);
  });

  it("repetir el pedido no duplica y no hay tope por teléfono", async () => {
    const w = await world();
    await sql`update business set max_future_per_phone = 1 where id = ${w.businessId}`;
    const turn = { phone: newPhone(), email: newEmail() };
    const [a, b] = await Promise.all([create(w, w, turn), create(w, w, turn)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.json.appointment.id).toBe(b.json.appointment.id);
    expect(outbox()).toHaveLength(1);
    expect((await create(w, w, { ...turn, time: "12:00" })).status).toBe(201);
    expect((await sql`select count(*)::int as n from client where business_id = ${w.businessId}`)[0]!.n).toBe(1);
  });

  it("un turno que cruza la medianoche aparece en los dos días", async () => {
    const w = await world();
    const turn = await added(w, { time: "23:30", body: { allowOutsideHours: true } });
    for (const day of [DAY, addDays(DAY, 1)]) {
      expect((await agenda(w, day)).json.appointments.map((a: { id: string }) => a.id)).toEqual([turn.id]);
    }
    expect((await create(w, w, { day: addDays(DAY, 1), time: "00:00", body: { allowOutsideHours: true } })).status).toBe(409);
  });

  it("agenda de la semana: inactivo con turnos, cancelados aparte y horarios por fecha", async () => {
    const w = await world();
    const turn = await added(w, { pro: w.beto });
    const gone = await added(w, { time: "14:00" });
    await cancel(w, gone);
    await sql`update professional set active = false where id = ${w.beto}`;
    const week = (await agenda(w, addDays(DAY, -1), 7)).json;
    expect(week.professionals.find((p: { id: string }) => p.id === w.beto)).toMatchObject({ active: false, canCreate: false });
    expect(week.appointments.map((a: { id: string }) => a.id)).toEqual([turn.id]);
    expect(week.cancelled.map((a: { id: string }) => a.id)).toEqual([gone.id]);
    expect(week.workingHours.filter((r: { professionalId: string }) => r.professionalId === w.ana)).toHaveLength(7);
    expect((await agenda(w, addDays(DAY, 30))).json.professionals.map((p: { id: string }) => p.id)).not.toContain(w.beto);
    expect(weekdayOf(DAY)).toBeGreaterThanOrEqual(0);
  });
});

describe("tope de turnos manuales (D-70)", () => {
  const counted = async (businessId: string) =>
    (await sql<{ count: number }[]>`select count from app_rate_limit where key = ${`manual-appointment:${businessId}`}`)[0]
      ?.count;

  it("60 altas por negocio y por hora: la 61 da 429 con Retry-After y no guarda ni manda nada", async () => {
    const w = await world();
    const other = await world();
    const staff = await addStaff(w);
    const turn = { phone: newPhone() };
    await added(w, turn);
    expect(await counted(w.businessId)).toBe(1);

    // No cuentan los rechazos ni el reintento del mismo pedido.
    expect((await create(w, w, { time: "10:30" })).status).toBe(409);
    expect((await create(w, w, { time: "20:00" })).status).toBe(409);
    expect((await create(w, w, turn)).status).toBe(200);
    expect(await counted(w.businessId)).toBe(1);

    await sql`update app_rate_limit set count = 59 where key = ${`manual-appointment:${w.businessId}`}`;
    await added(w, { time: "11:00" });
    setEmailSender(new MemoryEmailSender());

    // El tope es del negocio: lo comparten el dueño y los profesionales.
    const email = newEmail();
    for (const who of [w, staff]) {
      const res = await create(w, who, { time: "12:00", email });
      expect(res.status).toBe(429);
      expect(res.json.error.code).toBe("RATE_LIMITED");
      const wait = Number(res.response.headers.get("retry-after"));
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(3600);
    }
    expect(outbox()).toEqual([]);
    expect(await sql`select 1 from appointment where business_id = ${w.businessId}`).toHaveLength(2);
    expect(await sql`select 1 from notification where business_id = ${w.businessId}`).toHaveLength(0);
    expect(await counted(w.businessId)).toBe(60);
    expect((await create(w, w, turn)).status).toBe(200);
    await added(other);

    await sql`update app_rate_limit set window_start = now() - interval '1 hour' where key = ${`manual-appointment:${w.businessId}`}`;
    await added(w, { time: "12:00" });
    expect(await counted(w.businessId)).toBe(1);
  });
});

describe("cancelar (HU-PAN-03)", () => {
  it("guarda motivo, avisa solo al cliente sin el motivo, libera el hueco y repetir no duplica", async () => {
    const w = await world();
    const email = newEmail();
    const turn = await added(w, { email });
    setEmailSender(new MemoryEmailSender());
    const res = await cancel(w, turn, "Motivo interno reservado");
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ changed: true, emailSent: true });
    expect(res.json.appointment).toMatchObject({ status: "cancelado_por_negocio", cancelledBy: "negocio", cancelReason: "Motivo interno reservado" });
    expect(outbox().map((m) => m.to)).toEqual([email]);
    expect(JSON.stringify(outbox())).not.toContain("Motivo interno");
    expect((await emailsOf(turn.id)).find((m) => m.kind === "recordatorio")!.status).toBe("cancelado");

    const again = await cancel(w, turn);
    expect([again.status, again.json.changed]).toEqual([200, false]);
    expect(outbox()).toHaveLength(1);
    expect((await bookOnline(w, "10:00")).status).toBe(201);
  });

  it("rechaza terminados y marcados; si el cliente cambió el turno, 'cambió mientras lo mirabas'", async () => {
    const w = await world();
    const done = await seeded(w, new Date(Date.now() - 3 * HOUR));
    expect((await cancel(w, done)).json.error.code).toBe("ACTION_NOT_ALLOWED");
    const running = await seeded(w, new Date(Date.now() - HOUR / 2), { pro: w.beto });
    expect((await cancel(w, running)).status).toBe(200);

    const booked = await bookOnline(w, "10:00", { email: newEmail() });
    const id = booked.json.appointmentId as string;
    const seen = (await detail(w, id)).json;
    expect((await link(manageRescheduleRoute.POST, tokenOf(booked), { startsAt: at("12:00"), expectedStartsAt: at("10:00"), professionalId: w.ana })).status).toBe(200);
    setEmailSender(new MemoryEmailSender());
    for (const res of [await cancel(w, seen), await move(w, w, seen, "15:00")]) {
      expect([res.status, res.json.error.code]).toEqual([409, "APPOINTMENT_CHANGED"]);
    }
    expect(outbox()).toHaveLength(0);
    const fresh = (await detail(w, id)).json;
    expect(fresh.changes).toEqual([expect.objectContaining({ changedBy: "cliente", oldStartsAt: at("10:00"), newStartsAt: at("12:00"), oldProfessional: "Ana" })]);
    await link(manageCancelRoute.POST, tokenOf(booked), { reason: null });
    expect((await cancel(w, fresh)).json.error.code).toBe("APPOINTMENT_CHANGED");
    expect((await cancel(w, (await detail(w, id)).json)).json.error.code).toBe("ACTION_NOT_ALLOWED");
  });
});

describe("mover (HU-PAN-03, D-68)", () => {
  it("cambia horario y profesional, avisa con link nuevo y el viejo sigue sirviendo", async () => {
    const w = await world();
    const email = newEmail();
    const booked = await bookOnline(w, "10:00", { email });
    const oldToken = tokenOf(booked);
    const turn = (await detail(w, booked.json.appointmentId)).json;
    setEmailSender(new MemoryEmailSender());
    const res = await move(w, w, turn, "16:00", w.beto, {}, addDays(DAY, 20));
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json).toMatchObject({ changed: true, emailSent: true });
    expect(res.json.appointment).toMatchObject({ durationMin: 60, priceCents: 900000 });
    expect(res.json.appointment.changes.at(-1)).toMatchObject({ changedBy: "negocio", oldProfessional: "Ana", newProfessional: "Beto" });
    expect(outbox().map((m) => m.to)).toEqual([email]);
    const fresh = /\/gestion\/([A-Za-z0-9_-]{43})/.exec(outbox()[0]!.text)![1]!;
    for (const token of [oldToken, fresh]) {
      const view = await link(manageRoute.GET, token);
      expect(view.json.appointment.startsAt).toBe(at("16:00", addDays(DAY, 20)));
    }
    const [expiry] = await sql`select min(expires_at) as at from manage_token where appointment_id = ${turn.id}`;
    expect(expiry!.at.getTime()).toBeGreaterThan(date("17:00", addDays(DAY, 20)).getTime());
    const reminders = (await emailsOf(turn.id)).filter((m) => m.kind === "recordatorio").map((m) => m.status);
    expect(reminders.sort()).toEqual(["cancelado", "pendiente"]);
    expect(revalidateTag).toHaveBeenCalledWith(`pagina-publica:${w.businessId}`, { expire: 0 });
  });

  it("destino ocupado deja todo como estaba; el mismo destino no hace nada; el propio turno no estorba", async () => {
    const w = await world();
    const turn = await added(w, { time: "10:00", email: newEmail() });
    await added(w, { time: "12:00" });
    setEmailSender(new MemoryEmailSender());
    const before = await footprint(w);
    const taken = await move(w, w, turn, "12:30");
    expect([taken.status, taken.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
    const same = await move(w, w, turn, "10:00");
    expect([same.status, same.json.changed]).toEqual([200, false]);
    expect(await footprint(w)).toEqual(before);
    expect(outbox()).toHaveLength(0);
    expect((await move(w, w, turn, "10:30")).status).toBe(200);
  });

  it("rige lo del turno manual; no mueve empezados; con el servicio desactivado sí", async () => {
    const w = await world();
    const turn = await added(w);
    expect((await move(w, w, turn, "07:00")).json.error.code).toBe("OUTSIDE_WORKING_HOURS");
    expect((await move(w, w, turn, "10:00", w.ana, {}, addDays(TODAY, -1))).json.error.code).toBe("OUTSIDE_BOOKING_WINDOW");
    await sql`update service set active = false where id = ${w.serviceId}`;
    expect((await move(w, w, turn, "07:00", w.ana, { allowOutsideHours: true })).status).toBe(200);
    const running = await seeded(w, new Date(Date.now() - HOUR / 2), { pro: w.beto });
    expect((await move(w, w, running, "15:00")).json.error.code).toBe("ACTION_NOT_ALLOWED");
  });
});

describe("Vino / No vino (HU-PAN-04) y D-66", () => {
  it("la base y el código usan los mismos estados que ocupan", async () => {
    const [constraint] = await sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'appointment_no_overlap'`;
    const found = [...String(constraint!.def).matchAll(/'([a-z_]+)'::appointment_status/g)].map((m) => m[1]);
    expect(found.sort()).toEqual([...OCCUPYING_STATUSES].sort());
  });

  it("solo desde que empezó; se corrige y se quita", async () => {
    const w = await world();
    const future = await added(w);
    expect((await attendance(w, future, "asistio")).json.error.code).toBe("ACTION_NOT_ALLOWED");
    let turn = (await detail(w, (await seeded(w, new Date(Date.now() - 2 * HOUR))).id)).json;
    for (const value of ["asistio", "no_vino", null]) {
      const res = await attendance(w, turn, value);
      expect([res.status, res.json.appointment.status]).toEqual([200, value ?? "confirmado"]);
      expect((await attendance(w, turn, value)).json.changed).toBe(false);
      turn = res.json.appointment;
    }
    const cancelled = await seeded(w, new Date(Date.now() - 5 * HOUR), { status: "cancelado_por_cliente" });
    expect((await detail(w, cancelled.id)).json.can.attendance).toBe(false);
    expect((await attendance(w, cancelled, "asistio")).status).toBe(409);
  });

  it.each(["asistio", null])('un "No vino" con el hueco libre se puede corregir a %s', async (value) => {
    const w = await world();
    const seed = await seeded(w, new Date(Date.now() - 2 * HOUR), { status: "no_vino" });
    const absent = (await detail(w, seed.id)).json;
    expect(absent.can.attendance).toBe(true);
    const res = await attendance(w, absent, value);
    expect([res.status, res.json.appointment.status]).toEqual([200, value ?? "confirmado"]);
  });

  async function runningTurn() {
    vi.useFakeTimers({ toFake: ["Date"], now: date("12:00", TODAY) });
    const w = await world();
    const running = await seeded(w, date("11:30", TODAY));
    const free = async () => {
      const res = await call(publicAvailabilityRoute.GET, {
        origin: null,
        params: { slug: w.slug },
        headers: { "x-real-ip": newIp() },
        path: `/api/v1/public/x/availability?serviceId=${w.serviceId}&professionalId=${w.ana}&from=${TODAY}&days=1`,
      });
      return res.json.days[0].slots.map((s: { startsAt: string }) => s.startsAt.slice(11, 16)) as string[];
    };
    const turn = (await detail(w, running.id)).json;
    return { w, turn, free };
  }

  it('con un turno "Vino" en curso, ni la reserva online, ni el panel, ni el link ocupan su horario', async () => {
    const { w, turn, free } = await runningTurn();
    expect((await attendance(w, turn, "asistio")).status).toBe(200);
    expect(await free()).not.toContain("12:00");
    expect((await bookOnline(w, "12:00", { day: TODAY })).json.error.code).toBe("SLOT_TAKEN");
    expect((await create(w, w, { day: TODAY, time: "12:00" })).json.error.code).toBe("SLOT_TAKEN");
    // De mañana, para estar dentro del plazo de cambio del link.
    const tomorrow = addDays(TODAY, 1);
    const booked = await bookOnline(w, "14:00", { day: tomorrow });
    const moved = await link(manageRescheduleRoute.POST, tokenOf(booked), {
      startsAt: at("12:00", TODAY),
      expectedStartsAt: at("14:00", tomorrow),
      professionalId: w.ana,
    });
    expect([moved.status, moved.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
  });

  it('un turno "No vino" libera su horario; con el hueco ya tomado no se puede cambiar la marca', async () => {
    const { w, turn, free } = await runningTurn();
    const absent = (await attendance(w, turn, "no_vino")).json.appointment;
    expect(absent.status).toBe("no_vino");
    expect(await free()).toContain("12:00");
    expect((await bookOnline(w, "12:00", { day: TODAY })).status).toBe(201);
    expect((await detail(w, turn.id)).json.can.attendance).toBe(true);
    for (const value of ["asistio", null]) {
      const res = await attendance(w, absent, value);
      expect([res.status, res.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
      expect(res.json.error.message).toContain("no se puede cambiar la marca");
    }
    expect((await row(turn.id)).status).toBe("no_vino");
  });
});

describe("emails en el detalle y reenvío (06.5 a 06.7)", () => {
  async function failed() {
    const w = await world();
    const email = newEmail();
    const turn = await added(w, { email });
    const mail = await notificationOf(turn.id, "confirmacion");
    await fail(mail.id);
    setEmailSender(new MemoryEmailSender());
    return { w, email, turn, mail };
  }

  it("se ve 'no enviado' y reenviar manda uno solo aunque sea doble toque", async () => {
    const { w, email, turn, mail } = await failed();
    expect((await agenda(w)).json.appointments[0].emailIssue).toBe(true);
    const before = (await detail(w, turn.id)).json.notifications;
    expect(before[0]).toMatchObject({ kind: "confirmacion", status: "no_enviado", canResend: true });
    expect(before[1]).toMatchObject({ kind: "recordatorio", status: "pendiente", canResend: false });
    const both = await Promise.all([resend(w, mail.id, turn.version), resend(w, mail.id, turn.version)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await detail(w, turn.id)).json.notifications[0].status).toBe("enviado");
    expect(outbox().map((m) => m.to)).toEqual([email]);
    expect(outbox()[0]!.text).toMatch(/\/gestion\/[A-Za-z0-9_-]{43}/);
    expect((await agenda(w)).json.appointments[0].emailIssue).toBe(false);
  });

  it("máximo 3 por turno en 24 h", async () => {
    const { w, turn, mail } = await failed();
    for (let i = 0; i < 3; i += 1) {
      expect((await resend(w, mail.id, turn.version)).status).toBe(200);
      await fail(mail.id);
    }
    expect((await resend(w, mail.id, turn.version)).status).toBe(429);
    expect(outbox()).toHaveLength(3);
  });

  it("respeta el tope diario de D-54 y lo muestra como no enviado", async () => {
    const { w, email, turn, mail } = await failed();
    for (let i = 0; i < 10; i += 1) {
      await sql`insert into notification (business_id, kind, to_email, status, scheduled_for, sent_at, dedupe_key)
        values (${w.businessId}, 'cancelacion', ${email}, 'enviado', now(), now(), ${`tope:${mail.id}:${i}`})`;
    }
    const res = await resend(w, mail.id, turn.version);
    expect([res.status, res.json.status]).toEqual([200, "no_enviado"]);
    expect(outbox()).toHaveLength(0);
    expect((await notificationOf(turn.id, "confirmacion")).status).toBe("cancelado");
    expect((await detail(w, turn.id)).json.notifications[0].status).toBe("no_enviado");
  });

  it("no reenvía lo que ya no tiene sentido, y lo anulado por cambios no se lista", async () => {
    const { w, turn, mail } = await failed();
    await move(w, w, turn, "15:00");
    const now = (await detail(w, turn.id)).json;
    expect(now.notifications.find((n: { id: string }) => n.id === mail.id)).toMatchObject({ canResend: false });
    expect(now.notifications.filter((n: { kind: string }) => n.kind === "recordatorio")).toHaveLength(1);
    expect((await resend(w, mail.id, now.version)).json.error.code).toBe("ACTION_NOT_ALLOWED");
    expect((await resend(w, mail.id, turn.version)).json.error.code).toBe("APPOINTMENT_CHANGED");
    const notice = await bookOnline(w, "11:00");
    expect((await resend(w, (await notificationOf(notice.json.appointmentId, "aviso_negocio_nueva")).id, "x")).status).toBe(404);
  });
});

describe("clientes (HU-PAN-05)", () => {
  const list = async (w: World, query = "") => (await get(clientsRoute.GET, w, `/api/v1/panel/clients?${query}`)).json;
  const names = async (w: World, q: string) =>
    (await list(w, new URLSearchParams({ q }).toString())).clients.map((c: { name: string }) => c.name);

  it("05.1: la búsqueda no distingue ñ, tildes, diéresis ni mayúsculas, en los dos sentidos", async () => {
    const w = await world();
    const zuniga = "Zúñiga Peña";
    const ibanez = "MARÍA IBÁÑEZ";
    const guemes = "Martín Güemes";
    const decomposed = "Begoña Solís".normalize("NFD");
    for (const name of [zuniga, ibanez, guemes, decomposed]) {
      await sql`insert into client (business_id, name, phone_e164) values (${w.businessId}, ${name}, ${e164(newPhone())})`;
    }
    for (const q of ["zuniga", "ZUÑIGA", "zúñiga", "Zúñiga".normalize("NFD"), "pena"]) {
      expect(await names(w, q), q).toEqual([zuniga]);
    }
    expect(await names(w, "ibanez")).toEqual([ibanez]);
    expect(await names(w, "maria ibañez")).toEqual([ibanez]);
    expect(await names(w, "guemes")).toEqual([guemes]);
    expect(await names(w, "begona solis")).toEqual([decomposed]);
    expect(await names(w, "Begoña")).toEqual([decomposed]);
    expect(await names(w, "zuniga_")).toEqual([]);
  });

  it("orden alfabético, búsqueda sin tildes o por teléfono, de a 50", async () => {
    const w = await world();
    for (const [name, phone] of [["Ángela Núñez", "+5491150001111"], ["andrés Díaz", "+5491160002222"], ["Zoe", "+542214440000"]] as const) {
      await sql`insert into client (business_id, name, phone_e164) values (${w.businessId}, ${name}, ${phone})`;
    }
    expect((await list(w)).clients.map((c: { name: string }) => c.name)).toEqual(["andrés Díaz", "Ángela Núñez", "Zoe"]);
    expect(await names(w, "ANGELA")).toEqual(["Ángela Núñez"]);
    expect(await names(w, "diaz")).toEqual(["andrés Díaz"]);
    expect(await names(w, "nuñez")).toEqual(["Ángela Núñez"]);
    expect(await names(w, "11 5000-1111")).toEqual(["Ángela Núñez"]);
    expect(await names(w, "0221 444")).toEqual(["Zoe"]);
    expect(await names(w, "%")).toEqual([]);

    for (let i = 0; i < 60; i += 1) {
      await sql`insert into client (business_id, name, phone_e164) values (${w.businessId}, 'Repetido', ${e164(newPhone())})`;
    }
    const first = await list(w);
    expect(first.clients).toHaveLength(50);
    const second = await list(w, `cursor=${first.nextCursor}`);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.clients, ...second.clients].map((c: { id: string }) => c.id)).size).toBe(63);
  });

  it("ficha con conteos e historial de a 20; editar no toca turnos; teléfono repetido avisa cuál", async () => {
    const w = await world();
    const email = newEmail();
    const turn = await added(w, { email });
    const id = turn.client.id;
    for (let i = 1; i <= 23; i += 1) {
      await seeded(w, new Date(Date.now() - i * 26 * HOUR), { clientId: id, status: i === 1 ? "asistio" : i === 2 ? "no_vino" : "confirmado" });
    }
    const file = (await get(fileRoute.GET, w, "/api/v1/test", id)).json;
    expect(file.counts).toEqual({ total: 24, attended: 1, noShow: 1, cancelledByClient: 0, cancelledByBusiness: 0 });
    expect(file.upcoming.map((t: { id: string }) => t.id)).toEqual([turn.id]);
    expect(file.history).toHaveLength(20);
    const rest = (await get(fileRoute.GET, w, `/api/v1/panel/clients/x?historyCursor=${file.nextHistoryCursor}`, id)).json;
    expect(rest.history).toHaveLength(3);
    expect(rest.nextHistoryCursor).toBeNull();
    expect(file.can).toEqual({ edit: true, cancelFuture: true, anonymize: false });

    const other = await added(w, { time: "12:00", phone: "11 6999-0001" });
    const taken = await post(fileRoute.PATCH, w, { phone: "+54 11 6999 0001", name: "No Se Guarda" }, id, "PATCH");
    expect([taken.status, taken.json.error.code, taken.json.clientId]).toEqual([409, "PHONE_TAKEN", other.client.id]);
    const saved = await post(fileRoute.PATCH, w, { name: "Nombre Nuevo", email: "", internalNote: "Prefiere la mañana", phone: "11 6999-0002" }, id, "PATCH");
    expect(saved.json.client).toMatchObject({ name: "Nombre Nuevo", email: null, internalNote: "Prefiere la mañana", phone: "+5491169990002" });
    expect(await row(turn.id)).toMatchObject({ client_name: "Martín Pérez", client_email: email });
    const cleared = await post(fileRoute.PATCH, w, { internalNote: "" }, id, "PATCH");
    expect(cleared.json.client.internalNote).toBeNull();
    expect((await post(fileRoute.PATCH, w, { internalNote: "x".repeat(501) }, id, "PATCH")).status).toBe(400);
  });

  it("cancelar en lote: solo los marcados, saltea lo que cambió y un turno ajeno corta todo", async () => {
    const w = await world();
    const phone = newPhone();
    const a = await added(w, { time: "10:00", phone, email: newEmail() });
    const b = await added(w, { time: "12:00", phone, email: newEmail() });
    const keep = await added(w, { time: "14:00", phone, email: newEmail() });
    const c = await added(w, { time: "16:00", phone });
    const foreign = await added(w, { time: "09:00", pro: w.beto });
    const running = await seeded(w, new Date(Date.now() - HOUR / 2), { clientId: a.client.id, pro: w.beto });
    await move(w, w, c, "17:00");
    setEmailSender(new MemoryEmailSender());
    const pick = (turn: { id: string; version: string }) => ({ id: turn.id, version: turn.version });

    const before = await footprint(w);
    const mixed = await post(cancelFutureRoute.POST, w, { appointments: [pick(a), pick(foreign)] }, a.client.id);
    expect(mixed.status).toBe(404);
    expect(await footprint(w)).toEqual(before);

    const res = await post(cancelFutureRoute.POST, w, { appointments: [a, b, c, running].map(pick), reason: "Reservas falsas" }, a.client.id);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json).toMatchObject({ requested: 4, cancelled: 2 });
    expect(res.json.skipped).toEqual(expect.arrayContaining([{ id: c.id, reason: "changed" }, { id: running.id, reason: "started" }]));
    expect((await row(keep.id)).status).toBe("confirmado");
    expect(outbox()).toHaveLength(2);
    expect(revalidateTag).toHaveBeenCalledWith(`pagina-publica:${w.businessId}`, { expire: 0 });
  });
});

describe("borrar datos de un cliente (D-67)", () => {
  const NAME = "Zulma Quiroga";
  const COMMENT = "comentario-privado-zulma";
  const REASON = "motivo-privado-zulma";
  const NOTE = "nota-privada-zulma";

  async function history() {
    const w = await world();
    const email = newEmail();
    const phone = newPhone();
    const booked = await bookOnline(w, "10:00", { email, phone, name: NAME });
    const id = booked.json.appointmentId as string;
    await sql`update appointment set client_comment = ${COMMENT} where id = ${id}`;
    await cancel(w, (await detail(w, id)).json, REASON);
    const clientId = (await row(id)).client_id as string;
    await post(fileRoute.PATCH, w, { internalNote: NOTE }, clientId, "PATCH");
    const past = await seeded(w, new Date(Date.now() - 48 * HOUR), { clientId, email, status: "asistio" });
    await sql`update appointment set client_name = ${NAME} where id = ${past.id}`;
    await sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, next_attempt_at, dedupe_key)
      values (${w.businessId}, ${past.id}, 'cancelacion', ${email}, 'pendiente', now() + interval '1 day', now() + interval '1 day', ${`pend:${past.id}`})`;
    setEmailSender(new MemoryEmailSender());
    return { w, email, phone, clientId, id, past: past.id, token: tokenOf(booked) };
  }
  const anonymize = (w: World, clientId: string) => post(anonymizeRoute.POST, w, { confirm: true }, clientId);

  it("no queda ningún dato personal en ficha, turnos, emails ni links; se conserva lo demás", async () => {
    const { w, email, phone, clientId, id, past, token } = await history();
    const kept = await sql`select id, starts_at, ends_at, professional_id, service_id, price_cents, duration_min, status, source
      from appointment where business_id = ${w.businessId} order by id`;
    const res = await anonymize(w, clientId);
    expect(res.status, JSON.stringify(res.json)).toBe(200);

    const dump = JSON.stringify(await footprint(w));
    const digits = phone.replace(/\D/g, "");
    for (const secret of [NAME, email, digits, COMMENT, REASON, NOTE]) expect(dump).not.toContain(secret);
    expect(await sql`select 1 from manage_token t join appointment a on a.id = t.appointment_id where a.client_id = ${clientId}`).toHaveLength(0);
    expect(await sql`select 1 from notification where appointment_id in (${id}, ${past}) and status = 'pendiente'`).toHaveLength(0);
    expect((await link(manageRoute.GET, token)).status).toBe(404);
    expect(
      await sql`select id, starts_at, ends_at, professional_id, service_id, price_cents, duration_min, status, source
        from appointment where business_id = ${w.businessId} order by id`,
    ).toEqual(kept);
    const [file] = await sql`select name, phone_e164, phone_key, email, anonymized_by from client where id = ${clientId}`;
    expect(file).toEqual({ name: "Cliente eliminado", phone_e164: null, phone_key: null, email: null, anonymized_by: w.id });

    expect((await get(clientsRoute.GET, w)).json.clients.map((c: { id: string }) => c.id)).not.toContain(clientId);
    expect((await get(fileRoute.GET, w, "/api/v1/test", clientId)).json).toMatchObject({ counts: null, upcoming: [], history: [] });
    const turn = (await detail(w, past)).json;
    expect(turn.client).toMatchObject({ name: "Cliente eliminado", phone: null, email: null });
    expect(turn.notifications.every((n: { canResend: boolean }) => !n.canResend)).toBe(true);
    expect((await attendance(w, turn, "no_vino")).status).toBe(200);
    expect((await post(fileRoute.PATCH, w, { name: "Vuelve" }, clientId, "PATCH")).status).toBe(409);

    // Repetirlo no da error y la misma persona vuelve como ficha nueva.
    expect((await anonymize(w, clientId)).json).toEqual(res.json);
    const again = await bookOnline(w, "15:00", { phone, email, name: NAME });
    expect(again.status).toBe(201);
    expect((await row(again.json.appointmentId)).client_id).not.toBe(clientId);
    // Un segundo borrado con el teléfono ya nulo no choca con la unicidad.
    const second = await seeded(w, new Date(Date.now() - 72 * HOUR));
    expect((await anonymize(w, second.clientId)).status).toBe(200);
  });

  it("con turnos futuros o en curso no se puede, y sin confirmar tampoco", async () => {
    const w = await world();
    const turn = await added(w);
    const running = await seeded(w, new Date(Date.now() - HOUR / 2), { pro: w.beto, status: "asistio" });
    const before = await footprint(w);
    for (const clientId of [turn.client.id, running.clientId]) {
      const res = await anonymize(w, clientId);
      expect([res.status, res.json.error.code]).toEqual([409, "HAS_FUTURE_APPOINTMENTS"]);
    }
    expect((await post(anonymizeRoute.POST, w, {}, turn.client.id)).status).toBe(400);
    expect(await footprint(w)).toEqual(before);
  });

  it("es todo o nada", async () => {
    const { w, clientId } = await history();
    const admin = openSql(1);
    await admin`create function falla_borrado() returns trigger language plpgsql as $$ begin raise exception 'falla'; end $$`;
    await admin`create trigger falla_borrado before delete on manage_token for each statement execute function falla_borrado()`;
    try {
      const before = await footprint(w);
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      expect((await anonymize(w, clientId)).status).toBe(500);
      errors.mockRestore();
      expect(await footprint(w)).toEqual(before);
    } finally {
      await admin`drop trigger falla_borrado on manage_token`;
      await admin`drop function falla_borrado()`;
      await admin.end();
    }
    expect((await anonymize(w, clientId)).status).toBe(200);
  });
});

describe("carreras", () => {
  const occupied = async (w: World) =>
    sql`select 1 from appointment a join appointment b on a.professional_id = b.professional_id and a.id < b.id
        and tstzrange(a.starts_at, a.occupied_until) && tstzrange(b.starts_at, b.occupied_until)
        where a.business_id = ${w.businessId} and a.status = 'confirmado' and b.status = 'confirmado'`;

  it("turno manual contra reserva online: exactamente uno", async () => {
    const w = await world();
    for (let i = 0; i < 4; i += 1) {
      const day = addDays(DAY, i);
      const results = await Promise.all([create(w, w, { day }), bookOnline(w, "10:00", { day })]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    }
    expect(await occupied(w)).toHaveLength(0);
  });

  it("mover contra reserva del destino: gana uno y el original nunca queda a medias", async () => {
    const w = await world();
    for (let i = 0; i < 4; i += 1) {
      const day = addDays(DAY, i);
      const turn = await added(w, { day, email: newEmail() });
      const [moved, booked] = await Promise.all([move(w, w, turn, "14:00", w.ana, {}, day), bookOnline(w, "14:00", { day })]);
      expect([moved.status === 200, booked.status === 201].filter(Boolean)).toHaveLength(1);
      expect((await row(turn.id)).starts_at).toEqual(date(moved.status === 200 ? "14:00" : "10:00", day));
    }
    expect(await occupied(w)).toHaveLength(0);
  });

  it("cancelar contra reserva del mismo hueco, y contra el link del cliente", async () => {
    const w = await world();
    for (let i = 0; i < 4; i += 1) {
      const day = addDays(DAY, i);
      const turn = await added(w, { day });
      const [cancelled, booked] = await Promise.all([cancel(w, turn), bookOnline(w, "10:00", { day })]);
      expect(cancelled.status).toBe(200);
      expect([201, 409]).toContain(booked.status);
    }
    expect(await occupied(w)).toHaveLength(0);

    const email = newEmail();
    const booked = await bookOnline(w, "16:00", { email });
    const turn = (await detail(w, booked.json.appointmentId)).json;
    setEmailSender(new MemoryEmailSender());
    const [panel, client] = await Promise.all([cancel(w, turn), link(manageCancelRoute.POST, tokenOf(booked), { reason: null })]);
    expect([panel.status, client.status].filter((s) => s === 200)).toHaveLength(1);
    expect(outbox().filter((m) => m.to === email)).toHaveLength(1);
  });

  it("mover desde el panel contra reprogramar por link: se aplica uno solo", async () => {
    const w = await world();
    const booked = await bookOnline(w, "10:00", { email: newEmail() });
    const turn = (await detail(w, booked.json.appointmentId)).json;
    const [panel, client] = await Promise.all([
      move(w, w, turn, "14:00"),
      link(manageRescheduleRoute.POST, tokenOf(booked), { startsAt: at("16:00"), expectedStartsAt: at("10:00"), professionalId: w.ana }),
    ]);
    // Gana el primero; el otro estaba mirando el horario viejo.
    expect([panel.status, client.status].sort()).toEqual([200, 409]);
    expect((panel.status === 409 ? panel : client).json.error.code).toBe("APPOINTMENT_CHANGED");
    const final = (await detail(w, turn.id)).json;
    expect(final.changes).toHaveLength(1);
    expect(final.changes.at(-1).newStartsAt).toBe(final.startsAt);
  });
});

describe("retención (DIR-07)", () => {
  const NOW = new Date("2027-03-15T12:00:00Z");
  const OLD = new Date("2026-09-14T12:00:00Z"); // 6 meses y 1 día
  const RECENT = new Date("2026-09-16T12:00:00Z"); // 6 meses menos 1 día

  async function note(w: World, key: string, createdAt: Date, appointmentId: string | null, status = "enviado") {
    await sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, created_at, dedupe_key)
      values (${w.businessId}, ${appointmentId}, 'cancelacion', 'a@example.com', ${status}::notification_status, ${createdAt}, ${createdAt}, ${`${key}:${w.businessId}`})`;
  }

  it("borra lo resuelto de más de 6 meses, salvo de turnos sin terminar", async () => {
    const w = await world();
    const done = await seeded(w, new Date("2026-09-01T12:00:00Z"));
    const future = await seeded(w, new Date("2027-04-01T12:00:00Z"), { pro: w.beto });
    for (const status of ["enviado", "fallido", "cancelado"]) await note(w, `borrar-${status}`, OLD, done.id, status);
    await note(w, "borrar-sin-turno", OLD, null);
    await note(w, "queda-reciente", RECENT, done.id);
    await note(w, "queda-turno-futuro", OLD, future.id);
    await note(w, "queda-pendiente", OLD, done.id, "pendiente");
    const request = async (status: string, resolvedAt: Date) =>
      (
        await sql`insert into access_request (name, email, business_name, category, status, resolved_at)
          values ('Pedido', ${newEmail()}, 'Negocio', 'barberia', ${status}::access_request_status, ${resolvedAt}) returning id`
      )[0]!.id as string;
    const gone = await request("descartado", OLD);
    const recent = await request("descartado", RECENT);
    const invited = await request("invitado", OLD);
    const audit = await sql`select count(*)::int as n from admin_audit_log`;

    await purgeRetention(NOW);

    const left = await sql`select dedupe_key from notification where business_id = ${w.businessId} order by dedupe_key`;
    expect(left.map((r) => r.dedupe_key.split(":")[0])).toEqual(["queda-pendiente", "queda-reciente", "queda-turno-futuro"]);
    const requests = await sql`select id from access_request where id in (${gone}, ${recent}, ${invited})`;
    expect(requests.map((r) => r.id).sort()).toEqual([recent, invited].sort());
    expect(await sql`select count(*)::int as n from admin_audit_log`).toEqual(audit);
  });

  it("la corre el cron de mantenimiento", async () => {
    const w = await world();
    await note(w, "vieja", new Date(Date.now() - 200 * 24 * HOUR), null);
    const res = await call(maintenanceRoute.POST, { method: "POST", origin: null, headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(res.status).toBe(200);
    expect(await sql`select 1 from notification where business_id = ${w.businessId}`).toHaveLength(0);
  });
});

describe("rendimiento", () => {
  it("un día con 50 turnos y 5 profesionales", async () => {
    const w = await world();
    const pros = [w.ana, w.beto];
    for (const name of ["Carla", "Dani", "Eli"]) pros.push(await addPro(w.businessId, `${name}-${randomBytes(2).toString("hex")}`, w.serviceId));
    for (const pro of pros) {
      for (let i = 0; i < 10; i += 1) {
        const turn = await seeded(w, new Date(date("09:00").getTime() + i * 45 * 60_000), { pro, minutes: 45, email: newEmail() });
        await note50(w, turn.id);
      }
    }
    const times: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const start = performance.now();
      const res = await agenda(w);
      times.push(performance.now() - start);
      expect(res.json.appointments).toHaveLength(50);
    }
    times.sort((a, b) => a - b);
    console.log(`[rendimiento] agenda 50 turnos, manejador de ruta: mediana ${times[3]!.toFixed(0)} ms, máximo ${times[6]!.toFixed(0)} ms`);
    expect(times[3]).toBeLessThan(2000);
    expect(toZonedIso(date("09:00"), TZ)).toBe(at("09:00"));
  });

  const note50 = (w: World, appointmentId: string) =>
    sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, dedupe_key)
      values (${w.businessId}, ${appointmentId}, 'confirmacion', 'a@example.com', 'enviado', now(), ${`p:${appointmentId}`})`;
});
