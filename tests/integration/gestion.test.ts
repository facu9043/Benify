import { randomBytes, randomUUID, createHash } from "node:crypto";
import { revalidateTag } from "next/cache";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as maintenanceRoute from "@/app/api/cron/maintenance/route";
import * as cronRoute from "@/app/api/cron/notifications/route";
import * as availabilityRoute from "@/app/api/v1/manage/[token]/availability/route";
import * as cancelRoute from "@/app/api/v1/manage/[token]/cancel/route";
import * as rescheduleRoute from "@/app/api/v1/manage/[token]/reschedule/route";
import * as manageRoute from "@/app/api/v1/manage/[token]/route";
import * as appointmentsRoute from "@/app/api/v1/public/[slug]/appointments/route";
import { addDays, dayInZone } from "@/domain/time";
import { emailSender, MemoryEmailSender, setEmailSender, type EmailMessage, type EmailSender } from "@/server/email";
import { cancelAppointment } from "@/server/services/cancellation";
import { deliverNow } from "@/server/services/notification-queue";
import { openSql, type Sql } from "../db/helpers";
import { call, ORIGIN, outbox, resetLimits } from "./helpers";

const TZ = "America/Argentina/Buenos_Aires";
const DAY = addDays(dayInZone(new Date(), TZ), 3);
/** A menos de 72 h: sirve para probar los plazos máximos que admite el negocio. */
const SOON = addDays(dayInZone(new Date(), TZ), 2);
const at = (time: string, day = DAY) => `${day}T${time}:00.000-03:00`;
const HOUR = 60 * 60_000;

let sql: Sql;
const memory = () => new MemoryEmailSender();
let original: EmailSender;

beforeAll(async () => {
  sql = openSql(6);
  process.env.TRUSTED_IP_HEADER = "x-real-ip";
  if ((await sql`select 1 from plan where active`).length === 0) await sql`insert into plan (name) values ('BENi')`;
  original = emailSender();
});
afterAll(async () => {
  delete process.env.TRUSTED_IP_HEADER;
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  // Lo que dejaron pendiente otras pruebas no entra en las corridas del cron de estas.
  await sql`update notification set status = 'cancelado', next_attempt_at = null where status = 'pendiente'`;
  setEmailSender(memory());
});
afterEach(() => {
  setEmailSender(original);
  vi.restoreAllMocks();
});

let counter = 0;
const newIp = () => `10.9.${(++counter >> 8) & 255}.${counter & 255}`;
const newPhone = () => `11 4200-${String(++counter).padStart(4, "0")}`;
const newClientEmail = () => `cli-${randomUUID()}@example.com`;

interface Options {
  professionals?: string[];
  business?: Record<string, string | number | boolean | null | undefined>;
  status?: string;
}

async function shop(options: Options = {}) {
  const slug = `be-${randomBytes(6).toString("hex")}`;
  const [biz] = await sql<{ id: string }[]>`
    insert into business (slug, name, category, published_at, phone, contact_email)
    values (${slug}, ${`Negocio ${slug}`}, 'barberia', now(), '+5491100000001', ${`${slug}@example.com`}) returning id`;
  const businessId = biz!.id;
  if (Object.keys(options.business ?? {}).length) await sql`update business set ${sql(options.business as Record<string, string | number | boolean | null>)} where id = ${businessId}`;
  await sql`
    insert into subscription (business_id, plan_id, status, trial_ends_at)
    select ${businessId}, id, ${options.status ?? "prueba"}::subscription_status, now() + interval '30 days'
    from plan where active limit 1`;
  const professionals: string[] = [];
  for (const name of options.professionals ?? ["Ana"]) {
    const [pro] = await sql<{ id: string }[]>`
      insert into professional (business_id, display_name) values (${businessId}, ${name}) returning id`;
    professionals.push(pro!.id);
    for (let weekday = 0; weekday < 7; weekday += 1) {
      await sql`insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
        values (${businessId}, ${pro!.id}, ${weekday}, '09:00', '18:00')`;
    }
  }
  const [svc] = await sql<{ id: string }[]>`
    insert into service (business_id, name, duration_min, price_cents)
    values (${businessId}, 'Corte', 60, 900000) returning id`;
  for (const professionalId of professionals) {
    await sql`insert into service_professional (business_id, service_id, professional_id)
      values (${businessId}, ${svc!.id}, ${professionalId})`;
  }
  return { slug, businessId, professionals, serviceId: svc!.id, staffEmail: `${slug}@example.com` };
}
type Shop = Awaited<ReturnType<typeof shop>>;

interface BookOptions {
  time?: string;
  day?: string;
  email?: string | null;
  phone?: string;
  professionalId?: string;
}

const bookRaw = (s: Shop, options: BookOptions = {}) =>
  call(appointmentsRoute.POST, {
    method: "POST",
    origin: null,
    headers: { "x-real-ip": newIp() },
    params: { slug: s.slug },
    body: {
      serviceId: s.serviceId,
      professionalId: options.professionalId ?? "any",
      startsAt: at(options.time ?? "10:00", options.day),
      client: {
        name: "Martín Pérez",
        phone: options.phone ?? newPhone(),
        email: options.email === undefined ? newClientEmail() : options.email,
      },
      acceptPrivacy: true,
      website: "",
    },
  });

async function book(s: Shop, options: BookOptions = {}) {
  const email = options.email === undefined ? newClientEmail() : options.email;
  const phone = options.phone ?? newPhone();
  const res = await bookRaw(s, { ...options, email, phone });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return {
    id: res.json.appointmentId as string,
    token: (res.json.manageUrl as string).replace("/gestion/", ""),
    email: email!,
    phone,
    json: res.json,
  };
}

const manageCall = (handler: Parameters<typeof call>[0], token: string, options: Parameters<typeof call>[1] = {}) =>
  call(handler, { params: { token }, ...options, headers: { "x-real-ip": newIp(), ...options.headers } });
