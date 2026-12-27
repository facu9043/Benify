import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as maintenanceRoute from "@/app/api/cron/maintenance/route";
import * as activeBusiness from "@/app/api/v1/panel/active-business/route";
import * as meRoute from "@/app/api/v1/panel/me/route";
import * as readRoute from "@/app/api/v1/panel/notifications/read/route";
import * as listRoute from "@/app/api/v1/panel/notifications/route";
import * as countRoute from "@/app/api/v1/panel/notifications/unread-count/route";
import * as timeOffRoute from "@/app/api/v1/panel/time-off/route";
import { addDays, dayInZone } from "@/domain/time";
import { purgeRetention } from "@/server/maintenance";
import { extendSubscription, reactivateBusiness, suspendBusiness } from "@/server/services/admin-subscription";
import { openSql, type Sql } from "../db/helpers";
import { urlAs } from "../db/roles-url";
import { createAccount } from "../e2e/support/owners";
import { createOwner, createStaff } from "./fixtures";
import { call, ensurePlan, newEmail, PASSWORD, resetLimits, type CallOptions } from "./helpers";

const ZONE = "America/Argentina/Buenos_Aires";
const DAY_MS = 24 * 60 * 60 * 1000;

let sql: Sql;
let owned: Sql;
let admin: { userId: string };

beforeAll(async () => {
  sql = openSql(5);
  owned = postgres(urlAs(process.env.TEST_DATABASE_URL!, "beni_owner"), { max: 1, onnotice: () => {} });
  await ensurePlan(sql);
  admin = { userId: await createAccount(sql, { email: newEmail(), password: PASSWORD }) };
});
afterAll(async () => {
  await owned.end();
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
});

type Owner = Awaited<ReturnType<typeof createOwner>>;

const get = (cookie: string | undefined, query = "") =>
  call(listRoute.GET, { cookie, path: `/api/v1/panel/notifications${query}` });
const unread = (cookie: string | undefined) => call(countRoute.GET, { cookie });
const read = (cookie: string | undefined, body: unknown, extra: Partial<CallOptions> = {}) =>
  call(readRoute.POST, { method: "POST", cookie, body, ...extra });

const suspend = (owner: Owner, reason = "No respondió los mensajes") => suspendBusiness(owner.businessId, reason, admin);
const reactivate = (owner: Owner, reason = "") => reactivateBusiness(owner.businessId, reason, admin);

/** Extiende desde la fecha vigente, como la pantalla. */
async function extend(owner: Owner, days: number, reason = "Le regalo unos días") {
  const [row] = await sql<{ end: Date }[]>`
    select coalesce(current_period_end, trial_ends_at) as end from subscription where business_id = ${owner.businessId}`;
  const current = dayInZone(row!.end, ZONE);
  const input = { mode: "days" as const, value: days, reason, expectedCurrentEnd: current, expectedNewEnd: addDays(current, days) };
  return { input, result: await extendSubscription(owner.businessId, input, admin) };
}

const rowsOf = (businessId: string) =>
  sql`select * from owner_notification where business_id = ${businessId} order by created_at, id`;
const auditIds = async (businessId: string) =>
  (await sql<{ id: string }[]>`select id from admin_audit_log where business_id = ${businessId} order by id`).map((r) => r.id);

async function insertNotice(businessId: string, createdAt: Date, readAt: Date | null = null) {
  const [row] = await sql<{ id: string }[]>`
    insert into owner_notification (business_id, kind, source_key, created_at, read_at)
    values (${businessId}, 'negocio_reactivado', ${`prueba:${randomUUID()}`}, ${createdAt}, ${readAt}) returning id`;
  return row!.id;
}

