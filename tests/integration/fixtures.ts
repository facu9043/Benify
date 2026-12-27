import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import * as businessRoute from "@/app/api/v1/panel/business/route";
import * as professionalsRoute from "@/app/api/v1/panel/professionals/route";
import * as inviteRoute from "@/app/api/v1/panel/professionals/[id]/invite/route";
import * as acceptRoute from "@/app/api/v1/invitations/[token]/accept/route";
import * as servicesRoute from "@/app/api/v1/panel/services/route";
import * as timeOffRoute from "@/app/api/v1/panel/time-off/route";
import type { Sql } from "../db/helpers";
import { call, createSessionUser, outbox, resetLimits } from "./helpers";

export const newSlug = () => `be-${randomBytes(6).toString("hex")}`;

export async function createOwner(sql: Sql, name = "Dueña de Prueba") {
  const user = await createSessionUser(sql, name);
  const slug = newSlug();
  const created = await call(businessRoute.POST, {
    method: "POST",
    cookie: user.cookie,
    body: { name: `Negocio ${slug}`, slug, category: "barberia", phone: "11 5555-0000" },
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  return { ...user, businessId: created.json.id as string, slug };
}

/** Negocio con un profesional adicional, un servicio y un bloqueo. */
export async function createPopulated(sql: Sql) {
  const owner = await createOwner(sql);
  const { cookie } = owner;
  const pro = await call(professionalsRoute.POST, { method: "POST", cookie, body: { displayName: "Segundo" } });
  const service = await call(servicesRoute.POST, {
    method: "POST",
    cookie,
    body: { name: "Corte", durationMin: 30, priceCents: 800000, professionalIds: [pro.json.id] },
  });
  const block = await call(timeOffRoute.POST, {
    method: "POST",
    cookie,
    body: { professionalId: pro.json.id, allDay: true, date: "2027-01-04", kind: "vacaciones" },
  });
  expect([pro.status, service.status, block.status]).toEqual([201, 201, 201]);
  return {
    ...owner,
    professionalId: pro.json.id as string,
    serviceId: service.json.id as string,
    timeOffId: block.json.id as string,
  };
}

/** Suma al negocio un cliente, un turno cargado a mano y un email fallido. */
export async function withTurn<T extends { businessId: string; professionalId: string; serviceId: string }>(sql: Sql, owner: T) {
  const pro = { json: { id: owner.professionalId } };
  const service = { json: { id: owner.serviceId } };
  const [client] = await sql<{ id: string }[]>`
    insert into client (business_id, name, phone_e164)
    values (${owner.businessId}, 'Cliente Ajeno', '+5491155551111') returning id`;
  const [appointment] = await sql<{ id: string }[]>`
    insert into appointment (business_id, client_id, client_name, client_email, professional_id, service_id,
      starts_at, ends_at, occupied_until, duration_min, price_cents, source)
    values (${owner.businessId}, ${client!.id}, 'Cliente Ajeno', 'ajeno@example.com', ${pro.json.id}, ${service.json.id},
      '2027-01-06T10:00:00-03:00', '2027-01-06T10:30:00-03:00', '2027-01-06T10:30:00-03:00', 30, 800000, 'manual') returning id`;
  const [notification] = await sql<{ id: string }[]>`
    insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, dedupe_key)
    values (${owner.businessId}, ${appointment!.id}, 'confirmacion', 'ajeno@example.com', 'fallido', now(), ${`fx:${appointment!.id}`}) returning id`;
  return { ...owner, clientId: client!.id, appointmentId: appointment!.id, notificationId: notification!.id };
}

export async function invite(owner: { cookie: string }, professionalId: string, email: string) {
  const sent = await call(inviteRoute.POST, {
    method: "POST",
    cookie: owner.cookie,
    body: { email },
    params: { id: professionalId },
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(201);
  const mail = outbox().filter((m) => m.to === email).at(-1)!;
  return mail.text.match(/\/invitacion\/([A-Za-z0-9_-]+)/)![1]!;
}

export const accept = (token: string, cookie: string) =>
  call(acceptRoute.POST, { method: "POST", cookie, params: { token } });

/** Usuario con rol profesional en el negocio, vinculado a `professionalId`. */
export async function createStaff(sql: Sql, owner: { cookie: string }, professionalId: string) {
  const user = await createSessionUser(sql, "Empleado de Prueba");
  await resetLimits(sql);
  const token = await invite(owner, professionalId, user.email);
  expect((await accept(token, user.cookie)).status).toBe(200);
  return user;
}

/** Foto de todo lo del negocio, para comprobar que un pedido ajeno no cambió nada. */
export async function snapshot(sql: Sql, businessId: string) {
  const tables = ["professional", "service", "service_professional", "weekly_schedule", "time_off", "membership", "invitation", "client", "appointment", "notification", "owner_notification"];
  const rows: Record<string, unknown> = {
    business: await sql`select * from business where id = ${businessId}`,
  };
  for (const table of tables) {
    rows[table] = await sql`select * from ${sql(table)} t where business_id = ${businessId} order by t::text`;
  }
  return rows;
}
