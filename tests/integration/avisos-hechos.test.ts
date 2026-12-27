import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as cronRoute from "@/app/api/cron/notifications/route";
import * as cancelByLinkRoute from "@/app/api/v1/manage/[token]/cancel/route";
import * as rescheduleRoute from "@/app/api/v1/manage/[token]/reschedule/route";
import * as attendanceRoute from "@/app/api/v1/panel/appointments/[id]/attendance/route";
import * as cancelRoute from "@/app/api/v1/panel/appointments/[id]/cancel/route";
import * as moveRoute from "@/app/api/v1/panel/appointments/[id]/move/route";
import * as detailRoute from "@/app/api/v1/panel/appointments/[id]/route";
import * as createRoute from "@/app/api/v1/panel/appointments/route";
import * as anonymizeRoute from "@/app/api/v1/panel/clients/[id]/anonymize/route";
import * as resendRoute from "@/app/api/v1/panel/notifications/[id]/resend/route";
import * as readRoute from "@/app/api/v1/panel/notifications/read/route";
import * as listRoute from "@/app/api/v1/panel/notifications/route";
import * as publicBookingRoute from "@/app/api/v1/public/[slug]/appointments/route";
import type { OwnerNotificationDto, OwnerNotificationKind } from "@/contracts/owner-notifications";
import { addDays, dayInZone } from "@/domain/time";
import { emailSender, MemoryEmailSender, setEmailSender, type EmailSender } from "@/server/email";
import { purgeRetention } from "@/server/maintenance";
import { failureCode, openSql, type Sql } from "../db/helpers";
import { accept, createOwner, createStaff, invite } from "./fixtures";
import { call, ensurePlan, resetLimits } from "./helpers";

/** DIR-16 / D-79: avisos por hechos del negocio (contrato "A bis"). */

const ZONE = "America/Argentina/Buenos_Aires";
const DAY = addDays(dayInZone(new Date(), ZONE), 3);
const at = (time: string) => `${DAY}T${time}:00.000-03:00`;

let sql: Sql;
let original: EmailSender;
let counter = 0;
const newIp = () => `10.7.${(++counter >> 8) & 255}.${counter & 255}`;
const newPhone = () => `11 4400-${String(++counter).padStart(4, "0")}`;

const failingSender: EmailSender = {
  send: async () => {
    throw new Error("proveedor caído");
  },
};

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
  await sql`update notification set status = 'cancelado', next_attempt_at = null where status = 'pendiente'`;
  setEmailSender(new MemoryEmailSender());
});
afterEach(() => {
  setEmailSender(original);
  vi.restoreAllMocks();
});

async function addPro(businessId: string, name: string, serviceId: string) {
  const [pro] = await sql<{ id: string }[]>`
    insert into professional (business_id, display_name, sort_order) values (${businessId}, ${name}, ${++counter}) returning id`;
  for (let weekday = 0; weekday < 7; weekday += 1) {
    await sql`insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
      values (${businessId}, ${pro!.id}, ${weekday}, '09:00', '18:00')`;
  }
  await sql`insert into service_professional (business_id, service_id, professional_id)
    values (${businessId}, ${serviceId}, ${pro!.id})`;
  return pro!.id;
}

async function world() {
  const owner = await createOwner(sql);
  await sql`update business set published_at = now(), buffer_min = 0, min_advance_min = 0, slot_interval_min = 30,
    contact_email = ${`neg-${owner.slug}@example.com`} where id = ${owner.businessId}`;
  const [svc] = await sql<{ id: string }[]>`
    insert into service (business_id, name, duration_min, price_cents)
    values (${owner.businessId}, 'Corte', 60, 900000) returning id`;
  const ana = await addPro(owner.businessId, "Ana", svc!.id);
  setEmailSender(new MemoryEmailSender());
  return { ...owner, serviceId: svc!.id, ana };
}
type World = Awaited<ReturnType<typeof world>>;

interface Booking {
  name?: string;
  phone?: string;
  email?: string | null;
  website?: string;
}