describe("creación del aviso (§A.2)", () => {
  it("extender, suspender y reactivar crean un aviso cada uno, ligado a su auditoría", async () => {
    const owner = await createOwner(sql);
    const { result } = await extend(owner, 5);
    await suspend(owner);
    await reactivate(owner);
    const rows = await rowsOf(owner.businessId);
    const audit = await auditIds(owner.businessId);
    expect(rows.map((r) => [r.kind, r.data, r.source_key, r.read_at])).toEqual([
      ["prueba_extendida", { newEnd: result.currentEnd, trial: true }, `audit:${audit[0]}`, null],
      ["negocio_suspendido", {}, `audit:${audit[1]}`, null],
      ["negocio_reactivado", {}, `audit:${audit[2]}`, null],
    ]);
  });

  it("repetir la acción (changed: false) no crea otro aviso", async () => {
    const owner = await createOwner(sql);
    const { input } = await extend(owner, 5);
    expect((await extendSubscription(owner.businessId, input, admin)).changed).toBe(false);
    expect((await suspend(owner)).changed).toBe(true);
    expect((await suspend(owner)).changed).toBe(false);
    expect((await reactivate(owner)).changed).toBe(true);
    expect((await reactivate(owner)).changed).toBe(false);
    expect(await rowsOf(owner.businessId)).toHaveLength(3);
  });

  const failures = [
    ["el aviso", "owner_notification"],
    ["la auditoría", "admin_audit_log"],
  ] as const;

  it.each(failures)("si falla %s, no queda ni el cambio, ni la auditoría, ni el aviso", async (_label, table) => {
    const owner = await createOwner(sql);
    const state = async () => ({
      subscription: await sql`select * from subscription where business_id = ${owner.businessId}`,
      extensions: await sql`select e.* from free_extension e join subscription s on s.id = e.subscription_id
        where s.business_id = ${owner.businessId}`,
      audit: await auditIds(owner.businessId),
      notices: await rowsOf(owner.businessId),
    });
    await owned.unsafe(`create function falla_de_prueba() returns trigger language plpgsql as
      $$ begin raise exception 'falla de prueba'; end $$`);
    await owned.unsafe(`create trigger falla_de_prueba before insert on ${table} for each row
      when (new.business_id = '${owner.businessId}') execute function falla_de_prueba()`);
    try {
      const before = await state();
      await expect(extend(owner, 5)).rejects.toThrow();
      await expect(suspend(owner)).rejects.toThrow();
      expect(await state()).toEqual(before);
    } finally {
      await owned.unsafe(`drop trigger falla_de_prueba on ${table}`);
      await owned.unsafe(`drop function falla_de_prueba()`);
    }
  });
});

