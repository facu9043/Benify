import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as me from "@/app/api/v1/panel/me/route";
import * as professionals from "@/app/api/v1/panel/professionals/route";
import * as professional from "@/app/api/v1/panel/professionals/[id]/route";
import * as invite from "@/app/api/v1/panel/professionals/[id]/invite/route";
import * as schedule from "@/app/api/v1/panel/professionals/[id]/schedule/route";
import * as professionalServices from "@/app/api/v1/panel/professionals/[id]/services/route";
import * as services from "@/app/api/v1/panel/services/route";
import * as service from "@/app/api/v1/panel/services/[id]/route";
import * as serviceProfessionals from "@/app/api/v1/panel/services/[id]/professionals/route";
import * as timeOff from "@/app/api/v1/panel/time-off/route";
import * as timeOffItem from "@/app/api/v1/panel/time-off/[id]/route";
import { createClient, insertAppointment, openSql, type Sql } from "../db/helpers";
import { accept, createPopulated, createStaff, invite as sendInvite } from "./fixtures";
import { call, createSessionUser, ensurePlan, newEmail, outbox, resetLimits } from "./helpers";

let sql: Sql;
let a: Awaited<ReturnType<typeof createPopulated>>;

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  a = await createPopulated(sql);
});
afterAll(async () => {
  await sql.end();
});
beforeEach(() => resetLimits(sql));

const as = (cookie = a.cookie) => ({
  get: (handler: Parameters<typeof call>[0], params?: { id: string }, query = "") =>
    call(handler, { cookie, params, path: `/api/v1/x${query}` }),
  send: (handler: Parameters<typeof call>[0], method: string, body?: unknown, params?: { id: string }) =>
    call(handler, { method, cookie, body, params }),
});

const newPro = async (displayName = "Otro") =>
  (await as().send(professionals.POST, "POST", { displayName })).json.id as string;

describe("servicios", () => {
  const base = { name: "Color", durationMin: 60, priceCents: 0 };

  it("crea, edita, reasigna y ordena", async () => {
    const created = await as().send(services.POST, "POST", { ...base, description: " ", sortOrder: 5 });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ ...base, description: null, active: true, sortOrder: 5, professionalIds: [] });
    const id = created.json.id as string;

    const edited = await as().send(service.PATCH, "PATCH", { priceCents: 1500000 }, { id });
    expect(edited.json.priceCents).toBe(1500000);
    const assigned = await as().send(
      serviceProfessionals.PUT,
      "PUT",
      { professionalIds: [a.professionalId, a.professionalId] },
      { id },
    );
    expect(assigned.json.professionalIds).toEqual([a.professionalId]);
    const listed = (await as().get(services.GET)).json as { id: string; sortOrder: number }[];
    expect(listed.map((s) => s.sortOrder)).toEqual([0, 5]);
  });

  it.each([
    { durationMin: 4 },
    { durationMin: 481 },
    { durationMin: 32 },
    { priceCents: -1 },
    { priceCents: 1.5 },
    { name: "" },
    { description: "x".repeat(301) },
    { professionalIds: ["no-uuid"] },
  ])("rechaza %j", async (change) => {
    const response = await as().send(services.POST, "POST", { ...base, ...change });
    expect([response.status, response.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
  });

  it("borra sin turnos (204) y desactiva con turnos (200)", async () => {
    const free = (await as().send(services.POST, "POST", { ...base, professionalIds: [a.professionalId] })).json.id;
    expect((await as().send(service.DELETE, "DELETE", undefined, { id: free })).status).toBe(204);
    expect((await as().send(service.DELETE, "DELETE", undefined, { id: free })).status).toBe(404);

    const clientId = await createClient(sql, a.businessId, "+5491100000001");
    await insertAppointment(sql, {
      businessId: a.businessId,
      clientId,
      professionalId: a.professionalId,
      serviceId: a.serviceId,
      startsAt: "2027-05-01T10:00:00-03:00",
      endsAt: "2027-05-01T10:30:00-03:00",
    });
    const kept = await as().send(service.DELETE, "DELETE", undefined, { id: a.serviceId });
    expect([kept.status, kept.json]).toEqual([200, { deactivated: true }]);
    const row = (await as().get(services.GET)).json.find((s: { id: string }) => s.id === a.serviceId);
    expect(row.active).toBe(false);
  });
});

