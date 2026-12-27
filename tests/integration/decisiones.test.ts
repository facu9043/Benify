import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as business from "@/app/api/v1/panel/business/route";
import * as me from "@/app/api/v1/panel/me/route";
import * as timeOffItem from "@/app/api/v1/panel/time-off/[id]/route";
import * as timeOff from "@/app/api/v1/panel/time-off/route";
import * as appointments from "@/app/api/v1/public/[slug]/appointments/route";
import { openSql, type Sql } from "../db/helpers";
import { createOwner, createPopulated, createStaff, newSlug } from "./fixtures";
import { call, createSessionUser, ensurePlan, resetLimits } from "./helpers";

let sql: Sql;

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
});
afterAll(() => sql.end());
beforeEach(() => resetLimits(sql));

const create = (cookie: string, extra: Record<string, unknown> = {}) =>
  call(business.POST, {
    method: "POST",
    cookie,
    body: { name: "Otro negocio", slug: newSlug(), category: "unas", phone: "11 5555-0000", ...extra },
  });
const setStatus = (businessId: string, status: string) =>
  sql`update subscription set status = ${status} where business_id = ${businessId}`;
const canCreate = async (cookie: string) => (await call(me.GET, { cookie })).json.canCreateBusiness;

describe("DIR-01: dueño con un negocio suspendido", () => {
  it.each(["prueba", "activa"])("con su negocio en estado %s puede crear otro", async (status) => {
    const owner = await createOwner(sql);
    await setStatus(owner.businessId, status);
    expect(await canCreate(owner.cookie)).toBe(true);
    expect((await create(owner.cookie)).status).toBe(201);
  });

  it("suspendido: 403 OWNER_SUSPENDED y no se crea nada", async () => {
    const owner = await createOwner(sql);
    await setStatus(owner.businessId, "suspendida");
    expect(await canCreate(owner.cookie)).toBe(false);
    const response = await create(owner.cookie);
    expect(response.status).toBe(403);
    expect(response.json.error).toEqual({
      code: "OWNER_SUSPENDED",
      message: "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.",
    });
    expect(await sql`select 1 from membership where user_id = ${owner.id}`).toHaveLength(1);
  });

  it("con dos negocios alcanza con que uno esté suspendido, aunque el activo sea el otro", async () => {
    const owner = await createOwner(sql);
    expect((await create(owner.cookie)).status).toBe(201);
    await setStatus(owner.businessId, "suspendida");
    expect((await create(owner.cookie)).json.error.code).toBe("OWNER_SUSPENDED");
  });

  it("el profesional de un negocio suspendido sí puede crear el suyo", async () => {
    const owner = await createPopulated(sql);
    const staff = await createStaff(sql, owner, owner.professionalId);
    await setStatus(owner.businessId, "suspendida");
    await resetLimits(sql);
    expect(await canCreate(staff.cookie)).toBe(true);
    expect((await create(staff.cookie)).status).toBe(201);
  });

  it("sin negocios se puede crear", async () => {
    expect(await canCreate((await createSessionUser(sql)).cookie)).toBe(true);
  });
});