async function book(w: World, time: string, options: Booking = {}) {
  const body = {
    serviceId: w.serviceId,
    professionalId: w.ana,
    startsAt: at(time),
    client: { name: options.name ?? "Lucía Gómez", phone: options.phone ?? newPhone(), email: options.email ?? null },
    acceptPrivacy: true,
    website: options.website ?? "",
  };
  const res = await call(publicBookingRoute.POST, {
    method: "POST",
    origin: null,
    headers: { "x-real-ip": newIp() },
    params: { slug: w.slug },
    body,
  });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return {
    body,
    id: res.json.appointmentId as string,
    token: String(res.json.manageUrl ?? "").replace("/gestion/", ""),
  };
}

const byLink = (handler: Parameters<typeof call>[0], token: string, body: unknown) =>
  call(handler, { method: "POST", body, params: { token }, headers: { "x-real-ip": newIp() } });
const cancelLink = (token: string) => byLink(cancelByLinkRoute.POST, token, { reason: "No llego" });
const notices = async (w: { cookie: string }) => {
  const res = await call(listRoute.GET, { cookie: w.cookie, path: "/api/v1/panel/notifications" });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json as { items: OwnerNotificationDto[]; unread: number; unreadByKind: Record<OwnerNotificationKind, number> };
};
const stored = (businessId: string) =>
  sql`select * from owner_notification where business_id = ${businessId} order by created_at, id`;
const kindsOf = async (businessId: string) => (await stored(businessId)).map((r) => r.kind);