const view = (token: string) => manageCall(manageRoute.GET, token, { origin: null });
const cancel = (token: string, reason: string | null = null) =>
  manageCall(cancelRoute.POST, token, { method: "POST", body: { reason } });
/** Sin `expectedStartsAt` manda el horario que la pantalla vería ahora. */
const move = async (token: string, time: string, professionalId = "any", day?: string, expectedStartsAt?: string) => {
  const [seen] = await sql`select a.starts_at from manage_token t join appointment a on a.id = t.appointment_id
    where t.token_hash = ${tokenHash(token)}`;
  const expected = expectedStartsAt ?? (seen?.starts_at as Date | undefined)?.toISOString() ?? at(time, day);
  return manageCall(rescheduleRoute.POST, token, {
    method: "POST",
    body: { startsAt: at(time, day), expectedStartsAt: expected, professionalId },
  });
};
const slots = (token: string, query: Record<string, string> = {}) =>
  manageCall(availabilityRoute.GET, token, {
    origin: null,
    path: `/api/v1/manage/x/availability?${new URLSearchParams({ from: DAY, days: "1", ...query })}`,
  });
const cron = (auth = `Bearer ${process.env.CRON_SECRET}`) =>
  call(cronRoute.POST, { method: "POST", origin: null, headers: { authorization: auth } });

const rows = (s: Shop, appointmentId?: string) =>
  sql`select kind, to_email, status, attempts, cancel_reason, last_error, scheduled_for, next_attempt_at,
        dedupe_key, appointment_starts_at, appointment_change_id
      from notification where business_id = ${s.businessId}
      ${appointmentId ? sql`and appointment_id = ${appointmentId}` : sql``}
      order by scheduled_for, kind, dedupe_key`;
const ofKind = async (s: Shop, kind: string) => (await rows(s)).filter((row) => row.kind === kind);
const appointmentRow = async (id: string) => (await sql`select * from appointment where id = ${id}`)[0]!;
const tokenHash = (token: string) => createHash("sha256").update(token).digest();
const tokenRow = async (token: string) =>
  (await sql`select * from manage_token where token_hash = ${tokenHash(token)}`)[0];
const mailsTo = (email: string) => outbox().filter((m) => m.to === email);
const tokenIn = (message: EmailMessage) => /\/gestion\/([A-Za-z0-9_-]{43})/.exec(message.text)![1]!;
const due = (s: Shop, kind: string) =>
  sql`update notification set next_attempt_at = now() - interval '1 second'
      where business_id = ${s.businessId} and kind = ${kind}::notification_kind and status = 'pendiente'`;