describe("API de la campanita (§A.3)", () => {
  it("lista lo más nuevo primero, con la forma del contrato y sin caché", async () => {
    const owner = await createOwner(sql);
    const { result } = await extend(owner, 3);
    await suspend(owner);
    const res = await get(owner.cookie);
    expect(res.status).toBe(200);
    expect(res.response.headers.get("cache-control")).toBe("private, no-store");
    expect(res.json).toEqual({
      items: [
        { kind: "negocio_suspendido", createdAt: expect.stringMatching(/-03:00$/), readAt: null, data: {} },
        { kind: "prueba_extendida", createdAt: expect.any(String), readAt: null, data: { newEnd: result.currentEnd, trial: true } },
      ].map((item) => ({ id: expect.any(String), ...item, appointment: null, professional: null })),
      unread: 2,
      unreadByKind: expect.objectContaining({ negocio_suspendido: 1, prueba_extendida: 1, turno_reservado: 0 }),
      hasMore: false,
    });
    const count = await unread(owner.cookie);
    expect([count.status, count.json, count.response.headers.get("cache-control")]).toEqual([200, { unread: 2 }, "private, no-store"]);
  });

  it("pagina de a 20 con el cursor, sin saltear ni repetir aunque compartan la fecha", async () => {
    const owner = await createOwner(sql);
    const same = new Date(Date.now() - DAY_MS);
    const ids: string[] = [];
    for (let i = 0; i < 45; i += 1) ids.push(await insertNotice(owner.businessId, i < 30 ? same : new Date(same.getTime() + i)));
    const seen: string[] = [];
    const more: boolean[] = [];
    let before = "";
    for (let page = 0; page < 3; page += 1) {
      const res = await get(owner.cookie, before ? `?before=${before}` : "");
      expect(res.json.unread).toBe(45);
      seen.push(...res.json.items.map((item: { id: string }) => item.id));
      more.push(res.json.hasMore);
      before = seen.at(-1)!;
    }
    expect(more).toEqual([true, true, false]);
    expect([...seen].sort()).toEqual([...ids].sort());
    const ordered = await sql<{ id: string }[]>`
      select id from owner_notification where business_id = ${owner.businessId} order by created_at desc, id desc`;
    expect(seen).toEqual(ordered.map((r) => r.id));
  });

  it("marca por id y todos; repetirlo conserva la primera fecha", async () => {
    const owner = await createOwner(sql);
    const first = await insertNotice(owner.businessId, new Date(Date.now() - 2000));
    await insertNotice(owner.businessId, new Date(Date.now() - 1000));
    await insertNotice(owner.businessId, new Date());
    const one = await read(owner.cookie, { ids: [first, randomUUID()] });
    expect([one.status, one.json, one.response.headers.get("cache-control")]).toEqual([200, { unread: 2 }, "private, no-store"]);
    const stamp = async () => (await sql`select read_at from owner_notification where id = ${first}`)[0]!.read_at;
    const readAt = await stamp();
    expect(readAt).not.toBeNull();
    expect((await read(owner.cookie, { ids: [first] })).json).toEqual({ unread: 2 });
    expect((await read(owner.cookie, { all: true })).json).toEqual({ unread: 0 });
    expect((await read(owner.cookie, { all: true })).json).toEqual({ unread: 0 });
    expect(await stamp()).toEqual(readAt);
  });

  it.each([
    ["vacío", {}],
    ["sin ids", { ids: [] }],
    ["51 ids", { ids: Array.from({ length: 51 }, () => randomUUID()) }],
    ["id mal formado", { ids: ["1 or 1"] }],
    ["all false", { all: false }],
    ["las dos cosas", { all: true, ids: [randomUUID()] }],
    ["campo de más", { all: true, businessId: randomUUID() }],
  ])("rechaza un cuerpo %s con 400", async (_label, body) => {
    const owner = await createOwner(sql);
    await insertNotice(owner.businessId, new Date());
    const res = await read(owner.cookie, body);
    expect([res.status, res.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect((await unread(owner.cookie)).json).toEqual({ unread: 1 });
  });

  it("acepta 50 ids, exige Origin y JSON, y rechaza parámetros desconocidos", async () => {
    const owner = await createOwner(sql);
    expect((await read(owner.cookie, { ids: Array.from({ length: 50 }, () => randomUUID()) })).status).toBe(200);
    expect((await read(owner.cookie, { all: true }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await get(owner.cookie, "?before=abc")).status).toBe(400);
    expect((await get(owner.cookie, `?businessId=${owner.businessId}`)).status).toBe(400);
  });

  it("el motivo y el autor no salen en ninguna respuesta del panel ni se guardan en el aviso", async () => {
    const owner = await createOwner(sql);
    const reason = `motivo-interno-${randomUUID()}`;
    await extend(owner, 2, `${reason}-extender`);
    await suspend(owner, `${reason}-suspender`);
    await reactivate(owner, `${reason}-reactivar`);
    const responses = [
      (await get(owner.cookie)).json,
      (await unread(owner.cookie)).json,
      (await read(owner.cookie, { all: true })).json,
      (await call(meRoute.GET, { cookie: owner.cookie })).json,
      await rowsOf(owner.businessId),
    ];
    const text = JSON.stringify(responses);
    expect(text).not.toContain(reason);
    expect(text).not.toContain(admin.userId);
  });

  it("data sale por lista blanca: un campo de más en la base no viaja", async () => {
    const owner = await createOwner(sql);
    await sql`insert into owner_notification (business_id, kind, source_key, data) values
      (${owner.businessId}, 'prueba_extendida', 'a', ${sql.json({ newEnd: "2027-03-01", reason: "secreto" })}),
      (${owner.businessId}, 'negocio_suspendido', 'b', ${sql.json({ reason: "secreto" })})`;
    expect(JSON.stringify((await get(owner.cookie)).json)).not.toContain("secreto");
  });

  it("sin sesión 401 y profesional 403, sin marcar nada", async () => {
    const owner = await createOwner(sql);
    const pro = await sql`select professional_id from membership where business_id = ${owner.businessId}`;
    const staff = await createStaff(sql, owner, await spareProfessional(owner.businessId, pro[0]?.professional_id));
    await insertNotice(owner.businessId, new Date());
    for (const [cookie, status, code] of [[undefined, 401, "UNAUTHENTICATED"], [staff.cookie, 403, "FORBIDDEN"]] as const) {
      for (const res of [await get(cookie), await unread(cookie), await read(cookie, { all: true })]) {
        expect([res.status, res.json.error.code]).toEqual([status, code]);
        expect(res.response.headers.get("cache-control")).toBe("private, no-store");
      }
    }
    // El sembrado y el de la invitación aceptada: nadie los marcó.
    expect((await unread(owner.cookie)).json).toEqual({ unread: 2 });
  });

  it("un dueño de dos negocios ve solo los del activo; ids del otro no se tocan y como cursor dan 404", async () => {
    const owner = await createOwner(sql);
    const second = await createOwner(sql);
    await sql`insert into membership (business_id, user_id, role) values (${second.businessId}, ${owner.id}, 'dueno')`;
    await sql`update session set active_business_id = ${owner.businessId} where user_id = ${owner.id}`;
    const mine = await insertNotice(owner.businessId, new Date());
    const foreign = await insertNotice(second.businessId, new Date());

    expect((await get(owner.cookie)).json.items.map((i: { id: string }) => i.id)).toEqual([mine]);
    expect((await unread(owner.cookie)).json).toEqual({ unread: 1 });
    expect((await read(owner.cookie, { ids: [foreign] })).json).toEqual({ unread: 1 });
    expect((await rowsOf(second.businessId))[0]!.read_at).toBeNull();
    expect((await get(owner.cookie, `?before=${foreign}`)).status).toBe(404);
    expect((await get(owner.cookie, `?before=${randomUUID()}`)).status).toBe(404);
    await read(owner.cookie, { all: true });
    expect((await rowsOf(second.businessId))[0]!.read_at).toBeNull();

    const changed = await call(activeBusiness.PUT, { method: "PUT", cookie: owner.cookie, body: { businessId: second.businessId } });
    expect(changed.status).toBe(200);
    expect((await get(owner.cookie)).json.items.map((i: { id: string }) => i.id)).toEqual([foreign]);
  });

  it("N-7: suspendido, el dueño lista y marca; cualquier otra escritura sigue en READ_ONLY", async () => {
    const owner = await createOwner(sql);
    await suspend(owner);
    const listed = await get(owner.cookie);
    expect([listed.status, listed.json.unread, listed.json.items[0].kind]).toEqual([200, 1, "negocio_suspendido"]);
    expect((await read(owner.cookie, { ids: [listed.json.items[0].id] })).json).toEqual({ unread: 0 });
    expect((await read(owner.cookie, { all: true })).status).toBe(200);
    const other = await call(timeOffRoute.POST, {
      method: "POST",
      cookie: owner.cookie,
      body: { professionalId: randomUUID(), allDay: true, date: "2031-01-01", kind: "bloqueo" },
    });
    expect([other.status, other.json.error.code]).toEqual([403, "READ_ONLY"]);
  });

  it("la excepción a READ_ONLY la usan solo las tres rutas de avisos", () => {
    const root = path.join(process.cwd(), "src/app");
    const users = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && readFileSync(path.join(root, file), "utf8").includes("allowSuspended"))
      .map((file) => file.replaceAll("\\", "/"))
      .sort();
    expect(users).toEqual([
      "api/v1/panel/notifications/read/route.ts",
      "api/v1/panel/notifications/route.ts",
      "api/v1/panel/notifications/unread-count/route.ts",
    ]);
  });
});

/** Un profesional sin cuenta al que se pueda invitar. */
async function spareProfessional(businessId: string, taken?: string | null) {
  const [row] = await sql<{ id: string }[]>`
    insert into professional (business_id, display_name) values (${businessId}, 'Empleado') returning id`;
  expect(row!.id).not.toBe(taken);
  return row!.id;
}

describe("retención de los avisos (DIR-07)", () => {
  const NOW = new Date("2027-07-15T12:00:00-03:00");
  const OLD = new Date("2027-01-14T12:00:00-03:00"); // 6 meses y 1 día
  const RECENT = new Date("2027-01-16T12:00:00-03:00"); // 6 meses menos 1 día

  it("borra los de más de 6 meses, leídos o no, y deja los demás", async () => {
    const owner = await createOwner(sql);
    await insertNotice(owner.businessId, OLD);
    await insertNotice(owner.businessId, OLD, OLD);
    const unreadRecent = await insertNotice(owner.businessId, RECENT);
    const readRecent = await insertNotice(owner.businessId, RECENT, RECENT);
    const result = await purgeRetention(NOW);
    expect(result.ownerNoticesDeleted).toBeGreaterThanOrEqual(2);
    expect((await rowsOf(owner.businessId)).map((r) => r.id).sort()).toEqual([unreadRecent, readRecent].sort());
  });

  it("la corre el cron de mantenimiento", async () => {
    const owner = await createOwner(sql);
    await insertNotice(owner.businessId, new Date(Date.now() - 200 * DAY_MS));
    const res = await call(maintenanceRoute.POST, {
      method: "POST",
      origin: null,
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(res.status).toBe(200);
    expect(await rowsOf(owner.businessId)).toHaveLength(0);
  });
});