/** Corre el cron de emails hasta agotar los reintentos. */
async function exhaust(businessId: string) {
  for (let i = 0; i < 5; i += 1) {
    await sql`update notification set next_attempt_at = now() - interval '1 second'
      where business_id = ${businessId} and status = 'pendiente' and kind <> 'recordatorio'`;
    const res = await call(cronRoute.POST, {
      method: "POST",
      origin: null,
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(res.status).toBe(200);
  }
}
const emailRow = async (appointmentId: string, kind: string) =>
  (await sql<{ id: string; status: string }[]>`
    select id, status from notification where appointment_id = ${appointmentId} and kind = ${kind}::notification_kind`)[0]!;
const versionOf = async (w: World, id: string) =>
  (await call(detailRoute.GET, { cookie: w.cookie, params: { id } })).json.version as string;

describe("un aviso por cada hecho", () => {
  it("turno_reservado: el turno viene resuelto; reintentar la reserva no suma otro y el honeypot ninguno", async () => {
    const w = await world();
    const turn = await book(w, "10:00", { name: "Lucía Gómez" });
    const again = await call(publicBookingRoute.POST, {
      method: "POST",
      origin: null,
      headers: { "x-real-ip": newIp() },
      params: { slug: w.slug },
      body: turn.body,
    });
    expect([again.status, again.json.appointmentId]).toEqual([201, turn.id]);
    await book(w, "12:00", { website: "soy un robot" });

    const list = await notices(w);
    expect(list.items).toEqual([
      {
        id: expect.any(String),
        kind: "turno_reservado",
        data: {},
        createdAt: expect.stringMatching(/-03:00$/),
        readAt: null,
        appointment: {
          id: turn.id,
          startsAt: expect.stringContaining(`${DAY}T10:00`),
          clientName: "Lucía Gómez",
          serviceName: "Corte",
          professionalName: "Ana",
          status: "confirmado",
        },
        professional: null,
      },
    ]);
    expect([list.unread, list.unreadByKind.turno_reservado, list.unreadByKind.email_no_enviado]).toEqual([1, 1, 0]);
    expect((await stored(w.businessId))[0]!.source_key).toBe(`appt:${turn.id}:creado`);
  });

  it("turno_cancelado_cliente: uno solo aunque el link se use dos veces", async () => {
    const w = await world();
    const turn = await book(w, "10:00");
    expect((await cancelLink(turn.token)).status).toBe(200);
    await cancelLink(turn.token);
    expect(await kindsOf(w.businessId)).toEqual(["turno_reservado", "turno_cancelado_cliente"]);
    const [item] = (await notices(w)).items;
    expect([item!.kind, item!.appointment!.status]).toEqual(["turno_cancelado_cliente", "cancelado_por_cliente"]);
  });

  it("turno_reprogramado_cliente: uno por cambio, también al volver a un horario anterior", async () => {
    const w = await world();
    const turn = await book(w, "10:00");
    let token = turn.token;
    for (const [from, to] of [["10:00", "12:00"], ["12:00", "10:00"], ["10:00", "12:00"]] as const) {
      const body = { startsAt: at(to), expectedStartsAt: at(from), professionalId: w.ana };
      const res = await byLink(rescheduleRoute.POST, token, body);
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      token = String(res.json.manageUrl).replace("/gestion/", "");
      // El mismo pedido otra vez (red caída) no cambia ni avisa.
      expect((await byLink(rescheduleRoute.POST, token, body)).status).toBe(200);
    }
    expect(await kindsOf(w.businessId)).toEqual([
      "turno_reservado",
      "turno_reprogramado_cliente",
      "turno_reprogramado_cliente",
      "turno_reprogramado_cliente",
    ]);
    const [item] = (await notices(w)).items;
    expect(item!.appointment!.startsAt).toContain(`${DAY}T12:00`);
  });

  it("email_no_enviado: recién al agotar los reintentos, solo por emails al cliente, y sin duplicar", async () => {
    const w = await world();
    setEmailSender(failingSender);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const turn = await book(w, "10:00", { email: `cli-${randomUUID()}@example.com` });
    expect(await kindsOf(w.businessId)).toEqual(["turno_reservado"]);
    await exhaust(w.businessId);
    await exhaust(w.businessId);
    expect((await emailRow(turn.id, "confirmacion")).status).toBe("fallido");
    expect((await emailRow(turn.id, "aviso_negocio_nueva")).status).toBe("fallido");
    expect(await kindsOf(w.businessId)).toEqual(["turno_reservado", "email_no_enviado"]);

    // Reenviar y volver a fallar es el mismo email: no suma otro aviso.
    const { id } = await emailRow(turn.id, "confirmacion");
    const resent = await call(resendRoute.POST, {
      method: "POST",
      cookie: w.cookie,
      params: { id },
      body: { version: await versionOf(w, turn.id) },
    });
    expect(resent.status, JSON.stringify(resent.json)).toBe(200);
    await exhaust(w.businessId);
    expect((await emailRow(turn.id, "confirmacion")).status).toBe("fallido");
    expect(await kindsOf(w.businessId)).toEqual(["turno_reservado", "email_no_enviado"]);
    const [item] = (await notices(w)).items;
    expect(item!.appointment!.id).toBe(turn.id);
  });

  it("email_no_enviado: también cuando la fila quedó arrendada después del último intento", async () => {
    const w = await world();
    const turn = await book(w, "10:00", { email: `cli-${randomUUID()}@example.com` });
    await sql`update notification set status = 'pendiente', attempts = 4, sent_at = null
      where appointment_id = ${turn.id} and kind = 'confirmacion'`;
    await exhaust(w.businessId);
    expect(await kindsOf(w.businessId)).toEqual(["turno_reservado", "email_no_enviado"]);
  });

  it("profesional_se_unio: con el nombre del profesional; aceptar otra vez no suma", async () => {
    const w = await world();
    const user = await createStaff(sql, w, w.ana);
    const list = await notices(w);
    expect(list.items).toMatchObject([
      { kind: "profesional_se_unio", data: {}, appointment: null, professional: { id: w.ana, name: "Ana" } },
    ]);
    const [member] = await sql`select id from membership where business_id = ${w.businessId} and user_id = ${user.id}`;
    expect((await stored(w.businessId))[0]!.source_key).toBe(`prof:${member!.id}:alta`);
  });

  it("lo que hace el dueño o su equipo desde el panel no genera avisos", async () => {
    const w = await world();
    const create = async (time: string) => {
      const res = await call(createRoute.POST, {
        method: "POST",
        cookie: w.cookie,
        body: {
          client: { name: "Martín Pérez", phone: newPhone(), email: `cli-${randomUUID()}@example.com` },
          serviceId: w.serviceId,
          professionalId: w.ana,
          startsAt: at(time),
        },
      });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      return res.json.appointment as { id: string; version: string };
    };
    const first = await create("10:00");
    const second = await create("13:00");
    const post = (handler: Parameters<typeof call>[0], id: string, body: unknown) =>
      call(handler, { method: "POST", cookie: w.cookie, params: { id }, body });
    const moved = await post(moveRoute.POST, first.id, { version: first.version, startsAt: at("11:00"), professionalId: w.ana });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect((await post(cancelRoute.POST, second.id, { version: second.version, reason: null })).status).toBe(200);
    await sql`update appointment set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
      occupied_until = now() - interval '1 hour' where id = ${first.id}`;
    const marked = await post(attendanceRoute.POST, first.id, { version: await versionOf(w, first.id), value: "asistio" });
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    expect(await stored(w.businessId)).toHaveLength(0);
  });
});

describe("el aviso nunca hace fallar el hecho (D-79)", () => {
  /** Rompe todo insert de avisos de este negocio mientras corre `work`. */
  async function broken(businessId: string, work: () => Promise<void>) {
    await sql.unsafe(`create function falla_aviso() returns trigger language plpgsql as
      $$ begin raise exception 'falla de prueba'; end $$`);
    await sql.unsafe(`create trigger falla_aviso before insert on owner_notification for each row
      when (new.business_id = '${businessId}') execute function falla_aviso()`);
    try {
      await work();
    } finally {
      await sql.unsafe("drop trigger falla_aviso on owner_notification");
      await sql.unsafe("drop function falla_aviso()");
    }
  }

  it("reservar, reprogramar, cancelar, agotar un email y aceptar una invitación se guardan igual", async () => {
    const w = await world();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const email = `cli-${randomUUID()}@example.com`;
    const phone = newPhone();
    await broken(w.businessId, async () => {
      setEmailSender(failingSender);
      const turn = await book(w, "10:00", { name: "Nombre Irrepetible", phone, email });
      const [saved] = await sql`select status from appointment where id = ${turn.id}`;
      expect(saved!.status).toBe("confirmado");
      expect(await sql`select 1 from notification where appointment_id = ${turn.id}`).not.toHaveLength(0);
      expect(await sql`select 1 from manage_token where appointment_id = ${turn.id}`).not.toHaveLength(0);
      await exhaust(w.businessId);
      expect((await emailRow(turn.id, "confirmacion")).status).toBe("fallido");

      setEmailSender(new MemoryEmailSender());
      const moved = await byLink(rescheduleRoute.POST, turn.token, {
        startsAt: at("12:00"),
        expectedStartsAt: at("10:00"),
        professionalId: w.ana,
      });
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      expect((await cancelLink(String(moved.json.manageUrl).replace("/gestion/", ""))).status).toBe(200);
      expect((await sql`select status from appointment where id = ${turn.id}`)[0]!.status).toBe("cancelado_por_cliente");

      const user = await createStaff(sql, w, w.ana);
      expect(await sql`select 1 from membership where user_id = ${user.id}`).toHaveLength(1);
    });
    expect(await stored(w.businessId)).toHaveLength(0);
    const lines = logged.mock.calls.map((args) => args.join(" ")).filter((line) => line.startsWith("[avisos]"));
    expect(lines.map((line) => line.split("(")[1]!.split(")")[0])).toEqual([
      "turno_reservado",
      "email_no_enviado",
      "turno_reprogramado_cliente",
      "turno_cancelado_cliente",
      "profesional_se_unio",
    ]);
    for (const secret of ["Irrepetible", email, phone.replace(/\D/g, "")]) expect(lines.join("\n")).not.toContain(secret);
  });

  it("aceptar dos veces la misma invitación no duplica", async () => {
    const w = await world();
    const user = await createStaff(sql, w, w.ana);
    const other = await addPro(w.businessId, "Beto", w.serviceId);
    await resetLimits(sql);
    const token = await invite(w, other, `otra-${randomUUID()}@example.com`);
    expect((await accept(token, user.cookie)).status).not.toBe(200);
    expect(await kindsOf(w.businessId)).toEqual(["profesional_se_unio"]);
  });
});

describe("privacidad, aislamiento y retención", () => {
  it("el aviso no guarda datos del cliente; el nombre se resuelve y desaparece al borrar sus datos", async () => {
    const w = await world();
    const tag = `Zuleika ${randomUUID().slice(0, 8)}`;
    const email = `cli-${randomUUID()}@example.com`;
    const phone = newPhone();
    const digits = phone.replace(/\D/g, "");
    const turn = await book(w, "10:00", { name: tag, phone, email });
    expect((await cancelLink(turn.token)).status).toBe(200);

    const table = async () => JSON.stringify(await stored(w.businessId));
    for (const secret of [tag, email, digits]) expect(await table()).not.toContain(secret);
    const before = JSON.stringify(await notices(w));
    expect(before).toContain(tag);
    for (const secret of [email, digits]) expect(before).not.toContain(secret);

    const [appointment] = await sql`select client_id from appointment where id = ${turn.id}`;
    const removed = await call(anonymizeRoute.POST, {
      method: "POST",
      cookie: w.cookie,
      params: { id: appointment!.client_id },
      body: { confirm: true },
    });
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    const after = await notices(w);
    expect(after.items.map((item) => item.appointment!.clientName)).toEqual(["Cliente eliminado", "Cliente eliminado"]);
    expect(JSON.stringify(after)).not.toContain(tag);
    expect(await table()).not.toContain(tag);
  });

  it("si el turno ya no existe, el aviso sigue con appointment null", async () => {
    const w = await world();
    const turn = await book(w, "10:00");
    for (const table of ["notification", "manage_token", "appointment_change"]) {
      await sql.unsafe(`delete from ${table} where appointment_id = $1`, [turn.id]);
    }
    await sql`delete from appointment where id = ${turn.id}`;
    const list = await notices(w);
    expect(list.items).toMatchObject([{ kind: "turno_reservado", appointment: null }]);
    expect((await stored(w.businessId))[0]!.business_id).toBe(w.businessId);
  });

  it("cada negocio ve solo lo suyo y la base no deja apuntar a un turno o profesional ajeno", async () => {
    const a = await world();
    const b = await world();
    const turnA = await book(a, "10:00", { name: "Cliente De A" });
    const turnB = await book(b, "10:00", { name: "Cliente De B" });
    const [mine, theirs] = [await notices(a), await notices(b)];
    expect(mine.items.map((i) => i.appointment!.id)).toEqual([turnA.id]);
    expect(theirs.items.map((i) => i.appointment!.id)).toEqual([turnB.id]);
    expect(JSON.stringify(mine)).not.toContain("Cliente De B");
    await call(readRoute.POST, { method: "POST", cookie: a.cookie, body: { ids: [theirs.items[0]!.id] } });
    expect((await notices(b)).unread).toBe(1);

    for (const [column, value] of [["appointment_id", turnB.id], ["professional_id", b.ana]] as const) {
      const insert = sql.unsafe(
        `insert into owner_notification (business_id, kind, source_key, ${column})
         values ($1, 'turno_reservado', $2, $3)`,
        [a.businessId, randomUUID(), value],
      );
      expect(await failureCode(insert), column).toBe("23503");
    }
  });

  it("los avisos de turnos también se borran a los 6 meses", async () => {
    const w = await world();
    await book(w, "10:00");
    await sql`update owner_notification set created_at = now() - interval '6 months' - interval '1 day'
      where business_id = ${w.businessId}`;
    await book(w, "12:00");
    await purgeRetention();
    expect(await stored(w.businessId)).toHaveLength(1);
  });
});