describe("profesionales y horarios", () => {
  it("lista con servicios y login, y edita", async () => {
    const list = (await as().get(professionals.GET)).json;
    expect(list.find((p: { id: string }) => p.id === a.professionalId)).toMatchObject({
      displayName: "Segundo",
      serviceIds: expect.arrayContaining([a.serviceId]),
      hasLogin: false,
      photoUrl: null,
    });
    expect(list.filter((p: { hasLogin: boolean }) => p.hasLogin)).toHaveLength(1);
    const id = await newPro();
    const edited = await as().send(professional.PATCH, "PATCH", { active: false, sortOrder: 9 }, { id });
    expect(edited.json).toMatchObject({ active: false, sortOrder: 9, displayName: "Otro" });
    expect((await as().send(professionals.POST, "POST", { displayName: "x".repeat(61) })).status).toBe(400);
  });

  it("reemplaza los servicios de un profesional (inverso de services/{id}/professionals)", async () => {
    const id = await newPro();
    const make = async (name: string) =>
      (await as().send(services.POST, "POST", { name, durationMin: 30, priceCents: 1 })).json.id as string;
    const [one, two] = [await make("Uno"), await make("Dos")];
    const put = (serviceIds: string[]) => as().send(professionalServices.PUT, "PUT", { serviceIds }, { id });

    expect((await put([one, two, one])).json.serviceIds.sort()).toEqual([one, two].sort());
    expect((await put([two])).json.serviceIds).toEqual([two]);
    const listed = (await as().get(services.GET)).json as { id: string; professionalIds: string[] }[];
    expect(listed.find((s) => s.id === one)!.professionalIds).toEqual([]);
    expect(listed.find((s) => s.id === two)!.professionalIds).toEqual([id]);
    expect((await put([])).json.serviceIds).toEqual([]);
    expect((await as().send(professionalServices.PUT, "PUT", {}, { id })).status).toBe(400);
  });

  it("asignar desde los dos lados a la vez no falla", async () => {
    const id = await newPro();
    const serviceId = (await as().send(services.POST, "POST", { name: "Cruce", durationMin: 30, priceCents: 1 })).json.id;
    const results = await Promise.all(
      [0, 1, 2, 3].flatMap(() => [
        as().send(professionalServices.PUT, "PUT", { serviceIds: [serviceId] }, { id }),
        as().send(serviceProfessionals.PUT, "PUT", { professionalIds: [id] }, { id: serviceId }),
      ]),
    );
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
  });

  it("reemplaza el horario entero y no guarda nada si hay superposición", async () => {
    const id = await newPro();
    const put = (weekly: unknown) => as().send(schedule.PUT, "PUT", { weekly }, { id });
    const first = [
      { weekday: 1, start: "15:00", end: "20:00" },
      { weekday: 1, start: "09:00", end: "13:00" },
    ];
    expect((await put(first)).json.weekly).toEqual([first[1], first[0]]);
    expect((await put([{ weekday: 2, start: "10:00", end: "23:59" }])).json.weekly).toHaveLength(1);

    const clash = await put([
      { weekday: 3, start: "09:00", end: "12:00" },
      { weekday: 3, start: "11:00", end: "13:00" },
    ]);
    expect([clash.status, Object.keys(clash.json.error.fields)]).toEqual([400, ["weekly.1"]]);
    expect((await as().get(schedule.GET, { id })).json.weekly).toEqual([{ weekday: 2, start: "10:00", end: "23:59" }]);
    expect((await put([])).json.weekly).toEqual([]);
  });

  it("dos reemplazos simultáneos terminan sin error", async () => {
    const id = await newPro();
    const weekly = [{ weekday: 1, start: "09:00", end: "13:00" }];
    const results = await Promise.all([0, 1, 2].map(() => as().send(schedule.PUT, "PUT", { weekly }, { id })));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  });
});