describe("tokens de gestión", () => {
  it("se guarda solo el hash, vence a fin de turno + 7 días y pantalla y email llevan links distintos", async () => {
    const s = await shop();
    const turn = await book(s);
    expect(turn.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = (await tokenRow(turn.token))!;
    const appointment = await appointmentRow(turn.id);
    expect(row.expires_at.getTime() - appointment.ends_at.getTime()).toBe(7 * 24 * HOUR);
    const emailed = tokenIn(mailsTo(turn.email)[0]!);
    expect(emailed).not.toBe(turn.token);
    expect((await view(emailed)).status).toBe(200);
    const stored = JSON.stringify(await sql`select * from manage_token where appointment_id = ${turn.id}`);
    for (const token of [turn.token, emailed]) expect(stored).not.toContain(token);
  });

  it("inexistente, mal formado, revocado y vencido responden exactamente igual", async () => {
    const s = await shop();
    const turn = await book(s);
    const revoked = await book(s, { time: "12:00" });
    await sql`update manage_token set expires_at = now() - interval '1 second' where token_hash = ${tokenHash(turn.token)}`;
    await sql`update manage_token set revoked_at = now() where token_hash = ${tokenHash(revoked.token)}`;
    const bodies = [];
    for (const token of [randomBytes(32).toString("base64url"), "corto", `${"a".repeat(42)}%`, turn.token, revoked.token]) {
      for (const res of [await view(token), await slots(token), await cancel(token), await move(token, "11:00")]) {
        expect(res.status).toBe(404);
        expect(res.headers.get("cache-control")).toBe("no-store");
        bodies.push(JSON.stringify(res.json));
      }
    }
    expect([...new Set(bodies)]).toEqual([
      JSON.stringify({ error: { code: "NOT_FOUND", message: "Este link no es válido." } }),
    ]);
  });

  it("la vista no expone teléfono, email, apellido, id del turno ni la marca de ausencia", async () => {
    const s = await shop({ business: { whatsapp: "+541145551234", show_prices: false } });
    const turn = await book(s);
    const res = await view(turn.token);
    expect(res.json).toEqual({
      business: {
        slug: s.slug,
        name: `Negocio ${s.slug}`,
        category: "barberia",
        address: null,
        phone: "+5491100000001",
        whatsapp: null,
        brand: expect.objectContaining({ brandColor: expect.any(String) }),
        logoUrl: null,
        bookingOpen: true,
      },
      appointment: {
        status: "confirmado",
        clientFirstName: "Martín",
        hasEmail: true,
        service: { id: s.serviceId, name: "Corte", durationMin: 60, priceCents: null },
        professional: { id: s.professionals[0], displayName: "Ana" },
        professionalAuto: true,
        startsAt: at("10:00"),
        endsAt: at("11:00"),
        cancelDeadline: expect.stringMatching(/-03:00$/),
      },
      actions: { cancel: true, reschedule: true },
      reason: null,
    });
    const text = JSON.stringify(res.json);
    for (const secret of [turn.email, "Pérez", turn.id, "4200"]) expect(text).not.toContain(secret);
    await sql`update appointment set status = 'no_vino' where id = ${turn.id}`;
    const past = await view(turn.token);
    expect([past.json.appointment.status, past.json.reason, past.json.actions]).toEqual([
      "realizado",
      "finished",
      { cancel: false, reschedule: false },
    ]);
    expect(JSON.stringify(past.json)).not.toContain("no_vino");
  });

  it("maintenance borra los links vencidos hace más de 30 días y deja el resto", async () => {
    const s = await shop();
    const old = await book(s);
    const recent = await book(s, { time: "12:00" });
    await sql`update manage_token set expires_at = now() - interval '31 days' where token_hash = ${tokenHash(old.token)}`;
    await sql`update manage_token set expires_at = now() - interval '29 days' where token_hash = ${tokenHash(recent.token)}`;
    const res = await call(maintenanceRoute.POST, {
      method: "POST",
      origin: null,
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(res.status).toBe(200);
    expect(await tokenRow(old.token)).toBeUndefined();
    expect(await tokenRow(recent.token)).toBeDefined();
  });
});

describe("cancelar", () => {
  it("cancela, libera el hueco, anula el recordatorio, avisa a los dos y el link queda de solo lectura", async () => {
    const s = await shop();
    const turn = await book(s);
    vi.mocked(revalidateTag).mockClear();
    const res = await cancel(turn.token, "Me surgió un viaje\ny no llego");
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect([res.json.appointment.status, res.json.reason, res.json.actions]).toEqual([
      "cancelado_por_cliente",
      "cancelled",
      { cancel: false, reschedule: false },
    ]);
    expect(revalidateTag).toHaveBeenCalledWith(`pagina-publica:${s.businessId}`, { expire: 0 });
    const appointment = await appointmentRow(turn.id);
    expect([appointment.cancelled_by, appointment.cancel_reason]).toEqual(["cliente", "Me surgió un viaje\ny no llego"]);
    expect((await ofKind(s, "recordatorio"))[0]).toMatchObject({ status: "cancelado", cancel_reason: "turno_cambiado" });
    const client = mailsTo(turn.email).at(-1)!;
    expect(client.subject).toContain("Turno cancelado");
    expect(client.text).toContain("Cancelaste tu turno");
    expect(client.text).toContain(`${ORIGIN}/${s.slug}`);
    expect(client.text).not.toContain("/gestion/");
    const staff = mailsTo(s.staffEmail).at(-1)!;
    expect(staff.text).toContain("Motivo: Me surgió un viaje");
    expect(staff.text).not.toContain("/gestion/");
    expect((await view(turn.token)).status).toBe(200);
    expect((await bookRaw(s)).status).toBe(201);
  });

  it("dos veces, y dos a la vez, no generan emails de más", async () => {
    const s = await shop();
    const turn = await book(s);
    const results = await Promise.all([cancel(turn.token), cancel(turn.token), cancel(turn.token)]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await cancel(turn.token)).status).toBe(200);
    expect(await ofKind(s, "cancelacion")).toHaveLength(1);
    expect(await ofKind(s, "aviso_negocio_cancelacion")).toHaveLength(1);
    expect(mailsTo(turn.email).filter((m) => m.subject.startsWith("Turno cancelado"))).toHaveLength(1);
  });

  it("fuera de plazo, terminado o cancelado por el negocio: 409 con el motivo y sin cambios", async () => {
    const s = await shop({ business: { cancel_limit_hours: 72 } });
    const late = await book(s, { day: SOON });
    const res = await cancel(late.token);
    expect([res.status, res.json.error.code, res.json.reason]).toEqual([409, "ACTION_NOT_ALLOWED", "deadline_passed"]);
    expect((await view(late.token)).json.reason).toBe("deadline_passed");
    expect((await appointmentRow(late.id)).status).toBe("confirmado");

    await sql`update appointment set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
      occupied_until = now() - interval '1 hour' where id = ${late.id}`;
    expect((await cancel(late.token)).json.reason).toBe("finished");

    const other = await shop();
    const theirs = await book(other);
    await cancelAppointment(other.businessId, theirs.id, "negocio", "Se enfermó");
    expect((await cancel(theirs.token)).json.reason).toBe("cancelled");
    expect((await view(theirs.token)).json.appointment.status).toBe("cancelado_por_negocio");
    expect(mailsTo(theirs.email).at(-1)!.text).toContain("canceló tu turno");
    expect(await ofKind(other, "aviso_negocio_cancelacion")).toHaveLength(0);
  });

  it("el turno en curso cuenta como fuera de plazo, incluso con límite 0", async () => {
    const s = await shop({ business: { cancel_limit_hours: 0 } });
    const turn = await book(s);
    await sql`update appointment set starts_at = now() - interval '10 minutes', ends_at = now() + interval '50 minutes',
      occupied_until = now() + interval '50 minutes' where id = ${turn.id}`;
    expect((await view(turn.token)).json.reason).toBe("deadline_passed");
  });

  it("cancelAppointment no toca turnos de otro negocio", async () => {
    const [a, b] = [await shop(), await shop()];
    const turn = await book(b);
    await expect(cancelAppointment(a.businessId, turn.id, "negocio", null)).rejects.toMatchObject({ status: 404 });
    expect((await appointmentRow(turn.id)).status).toBe("confirmado");
  });

  it("exige Origin propio y JSON", async () => {
    const s = await shop();
    const turn = await book(s);
    for (const origin of [null, "https://otro.example"]) {
      const res = await manageCall(cancelRoute.POST, turn.token, { method: "POST", origin, body: { reason: null } });
      expect(res.status).toBe(403);
    }
    const form = await manageCall(cancelRoute.POST, turn.token, {
      method: "POST",
      headers: { "content-type": "text/plain" },
    });
    expect(form.status).toBe(415);
    expect((await cancel(turn.token, "x".repeat(201))).status).toBe(400);
    expect((await cancel(turn.token, "a\u0000b")).status).toBe(400);
    expect((await appointmentRow(turn.id)).status).toBe("confirmado");
  });
});

describe("reprogramar", () => {
  it("mueve el turno, deja vivo el link usado, revoca los demás y manda el nuevo", async () => {
    const s = await shop();
    const turn = await book(s);
    const emailed = tokenIn(mailsTo(turn.email)[0]!);
    vi.mocked(revalidateTag).mockClear();
    const later = addDays(DAY, 2);
    const res = await move(turn.token, "15:00", "any", later);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json).toMatchObject({
      appointment: { startsAt: at("15:00", later), endsAt: at("16:00", later), professionalAuto: true },
      emailSent: true,
      manageUrl: expect.stringMatching(/^\/gestion\/[A-Za-z0-9_-]{43}$/),
    });
    expect(revalidateTag).toHaveBeenCalledWith(`pagina-publica:${s.businessId}`, { expire: 0 });

    const fresh = res.json.manageUrl.replace("/gestion/", "");
    const appointment = await appointmentRow(turn.id);
    for (const token of [turn.token, fresh]) {
      expect((await view(token)).status).toBe(200);
      expect((await tokenRow(token))!.expires_at.getTime() - appointment.ends_at.getTime()).toBe(7 * 24 * HOUR);
    }
    expect((await view(emailed)).status).toBe(404);

    const changes = await sql`select * from appointment_change where appointment_id = ${turn.id}`;
    expect(changes).toHaveLength(1);
    expect(changes[0]!.changed_by).toBe("cliente");
    const mail = mailsTo(turn.email).at(-1)!;
    expect(mail.subject).toContain("cambió de horario");
    expect(mail.text).toMatch(/Antes: .*10:00/);
    expect(mail.text).toMatch(/Fecha y hora: .*15:00/);
    expect([turn.token, emailed, fresh]).not.toContain(tokenIn(mail));
    expect(mailsTo(s.staffEmail).at(-1)!.subject).toContain("Turno reprogramado");

    const reminders = await ofKind(s, "recordatorio");
    expect(reminders.map((r) => r.status).sort()).toEqual(["cancelado", "pendiente"]);
    const next = reminders.find((r) => r.status === "pendiente")!;
    expect(next.scheduled_for.getTime()).toBe(appointment.starts_at.getTime() - 24 * HOUR);
    expect(next.appointment_change_id).toBe(changes[0]!.id);
  });

  it("A, B y otra vez A: cada cambio tiene su recordatorio y sus avisos", async () => {
    const s = await shop();
    const turn = await book(s);
    expect((await move(turn.token, "15:00")).status).toBe(200);
    expect((await move(turn.token, "10:00")).status).toBe(200);
    expect((await ofKind(s, "recordatorio")).filter((r) => r.status === "pendiente")).toHaveLength(1);
    expect(await ofKind(s, "aviso_negocio_reprogramacion")).toHaveLength(2);
    expect((await ofKind(s, "reprogramacion")).map((r) => r.status)).toEqual(["enviado", "enviado"]);
  });

  it("el mismo horario responde 200 sin cambios ni emails", async () => {
    const s = await shop();
    const turn = await book(s);
    const before = (await rows(s)).length;
    const res = await move(turn.token, "10:00");
    expect(res.status).toBe(200);
    expect(res.json.manageUrl).toBe(`/gestion/${turn.token}`);
    expect(res.json.emailSent).toBe(true);
    expect((await rows(s)).length).toBe(before);
    expect(await sql`select 1 from appointment_change where appointment_id = ${turn.id}`).toHaveLength(0);
  });

  it("BE-2: si el turno cambió después de abrir el link, 409 sin tocar nada; el reintento propio sigue andando", async () => {
    const s = await shop();
    const turn = await book(s);
    const seen = at("10:00");
    // El negocio lo movió mientras la persona tenía la pantalla abierta.
    await sql`update appointment set starts_at = ${at("12:00")}, ends_at = ${at("13:00")}, occupied_until = ${at("13:00")}
      where id = ${turn.id}`;
    const before = (await rows(s)).length;
    const stale = await move(turn.token, "15:00", "any", undefined, seen);
    expect([stale.status, stale.json.error.code]).toEqual([409, "APPOINTMENT_CHANGED"]);
    expect((await appointmentRow(turn.id)).starts_at.toISOString()).toBe(new Date(at("12:00")).toISOString());
    expect((await rows(s)).length).toBe(before);
    expect(await sql`select 1 from appointment_change where appointment_id = ${turn.id}`).toHaveLength(0);

    const fresh = (await view(turn.token)).json.appointment.startsAt as string;
    expect((await move(turn.token, "15:00", "any", undefined, fresh)).status).toBe(200);
    // Red caída y reintento con el mismo cuerpo: no es un conflicto.
    const retry = await move(turn.token, "15:00", "any", undefined, fresh);
    expect(retry.status, JSON.stringify(retry.json)).toBe(200);
    expect(await sql`select 1 from appointment_change where appointment_id = ${turn.id}`).toHaveLength(1);
  });

  it("BE-2: sin `expectedStartsAt` o mal escrito, 400", async () => {
    const s = await shop();
    const turn = await book(s);
    for (const expectedStartsAt of [undefined, "mañana"]) {
      const res = await manageCall(rescheduleRoute.POST, turn.token, {
        method: "POST",
        body: { startsAt: at("15:00"), expectedStartsAt, professionalId: "any" },
      });
      expect([res.status, res.json.error.fields.expectedStartsAt]).toEqual([400, expect.any(String)]);
    }
    expect((await appointmentRow(turn.id)).starts_at.toISOString()).toBe(new Date(at("10:00")).toISOString());
  });

  it("el propio turno no ocupa: se puede correr dentro de su mismo rango", async () => {
    const s = await shop();
    const turn = await book(s);
    const free = (await slots(turn.token)).json.days[0].slots.map((slot: { startsAt: string }) => slot.startsAt);
    expect(free).toContain(at("10:00"));
    expect(free).toContain(at("10:30"));
    expect((await move(turn.token, "10:30")).status).toBe(200);
  });

  it("horario tomado: 409 con el día y el turno original intacto", async () => {
    const s = await shop();
    const turn = await book(s);
    await book(s, { time: "14:00" });
    const res = await move(turn.token, "14:00");
    expect([res.status, res.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(res.json.availability.days[0].date).toBe(DAY);
    expect((await appointmentRow(turn.id)).starts_at.toISOString()).toBe(new Date(at("10:00")).toISOString());
    expect(await ofKind(s, "reprogramacion")).toHaveLength(0);
    expect((await ofKind(s, "recordatorio")).every((r) => r.status === "pendiente")).toBe(true);
  });

  it("carrera contra una reserva por el mismo hueco: gana uno solo", async () => {
    for (let round = 0; round < 4; round += 1) {
      const s = await shop();
      const turn = await book(s);
      const [moved, booked] = await Promise.all([move(turn.token, "14:00"), bookRaw(s, { time: "14:00" })]);
      expect([moved.status === 200, booked.status === 201].filter(Boolean)).toHaveLength(1);
      const appointment = await appointmentRow(turn.id);
      if (moved.status !== 200) {
        expect(moved.json.error.code).toBe("SLOT_TAKEN");
        expect(appointment.starts_at.toISOString()).toBe(new Date(at("10:00")).toISOString());
      }
      const taken = await sql`select 1 from appointment where business_id = ${s.businessId} and starts_at = ${at("14:00")}`;
      expect(taken).toHaveLength(1);
    }
  });

  it("carrera contra la cancelación: el turno queda cancelado o movido, nunca las dos cosas a medias", async () => {
    const s = await shop();
    const turn = await book(s);
    const [moved, cancelled] = await Promise.all([move(turn.token, "14:00"), cancel(turn.token)]);
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(moved.status);
    expect((await appointmentRow(turn.id)).status).toBe("cancelado_por_cliente");
    expect((await ofKind(s, "recordatorio")).every((r) => r.status === "cancelado")).toBe(true);
  });

  it("professional_auto: con 'cualquiera' cambia de profesional y avisa a los dos; elegido a mano, no", async () => {
    const s = await shop({ professionals: ["Ana", "Beto"] });
    const [ana, beto] = s.professionals;
    for (const [professionalId, email] of [
      [ana, "ana-staff@example.com"],
      [beto, "beto-staff@example.com"],
    ]) {
      const id = randomUUID();
      const unique = `${s.slug}-${email}`;
      await sql`insert into "user" (id, name, email, email_verified) values (${id}, 'U', ${unique}, true)`;
      await sql`insert into membership (business_id, user_id, role, professional_id)
        values (${s.businessId}, ${id}, 'profesional', ${professionalId!})`;
    }
    const auto = await book(s);
    expect((await appointmentRow(auto.id)).professional_auto).toBe(true);
    await book(s, { time: "14:00", professionalId: ana });
    const res = await move(auto.token, "14:00");
    expect(res.json.appointment.professional.id).toBe(beto);
    const warned = (await ofKind(s, "aviso_negocio_reprogramacion")).map((r) => r.to_email).sort();
    expect(warned).toEqual(
      [`${s.slug}-ana-staff@example.com`, `${s.slug}-beto-staff@example.com`, s.staffEmail].sort(),
    );

    const chosen = await book(s, { time: "16:00", professionalId: ana });
    expect((await appointmentRow(chosen.id)).professional_auto).toBe(false);
    for (const choice of ["any", beto!]) {
      const rejected = await move(chosen.token, "12:00", choice);
      expect([rejected.status, rejected.json.error.fields.professionalId]).toEqual([422, expect.any(String)]);
    }
    const ids = (await slots(chosen.token)).json.days[0].slots.flatMap((x: { professionalIds: string[] }) => x.professionalIds);
    expect([...new Set(ids)]).toEqual([ana]);
    expect((await move(chosen.token, "12:00", ana)).status).toBe(200);
  });

  it("conserva duración y precio del turno aunque el servicio haya cambiado", async () => {
    const s = await shop();
    const turn = await book(s);
    await sql`update service set duration_min = 120, price_cents = 1 where id = ${s.serviceId}`;
    const res = await move(turn.token, "17:00");
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json.appointment).toMatchObject({ endsAt: at("18:00"), service: { durationMin: 60, priceCents: 900000 } });
  });

  it("mismas reglas que la reserva: grilla, anticipación y máximo por teléfono sin contar este turno", async () => {
    const s = await shop({ business: { max_future_per_phone: 2 } });
    const phone = newPhone();
    const first = await book(s, { phone });
    await book(s, { phone, time: "12:00" });
    expect((await move(first.token, "15:00")).status).toBe(200);
    expect((await move(first.token, "15:10")).json.error.code).toBe("OUTSIDE_WORKING_HOURS");
    const past = await move(first.token, "10:00", "any", addDays(DAY, -10));
    expect(past.json.error.code).toBe("OUTSIDE_BOOKING_WINDOW");
    await sql`update business set max_future_per_phone = 1 where id = ${s.businessId}`;
    expect((await move(first.token, "16:00")).json.error.code).toBe("TOO_MANY_FUTURE_APPOINTMENTS");
  });

  it("pausado, suspendido, sin publicar o sin profesional: se puede cancelar pero no reprogramar", async () => {
    const cases = [
      (s: Shop) => sql`update business set online_booking_enabled = false where id = ${s.businessId}`,
      (s: Shop) => sql`update business set published_at = null where id = ${s.businessId}`,
      (s: Shop) => sql`update subscription set status = 'suspendida' where business_id = ${s.businessId}`,
      (s: Shop) => sql`update professional set active = false where business_id = ${s.businessId}`,
      (s: Shop) => sql`update service set active = false where business_id = ${s.businessId}`,
    ];
    for (const change of cases) {
      const s = await shop();
      const turn = await book(s);
      await change(s);
      const res = await view(turn.token);
      expect([res.json.actions, res.json.reason]).toEqual([{ cancel: true, reschedule: false }, "unavailable"]);
      for (const refused of [await move(turn.token, "15:00"), await slots(turn.token)]) {
        expect([refused.status, refused.json.reason]).toEqual([409, "unavailable"]);
      }
      expect((await cancel(turn.token)).status).toBe(200);
    }
  });
});

describe("límites de tasa", () => {
  const limited = (res: Awaited<ReturnType<typeof view>>) => {
    expect([res.status, res.json.error.code]).toEqual([429, "RATE_LIMITED"]);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  };

  it("10 acciones por hora por link; la clave guardada es el hash", async () => {
    const s = await shop();
    const turn = await book(s);
    for (let i = 0; i < 10; i += 1) expect((await move(turn.token, "10:00")).status).toBe(200);
    limited(await move(turn.token, "10:00"));
    limited(await cancel(turn.token));
    expect((await view(turn.token)).status).toBe(200);
    const keys = JSON.stringify(await sql`select key from app_rate_limit`);
    expect(keys).toContain(`manage-token:${tokenHash(turn.token).toString("hex")}`);
    expect(keys).not.toContain(turn.token);
  });

  it("10 acciones por hora por turno: encadenar links nuevos se frena en la 11.ª", async () => {
    const s = await shop();
    const turn = await book(s);
    const other = await book(s, { time: "16:00" });
    const tokens = [turn.token];
    for (let i = 0; i < 10; i += 1) {
      const res = await move(tokens.at(-1)!, i % 2 === 0 ? "11:00" : "12:00");
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      tokens.push((res.json.manageUrl as string).replace("/gestion/", ""));
    }
    expect(new Set(tokens).size).toBe(11);
    // El último link no se usó nunca: lo frena el turno, no su propio cupo.
    limited(await move(tokens.at(-1)!, "13:00"));
    limited(await cancel(tokens.at(-1)!));
    expect((await appointmentRow(turn.id)).status).toBe("confirmado");
    expect((await view(tokens.at(-1)!)).status).toBe(200);
    expect((await move(other.token, "17:00")).status).toBe(200);
    const [counter] = await sql`select count from app_rate_limit where key = ${`manage-turn:${turn.id}`}`;
    expect(counter!.count).toBe(12);
    // La reserva más 10 cambios son 11 avisos: el último no sale.
    const notices = (await rows(s, turn.id)).filter((row) => row.kind.startsWith("aviso_negocio"));
    expect(notices.filter((row) => row.status === "enviado")).toHaveLength(10);
    expect(notices.filter((row) => row.status === "cancelado").map((row) => row.cancel_reason)).toEqual([
      "tope_turno",
    ]);
  });

  it("60 lecturas y 30 acciones por minuto por IP", async () => {
    const ip = "10.200.0.1";
    const headers = { "x-real-ip": ip };
    await sql`insert into app_rate_limit (key, count, window_start)
      values (${`manage-get:${ip}`}, 60, now()), (${`manage-action:${ip}`}, 30, now())`;
    const token = randomBytes(32).toString("base64url");
    limited(await manageCall(manageRoute.GET, token, { origin: null, headers }));
    limited(await manageCall(cancelRoute.POST, token, { method: "POST", headers, body: { reason: null } }));
  });
});

describe("cola de emails", () => {
  it("el encolado de los emails inmediatos tarda menos de 1 minuto (se mide)", async () => {
    const s = await shop();
    const measure = async (kinds: string[], action: () => Promise<unknown>) => {
      const started = Date.now();
      await action();
      const elapsed = Date.now() - started;
      const found = await sql`select 1 from notification where business_id = ${s.businessId}
        and kind::text in ${sql(kinds)} and status in ('pendiente', 'enviado')`;
      expect(found.length).toBeGreaterThanOrEqual(kinds.length);
      return elapsed;
    };
    let token = "";
    const times = {
      reservar: await measure(["confirmacion", "aviso_negocio_nueva"], async () => {
        token = (await book(s)).token;
      }),
      reprogramar: await measure(["reprogramacion", "aviso_negocio_reprogramacion"], () => move(token, "15:00")),
      cancelar: await measure(["cancelacion", "aviso_negocio_cancelacion"], () => cancel(token)),
    };
    process.stdout.write(`[medicion] acción -> email encolado y enviado al outbox (ms): ${JSON.stringify(times)}\n`);
    for (const ms of Object.values(times)) expect(ms).toBeLessThan(60_000);
  });

  it("el recordatorio se omite sin email, desactivado o sin antelación suficiente", async () => {
    for (const options of [
      { business: {}, email: null },
      { business: { reminder_enabled: false }, email: undefined },
      { business: { reminder_hours_before: 72 }, email: undefined },
    ]) {
      const s = await shop({ business: options.business });
      await book(s, { email: options.email, day: SOON });
      expect(await ofKind(s, "recordatorio")).toHaveLength(0);
    }
  });

  it("el recordatorio se envía a su hora con un link nuevo y una sola vez", async () => {
    const s = await shop();
    const turn = await book(s);
    const [row] = await ofKind(s, "recordatorio");
    expect(row!.scheduled_for.toISOString()).toBe(new Date(new Date(at("10:00")).getTime() - 24 * HOUR).toISOString());
    expect((await cron()).json).toEqual({ processed: 0, sent: 0, failed: 0, skipped: 0 });
    await due(s, "recordatorio");
    expect((await cron()).json).toEqual({ processed: 1, sent: 1, failed: 0, skipped: 0 });
    expect((await cron()).json.processed).toBe(0);
    const mail = mailsTo(turn.email).at(-1)!;
    expect(mail.subject).toContain("Recordatorio");
    expect((await view(tokenIn(mail))).status).toBe(200);
  });

  it("al enviar se vuelve a mirar el turno: cambiado, cancelado, pasado o desactivado no sale", async () => {
    const cases: [string, (s: Shop, id: string) => PromiseLike<unknown>][] = [
      ["turno_cambiado", (_, id) => sql`update appointment set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour', occupied_until = occupied_until + interval '1 hour' where id = ${id}`],
      ["turno_cambiado", (_, id) => sql`update appointment set status = 'cancelado_por_negocio' where id = ${id}`],
      ["recordatorio_desactivado", (s) => sql`update business set reminder_enabled = false where id = ${s.businessId}`],
    ];
    for (const [reason, change] of cases) {
      const s = await shop();
      const turn = await book(s);
      await change(s, turn.id);
      await due(s, "recordatorio");
      expect((await cron()).json).toEqual({ processed: 1, sent: 0, failed: 0, skipped: 1 });
      expect((await ofKind(s, "recordatorio"))[0]).toMatchObject({ status: "cancelado", cancel_reason: reason });
    }
  });

  it("1 envío + 3 reintentos (1, 5 y 30 min); después `fallido`, sin datos personales y sin links vivos", async () => {
    const s = await shop();
    const sent: EmailMessage[] = [];
    setEmailSender({
      send: async (message) => {
        sent.push(message);
        throw new Error(`rechazado ${message.to} ${message.text.match(/http\S+\/gestion\/\S+/)?.[0] ?? ""}`);
      },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await bookRaw(s, { email: "rebota@example.com" });
    expect([res.status, res.json.emailSent]).toEqual([201, false]);
    const row = async () => (await ofKind(s, "confirmacion"))[0]!;
    for (const [attempt, minutes] of [1, 5, 30].entries()) {
      const current = await row();
      expect([current.status, current.attempts]).toEqual(["pendiente", attempt + 1]);
      const wait = current.next_attempt_at.getTime() - Date.now();
      expect(wait).toBeGreaterThan((minutes - 0.5) * 60_000);
      expect(wait).toBeLessThanOrEqual(minutes * 60_000);
      expect((await cron()).json.processed).toBe(0);
      await due(s, "confirmacion");
      await sql`update notification set status = 'cancelado' where business_id = ${s.businessId} and kind <> 'confirmacion'`;
      expect((await cron()).json).toEqual({ processed: 1, sent: 0, failed: 1, skipped: 0 });
    }
    const final = await row();
    expect([final.status, final.attempts, final.next_attempt_at]).toEqual(["fallido", 4, null]);
    expect(final.last_error).toContain("rechazado [email]");
    expect(final.last_error).toContain("/gestion/[token]");
    expect(final.last_error).not.toContain("rebota");
    // B2: cada intento emitió su link y se revocó; el de la pantalla sigue.
    const attempts = sent.filter((m) => m.to === "rebota@example.com");
    expect(new Set(attempts.map(tokenIn)).size).toBe(4);
    for (const message of attempts) expect((await view(tokenIn(message))).status).toBe(404);
    expect((await view(res.json.manageUrl.replace("/gestion/", ""))).status).toBe(200);
    const logged = errors.mock.calls.flat().join("\n");
    expect(logged).toContain("no se pudo enviar (confirmacion");
    for (const secret of ["rebota@", ...attempts.map(tokenIn)]) expect(logged).not.toContain(secret);
  });

  it("un reintento que sale bien queda `enviado`", async () => {
    const s = await shop();
    setEmailSender({ send: async () => Promise.reject(new Error("caído")) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const turn = await book(s);
    setEmailSender(memory());
    await due(s, "confirmacion");
    expect((await cron()).json.sent).toBe(1);
    expect((await ofKind(s, "confirmacion"))[0]).toMatchObject({ status: "enviado", attempts: 2, last_error: null });
    expect((await view(tokenIn(mailsTo(turn.email)[0]!))).status).toBe(200);
  });

  it("un proveedor que no responde no traba la reserva, y el link enviado no se revoca", async () => {
    const s = await shop();
    const sent: EmailMessage[] = [];
    setEmailSender({ send: (message) => (sent.push(message), new Promise<void>(() => {})) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const started = Date.now();
    const res = await bookRaw(s, { email: "lento@example.com" });
    expect(Date.now() - started).toBeLessThan(9000);
    expect([res.status, res.json.emailSent]).toEqual([201, false]);
    expect((await view(tokenIn(sent.find((m) => m.to === "lento@example.com")!))).status).toBe(200);
  });

  it("tope de 10 emails al cliente por dirección y negocio en 24 h; los avisos no cuentan", async () => {
    const s = await shop();
    const email = newClientEmail();
    await sql`insert into notification (business_id, kind, to_email, status, scheduled_for, sent_at, dedupe_key)
      select ${s.businessId}, 'cancelacion', ${email.toUpperCase()}, 'enviado', now(), now() - interval '1 hour', ${s.slug} || i
      from generate_series(1, 9) i`;
    await book(s, { email });
    expect(mailsTo(email)).toHaveLength(1);
    const second = await bookRaw(s, { email, time: "12:00" });
    expect([second.status, second.json.emailSent]).toEqual([201, false]);
    expect(mailsTo(email)).toHaveLength(1);
    const capped = (await ofKind(s, "confirmacion")).filter((r) => r.status === "cancelado");
    expect(capped.map((r) => r.cancel_reason)).toEqual(["tope_destinatario"]);
    expect(mailsTo(s.staffEmail)).toHaveLength(2);
    await sql`update notification set sent_at = now() - interval '25 hours' where business_id = ${s.businessId} and status = 'enviado'`;
    await book(s, { email, time: "14:00" });
    expect(mailsTo(email)).toHaveLength(2);
  });

  it("tope de 10 avisos al negocio por turno en 24 h, también con envíos simultáneos", async () => {
    const s = await shop();
    const turn = await book(s);
    // Con el de la reserva son 9 enviados.
    await sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, sent_at, dedupe_key)
      select ${s.businessId}, ${turn.id}, 'aviso_negocio_reprogramacion', ${s.staffEmail}, 'enviado', now(), now() - interval '1 hour', ${turn.id} || ':sent:' || i
      from generate_series(1, 8) i`;
    const queue = async (tag: string) =>
      (
        await sql<{ id: string }[]>`
          insert into notification (business_id, appointment_id, kind, to_email, scheduled_for, next_attempt_at, dedupe_key)
          select ${s.businessId}, ${turn.id}, 'aviso_negocio_nueva', ${tag} || i || '@example.com', now(), now() - interval '1 second', ${turn.id} || ${tag} || i
          from generate_series(1, 3) i returning id`
      ).map((row) => row.id);
    const outcome = async (tag: string) =>
      (await rows(s))
        .filter((row) => row.to_email.startsWith(tag))
        .map((row) => `${row.status}:${row.cancel_reason}`)
        .sort();

    await deliverNow(await queue("ahora"));
    expect(await outcome("ahora")).toEqual(["cancelado:tope_turno", "cancelado:tope_turno", "enviado:null"]);
    await queue("cron");
    expect((await cron()).json).toEqual({ processed: 3, sent: 0, failed: 0, skipped: 3 });
    // El tope es de avisos al negocio: el email al cliente sale igual.
    await due(s, "recordatorio");
    expect((await cron()).json.sent).toBe(1);
    // Otro turno tiene su propio cupo, y a las 24 h vuelve a haber lugar.
    const other = await book(s, { time: "12:00" });
    expect((await rows(s, other.id)).find((row) => row.kind === "aviso_negocio_nueva")!.status).toBe("enviado");
    await sql`update notification set sent_at = now() - interval '25 hours' where business_id = ${s.businessId} and status = 'enviado'`;
    await queue("despues");
    expect((await cron()).json.sent).toBe(3);
  });

  it("un aviso que falla no gasta lugar en el tope", async () => {
    const s = await shop();
    const turn = await book(s, { email: null });
    // Con el de la reserva son 9 enviados: queda un solo lugar.
    await sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, sent_at, dedupe_key)
      select ${s.businessId}, ${turn.id}, 'aviso_negocio_reprogramacion', ${s.staffEmail}, 'enviado', now(), now(), ${turn.id} || ':sent:' || i
      from generate_series(1, 8) i`;
    await sql`insert into notification (business_id, appointment_id, kind, to_email, scheduled_for, next_attempt_at, dedupe_key)
      select ${s.businessId}, ${turn.id}, 'aviso_negocio_nueva', ${s.staffEmail}, now(), now() - interval '1 second', ${turn.id} || ':new:' || i
      from generate_series(1, 2) i`;
    let calls = 0;
    setEmailSender({
      send: async () => {
        if (++calls === 1) throw new Error("caído");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await cron()).json).toEqual({ processed: 2, sent: 1, failed: 1, skipped: 0 });
  });

  it("dos crons en paralelo (y el envío inmediato) no duplican ningún email", async () => {
    const s = await shop();
    const turn = await book(s);
    const appointment = await appointmentRow(turn.id);
    await sql`insert into notification (business_id, appointment_id, kind, to_email, scheduled_for, next_attempt_at, dedupe_key)
      select ${s.businessId}, ${turn.id}, 'confirmacion', ${s.slug} || i || '@example.com', now(), ${appointment.created_at}, ${turn.id} || ':' || i
      from generate_series(1, 60) i`;
    const slow = memory();
    setEmailSender({
      send: async (message) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await slow.send(message);
      },
    });
    const [a, b] = await Promise.all([cron(), cron()]);
    expect(a.json.sent + b.json.sent).toBe(60);
    expect(new Set(slow.sent.map((m) => m.to)).size).toBe(60);
    expect(slow.sent).toHaveLength(60);
  });

  it("el cron exige el secreto", async () => {
    for (const auth of ["", "Bearer otro", `${process.env.CRON_SECRET}`]) expect((await cron(auth)).status).toBe(401);
  });

  it("los 7 emails llevan HTML y texto, el negocio, el pie y el remitente", async () => {
    const s = await shop({ business: { logo_url: "/media/logo.webp", brand_color: "#1d4ed8", brand_strong: "#1d4ed8" } });
    const turn = await book(s);
    await due(s, "recordatorio");
    await cron();
    await move(turn.token, "15:00");
    await cancel(turn.token);
    const all = [...mailsTo(turn.email), ...mailsTo(s.staffEmail)];
    expect(all).toHaveLength(7);
    expect(new Set(all.map((m) => m.subject.split(",")[0])).size).toBe(7);
    for (const mail of all) {
      expect(mail.fromName).toBe(`Negocio ${s.slug} por BENi`);
      expect(mail.html).toContain(`Negocio ${s.slug}`);
      expect(mail.html).toContain(`${ORIGIN}/media/logo.webp`);
      expect(mail.html).toContain("#1d4ed8");
      for (const part of [mail.html, mail.text]) {
        expect(part).toContain("Enviado por BENi");
        expect(part).toContain("hora de Argentina");
      }
    }
    expect(mailsTo(turn.email).every((m) => m.replyTo === s.staffEmail)).toBe(true);
  });
});

describe("respuesta de la reserva", () => {
  it("el honeypot devuelve un link falso con la misma forma, que no sirve", async () => {
    const s = await shop();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await call(appointmentsRoute.POST, {
      method: "POST",
      origin: null,
      headers: { "x-real-ip": newIp() },
      params: { slug: s.slug },
      body: {
        serviceId: s.serviceId,
        professionalId: "any",
        startsAt: at("10:00"),
        client: { name: "Robot", phone: newPhone() },
        acceptPrivacy: true,
        website: "http://spam.example",
      },
    });
    expect(res.status).toBe(201);
    expect(res.json.manageUrl).toMatch(/^\/gestion\/[A-Za-z0-9_-]{43}$/);
    expect((await view(res.json.manageUrl.replace("/gestion/", ""))).status).toBe(404);
  });
});