describe("DIR-02: quién puede quitar un bloqueo", () => {
  it("el profesional solo los que cargó él; el dueño todos, también los viejos sin autor", async () => {
    const owner = await createPopulated(sql);
    const staff = await createStaff(sql, owner, owner.professionalId);
    await resetLimits(sql);
    const add = (cookie: string, date: string) =>
      call(timeOff.POST, {
        method: "POST",
        cookie,
        body: { professionalId: owner.professionalId, allDay: true, date, kind: "bloqueo" },
      });
    const list = async (cookie: string) => {
      const response = await call(timeOff.GET, { cookie, path: "/api/v1/panel/time-off?from=2031-01-01&to=2031-01-31" });
      return Object.fromEntries(response.json.map((t: { id: string; canDelete: boolean }) => [t.id, t.canDelete]));
    };
    const remove = (cookie: string, id: string) =>
      call(timeOffItem.DELETE, { method: "DELETE", cookie, params: { id } });

    const mine = await add(staff.cookie, "2031-01-02");
    const theirs = await add(owner.cookie, "2031-01-03");
    expect([mine.status, mine.json.canDelete, theirs.status, theirs.json.canDelete]).toEqual([201, true, 201, true]);
    const [old] = await sql<{ id: string }[]>`
      insert into time_off (business_id, professional_id, starts_at, ends_at, kind)
      values (${owner.businessId}, ${owner.professionalId}, '2031-01-04T03:00:00Z', '2031-01-05T03:00:00Z', 'bloqueo')
      returning id`;
    const authors = await sql`
      select id, created_by from time_off where id in ${sql([mine.json.id, theirs.json.id, old!.id])}`;
    expect(Object.fromEntries(authors.map((r) => [r.id, r.created_by]))).toEqual({
      [mine.json.id]: staff.id,
      [theirs.json.id]: owner.id,
      [old!.id]: null,
    });

    expect(await list(staff.cookie)).toEqual({ [mine.json.id]: true, [theirs.json.id]: false, [old!.id]: false });
    expect(await list(owner.cookie)).toEqual({ [mine.json.id]: true, [theirs.json.id]: true, [old!.id]: true });

    for (const id of [theirs.json.id, old!.id]) {
      const denied = await remove(staff.cookie, id);
      expect([denied.status, denied.json.error]).toEqual([
        403,
        { code: "FORBIDDEN", message: "Solo podés quitar bloqueos que cargaste vos." },
      ]);
    }
    expect((await remove(staff.cookie, mine.json.id)).status).toBe(204);
    expect((await remove(owner.cookie, theirs.json.id)).status).toBe(204);
    expect((await remove(owner.cookie, old!.id)).status).toBe(204);
  });
});

describe("DIR-03: solo teléfonos de Argentina", () => {
  const MESSAGE = "Por ahora solo aceptamos teléfonos de Argentina.";
  const foreign = ["+1 212 555 0000", "+34 600 000 000", "0034 600000000", "+598 99 123 456"];

  it.each(foreign)("%s se rechaza con 422 en negocio, WhatsApp y reserva", async (phone) => {
    const owner = await createOwner(sql);
    const user = await createSessionUser(sql);
    const patch = (body: unknown) => call(business.PATCH, { method: "PATCH", cookie: owner.cookie, body });
    const attempts = {
      "alta phone": [await create(user.cookie, { phone }), "phone"],
      "alta whatsapp": [await create(user.cookie, { whatsapp: phone }), "whatsapp"],
      "editar phone": [await patch({ phone }), "phone"],
      "editar whatsapp": [await patch({ whatsapp: phone }), "whatsapp"],
      reserva: [
        await call(appointments.POST, {
          method: "POST",
          params: { slug: owner.slug },
          body: {
            serviceId: "00000000-0000-4000-8000-000000000000",
            professionalId: "any",
            startsAt: "2031-01-06T10:00:00-03:00",
            client: { name: "Cliente Ficticio", phone },
            acceptPrivacy: true,
          },
        }),
        "client.phone",
      ],
    } as const;
    for (const [name, [response, field]] of Object.entries(attempts)) {
      expect([response.status, response.json.error.code, response.json.error.fields], name).toEqual([
        422,
        "VALIDATION_ERROR",
        { [field]: MESSAGE },
      ]);
    }
    expect(await sql`select 1 from membership where user_id = ${user.id}`).toHaveLength(0);
    expect(await sql`select 1 from client where business_id = ${owner.businessId}`).toHaveLength(0);
    const [row] = await sql`select phone, whatsapp from business where id = ${owner.businessId}`;
    expect(row).toEqual({ phone: "+5491155550000", whatsapp: null });
  });
});