describe("bloqueos", () => {
  const list = (from: string, to: string, cookie?: string) =>
    as(cookie).get(timeOff.GET, undefined, `?from=${from}&to=${to}`);
  const create = (body: unknown) => as().send(timeOff.POST, "POST", body);

  it("el día completo va de 00:00 a 24:00 en la zona del negocio", async () => {
    const response = await create({ professionalId: null, allDay: true, date: "2027-03-31", kind: "feriado" });
    expect(response.json).toMatchObject({
      professionalId: null,
      startsAt: "2027-03-31T00:00:00.000-03:00",
      endsAt: "2027-04-01T00:00:00.000-03:00",
    });
    expect((await list("2027-03-31", "2027-03-31")).json).toHaveLength(1);
    // Los extremos no se pisan: ni el día anterior ni el siguiente lo incluyen.
    expect((await list("2027-03-30", "2027-03-30")).json).toEqual([]);
    expect((await list("2027-04-01", "2027-04-01")).json).toEqual([]);
    const deleted = await as().send(timeOffItem.DELETE, "DELETE", undefined, { id: response.json.id });
    expect(deleted.status).toBe(204);
    expect((await list("2027-03-31", "2027-03-31")).json).toEqual([]);
  });

  it("acepta un rango con offset", async () => {
    const response = await create({
      professionalId: a.professionalId,
      startsAt: "2027-06-01T13:00:00Z",
      endsAt: "2027-06-01T11:30:00-03:00",
      kind: "bloqueo",
      reason: "Turno médico",
    });
    expect(response.json).toMatchObject({
      startsAt: "2027-06-01T10:00:00.000-03:00",
      endsAt: "2027-06-01T11:30:00.000-03:00",
      reason: "Turno médico",
    });
  });

  it.each([
    { allDay: true, date: "2027-02-30", kind: "bloqueo" },
    { allDay: true, date: "2027-02-01", kind: "feriado", own: true },
    { startsAt: "2027-06-01T10:00:00-03:00", endsAt: "2027-06-01T10:00:00-03:00", kind: "bloqueo" },
    { startsAt: "2027-06-01T10:00:00", endsAt: "2027-06-01T11:00:00", kind: "bloqueo" },
    { allDay: true, date: "2027-06-01", kind: "siesta" },
    { allDay: true, date: "2027-06-01", kind: "bloqueo", reason: "x".repeat(121) },
  ])("rechaza %j", async ({ own, ...body }: Record<string, unknown>) => {
    const response = await create({ professionalId: own ? a.professionalId : null, ...body });
    expect([response.status, response.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
  });

  it("el rango de consulta admite hasta 366 días", async () => {
    expect((await list("2028-01-01", "2028-12-31")).status).toBe(200);
    expect((await list("2027-01-01", "2028-01-02")).status).toBe(400);
    expect((await list("2027-02-02", "2027-02-01")).status).toBe(400);
    expect((await as().get(timeOff.GET)).status).toBe(400);
  });
});

describe("invitaciones y rol profesional", () => {
  it("guarda solo el hash, vence en 7 días y la anterior deja de servir", async () => {
    const id = await newPro();
    const user = await createSessionUser(sql);
    await resetLimits(sql);
    const first = await sendInvite(a, id, user.email);
    const second = await sendInvite(a, id, user.email);
    const rows = await sql<{ token_hash: string; dias: number }[]>`
      select token_hash, round(extract(epoch from (expires_at - now())) / 86400)::int as dias
      from invitation where professional_id = ${id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dias).toBe(7);
    expect(rows[0]!.token_hash).not.toContain(second);
    expect(outbox().at(-1)!.html).toContain(`/invitacion/${second}`);
    expect((await accept(first, user.cookie)).status).toBe(404);
  });

  it("solo la acepta el email invitado, una vez", async () => {
    const id = await newPro();
    const [guest, intruder] = [await createSessionUser(sql), await createSessionUser(sql)];
    await resetLimits(sql);
    const token = await sendInvite(a, id, guest.email);

    expect((await accept(token, intruder.cookie)).status).toBe(403);
    await sql`update "user" set email_verified = false where id = ${guest.id}`;
    expect((await accept(token, guest.cookie)).status).toBe(403);
    await sql`update "user" set email_verified = true where id = ${guest.id}`;

    const ok = await accept(token, guest.cookie);
    expect([ok.status, ok.json]).toEqual([200, { businessId: a.businessId, role: "profesional", professionalId: id }]);
    expect((await as(guest.cookie).get(me.GET)).json.activeBusinessId).toBe(a.businessId);
    const again = await accept(token, guest.cookie);
    expect([again.status, again.json.error.code]).toEqual([410, "TOKEN_EXPIRED"]);
    const reinvite = await as().send(invite.POST, "POST", { email: newEmail() }, { id });
    expect(reinvite.status).toBe(400);
  });

  it("una invitación vencida da 410 y un token inexistente 404", async () => {
    const id = await newPro();
    const user = await createSessionUser(sql);
    await resetLimits(sql);
    const token = await sendInvite(a, id, user.email);
    await sql`update invitation set expires_at = now() - interval '1 second' where professional_id = ${id}`;
    expect((await accept(token, user.cookie)).status).toBe(410);
    expect((await accept("x".repeat(43), user.cookie)).status).toBe(404);
    expect(await sql`select 1 from membership where user_id = ${user.id}`).toHaveLength(0);
  });

  it("limita las invitaciones a 10 por hora", async () => {
    const id = await newPro();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await as().send(invite.POST, "POST", { email: newEmail() }, { id })).status);
    }
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.at(-1)).toBe(429);
  });

  it("el profesional bloquea y desbloquea solo su propia agenda (HU-PRO-03)", async () => {
    const mine = await newPro("Propio");
    const staff = await createStaff(sql, a, mine);
    const stranger = await createPopulated(sql);
    await resetLimits(sql);
    const self = as(staff.cookie);
    const post = (body: Record<string, unknown>) =>
      self.send(timeOff.POST, "POST", { professionalId: mine, allDay: true, date: "2030-05-01", kind: "bloqueo", ...body });
    const remove = (id: string) => self.send(timeOffItem.DELETE, "DELETE", undefined, { id });
    const ownerBlock = async (professionalId: string | null, kind = "bloqueo") =>
      (await as().send(timeOff.POST, "POST", { professionalId, allDay: true, date: "2030-05-02", kind })).json.id as string;

    const hours = await self.send(timeOff.POST, "POST", {
      professionalId: mine,
      startsAt: "2030-05-03T10:00:00-03:00",
      endsAt: "2030-05-03T11:00:00-03:00",
      kind: "bloqueo",
      reason: "Turno médico",
    });
    expect(hours.status).toBe(201);
    const vacation = await post({ kind: "vacaciones" });
    expect(vacation.status).toBe(201);
    expect((await remove(vacation.json.id)).status).toBe(204);
    // Un bloqueo de su agenda creado por el dueño también es suyo.
    expect((await remove(await ownerBlock(mine))).status).toBe(204);

    for (const body of [{ professionalId: null }, { professionalId: null, kind: "feriado" }, { professionalId: a.professionalId }]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(403);
    }
    expect((await post({ professionalId: stranger.professionalId })).status).toBe(404);

    const foreign = [await ownerBlock(null, "feriado"), await ownerBlock(null), await ownerBlock(a.professionalId)];
    for (const id of foreign) expect((await remove(id)).status).toBe(403);
    expect((await remove(stranger.timeOffId)).status).toBe(404);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from time_off where id in ${sql([...foreign, stranger.timeOffId])}`;
    expect(n).toBe(4);
  });

  it("el profesional ve lo propio y lo del negocio, y nada de otros", async () => {
    const mine = await newPro("Yo");
    const other = await newPro("Ajeno");
    const staff = await createStaff(sql, a, mine);
    const block = (professionalId: string | null, date: string) =>
      as().send(timeOff.POST, "POST", { professionalId, allDay: true, date, kind: "bloqueo" });
    await block(mine, "2029-01-02");
    await block(other, "2029-01-03");
    await block(null, "2029-01-04");
    const inactive = (await as().send(services.POST, "POST", { name: "Oculto", durationMin: 30, priceCents: 1, active: false })).json.id;

    const self = as(staff.cookie);
    expect((await self.get(professionals.GET)).json.map((p: { id: string }) => p.id)).toEqual([mine]);
    expect((await self.get(schedule.GET, { id: mine })).status).toBe(200);
    expect((await self.get(schedule.GET, { id: other })).status).toBe(403);
    const seen = (await self.get(timeOff.GET, undefined, "?from=2029-01-01&to=2029-01-31")).json;
    expect(seen.map((t: { professionalId: string | null }) => t.professionalId)).toEqual([mine, null]);
    const visible = (await self.get(services.GET)).json.map((s: { id: string }) => s.id);
    expect(visible).not.toContain(inactive);
  });
});

describe("leer un servicio o un profesional", () => {
  it("el dueño lee cualquiera, igual que en la lista", async () => {
    for (const [list, one] of [
      [services.GET, service.GET],
      [professionals.GET, professional.GET],
    ] as const) {
      const items = (await as().get(list)).json as { id: string }[];
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        const response = await as().get(one, { id: item.id });
        expect([response.status, response.json]).toEqual([200, item]);
      }
    }
  });

  it("el profesional solo lee su ficha y los servicios activos que hace", async () => {
    const own = await newPro("Lectora");
    const owner = await createPopulated(sql);
    const spare = await call(professionals.POST, { method: "POST", cookie: owner.cookie, body: { displayName: "Lee" } });
    const staff = await createStaff(sql, owner, spare.json.id);
    const make = async (extra: object) =>
      (await as(owner.cookie).send(services.POST, "POST", { name: "Leer", durationMin: 30, priceCents: 1, ...extra }))
        .json.id as string;
    const mine = await make({ professionalIds: [spare.json.id] });
    const inactive = await make({ professionalIds: [spare.json.id], active: false });
    const notMine = await make({ professionalIds: [owner.professionalId] });

    const read = async (handler: Parameters<typeof call>[0], id: string) =>
      (await as(staff.cookie).get(handler, { id })).status;
    expect([
      await read(professional.GET, spare.json.id),
      await read(professional.GET, owner.professionalId),
      await read(professional.GET, own),
    ]).toEqual([200, 403, 404]);
    expect([await read(service.GET, mine), await read(service.GET, notMine), await read(service.GET, inactive)]).toEqual([
      200, 403, 404,
    ]);
  });
});
