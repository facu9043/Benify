import { randomBytes, randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as adminRequests from "@/app/api/v1/admin/access-requests/route";
import * as auditRoute from "@/app/api/v1/admin/audit/route";
import * as extendRoute from "@/app/api/v1/admin/businesses/[id]/extend/route";
import * as previewRoute from "@/app/api/v1/admin/businesses/[id]/extension-preview/route";
import * as reactivateRoute from "@/app/api/v1/admin/businesses/[id]/reactivate/route";
import * as detailRoute from "@/app/api/v1/admin/businesses/[id]/route";
import * as suspendRoute from "@/app/api/v1/admin/businesses/[id]/suspend/route";
import * as listRoute from "@/app/api/v1/admin/businesses/route";
import * as adminInvitations from "@/app/api/v1/admin/owner-invitations/route";
import * as businessRoute from "@/app/api/v1/panel/business/route";
import * as timeOffRoute from "@/app/api/v1/panel/time-off/route";
import * as publicAppointments from "@/app/api/v1/public/[slug]/appointments/route";
import * as publicRoute from "@/app/api/v1/public/[slug]/route";
import { businessListQuery } from "@/contracts/admin";
import { addDays, dayInZone } from "@/domain/time";
import { publicPageTag } from "@/server/public-cache";
import { getBusinessDetail, listBusinesses, previewExtension } from "@/server/repos/admin-businesses";
import { extendSubscription } from "@/server/services/admin-subscription";
import { createAccount, totpFromUri } from "../e2e/support/owners";
import { openSql, type Sql } from "../db/helpers";
import { createOwner, createStaff, newSlug, snapshot } from "./fixtures";
import {
  authCall,
  call,
  ensurePlan,
  newEmail,
  PASSWORD,
  resetLimits,
  sessionCookie,
  signIn,
  type CallOptions,
} from "./helpers";

const ZONE = "America/Argentina/Buenos_Aires";
const today = () => dayInZone(new Date(), ZONE);

let sql: Sql;
let planId: string;
interface Admin {
  id: string;
  email: string;
  cookie: string;
  oldCookie: string;
}
let admin: Admin;
let other: Admin;

async function createAdmin(): Promise<Admin> {
  await resetLimits(sql);
  const email = newEmail();
  const id = await createAccount(sql, { email, name: "Director de Prueba", password: PASSWORD, isSuperAdmin: true, canOwnBusiness: false });
  const oldCookie = sessionCookie((await signIn(email)).response);
  const setup = sessionCookie((await signIn(email)).response);
  const enabled = await authCall("/two-factor/enable", { password: PASSWORD }, { cookie: setup });
  expect(enabled.status, JSON.stringify(enabled.json)).toBe(200);
  const verified = await authCall("/two-factor/verify-totp", { code: totpFromUri(enabled.json.totpURI) }, { cookie: setup });
  expect(verified.status, JSON.stringify(verified.json)).toBe(200);
  return { id, email, oldCookie, cookie: sessionCookie(verified.response) };
}

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  [{ id: planId }] = await sql<{ id: string }[]>`select id from plan where active order by created_at limit 1`;
  admin = await createAdmin();
  other = await createAdmin();
});
afterAll(async () => {
  // Otros archivos cuentan super-admins.
  await sql`update "user" set is_super_admin = false where id in ${sql([admin.id, other.id])}`;
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  vi.mocked(revalidateTag).mockClear();
});

interface Seed {
  name?: string;
  slug?: string;
  /** Fin de prueba en días desde hoy. */
  days?: number;
  trialEndsAt?: string;
  periodEnd?: string;
  status?: string;
  createdAt?: string;
}

/** Negocio con suscripción, sin dueño: para listado y fechas no hace falta iniciar sesión. */
async function seed(options: Seed = {}) {
  const slug = options.slug ?? newSlug();
  const [row] = await sql<{ id: string }[]>`
    insert into business (slug, name, category, created_at)
    values (${slug}, ${options.name ?? `Negocio ${slug}`}, 'barberia', ${options.createdAt ?? new Date().toISOString()})
    returning id`;
  const trialEndsAt = options.trialEndsAt ?? `${addDays(today(), options.days ?? 10)}T12:00:00-03:00`;
  await sql`insert into subscription (business_id, plan_id, status, trial_ends_at, current_period_end)
    values (${row!.id}, ${planId}, ${options.status ?? "prueba"}, ${trialEndsAt}, ${options.periodEnd ?? null})`;
  return { id: row!.id, slug };
}

const subscriptionOf = async (businessId: string) =>
  (await sql`select status, trial_ends_at, current_period_end, suspended_reason from subscription where business_id = ${businessId}`)[0]!;
const extensionsOf = (businessId: string) =>
  sql`select e.* from free_extension e join subscription s on s.id = e.subscription_id where s.business_id = ${businessId} order by e.created_at`;
const auditOf = (businessId: string) => sql`select * from admin_audit_log where business_id = ${businessId} order by id`;

const get = (handler: Parameters<typeof call>[0], path: string, id?: string, cookie: string | null = admin.cookie) =>
  call(handler, { path, cookie: cookie ?? undefined, origin: null, params: id ? { id } : {} });
const post = (handler: Parameters<typeof call>[0], id: string, body: unknown, extra: Partial<CallOptions> = {}) =>
  call(handler, { method: "POST", cookie: admin.cookie, params: { id }, body, ...extra });

const list = (query: string) => get(listRoute.GET, `/api/v1/admin/businesses?${query}`);
const detail = (id: string) => get(detailRoute.GET, `/api/v1/admin/businesses/${id}`, id);
const preview = (id: string, query: string) =>
  get(previewRoute.GET, `/api/v1/admin/businesses/${id}/extension-preview?${query}`, id);
const audit = (query = "") => get(auditRoute.GET, `/api/v1/admin/audit?${query}`);

/** Extensión como la hace la pantalla: vista previa y confirmación con sus fechas. */
async function extension(id: string, days = 5, reason = "Le regalo unos días") {
  const seen = await preview(id, `mode=days&value=${days}`);
  expect(seen.status, JSON.stringify(seen.json)).toBe(200);
  return { mode: "days", value: days, reason, expectedCurrentEnd: seen.json.currentEnd, expectedNewEnd: seen.json.newEnd };
}
const extend = async (id: string, days = 5) => post(extendRoute.POST, id, await extension(id, days));
const suspend = (id: string, reason = "No respondió los mensajes") => post(suspendRoute.POST, id, { reason });
const reactivate = (id: string, body: unknown = {}) => post(reactivateRoute.POST, id, body);

describe("permisos por ruta (spec §3)", () => {
  type Case = [string, Parameters<typeof call>[0], "GET" | "POST", string, unknown?];
  const routes = (id: string): Case[] => [
    ["listado", listRoute.GET, "GET", "businesses"],
    ["detalle", detailRoute.GET, "GET", `businesses/${id}`],
    ["vista previa", previewRoute.GET, "GET", `businesses/${id}/extension-preview?mode=days&value=1`],
    ["extender", extendRoute.POST, "POST", `businesses/${id}/extend`, { mode: "days", value: 1, reason: "motivo de prueba", expectedCurrentEnd: addDays(today(), 10), expectedNewEnd: addDays(today(), 11) }],
    ["suspender", suspendRoute.POST, "POST", `businesses/${id}/suspend`, { reason: "motivo de prueba" }],
    ["reactivar", reactivateRoute.POST, "POST", `businesses/${id}/reactivate`, {}],
    ["auditoría", auditRoute.GET, "GET", "audit"],
  ];
  const run = ([, handler, method, path, body]: Case, id: string, cookie?: string, extra: Partial<CallOptions> = {}) =>
    call(handler, { method, cookie, path: `/api/v1/admin/${path}`, params: { id }, body, ...extra });
  const deniedCount = async () =>
    (await sql<{ n: number }[]>`select count(*)::int as n from admin_audit_log where action = 'admin.access_denied'`)[0]!.n;

  it("sin sesión, dueño, profesional y dueño suspendido: 404 general, anotado y sin cambios", async () => {
    const target = await seed();
    const owner = await createOwner(sql);
    const pro = await call((await import("@/app/api/v1/panel/professionals/route")).POST, {
      method: "POST",
      cookie: owner.cookie,
      body: { displayName: "Staff" },
    });
    const staff = await createStaff(sql, owner, pro.json.id);
    const suspended = await createOwner(sql);
    await sql`update subscription set status = 'suspendida' where business_id = ${suspended.businessId}`;
    const before = await subscriptionOf(target.id);

    vi.mocked(revalidateTag).mockClear();
    const actors = [
      ["anónimo", undefined, "anonimo"],
      ["dueño", owner.cookie, owner.id],
      ["profesional", staff.cookie, staff.id],
      ["dueño suspendido", suspended.cookie, suspended.id],
    ] as const;
    for (const [label, cookie, actorId] of actors) {
      await resetLimits(sql);
      for (const route of routes(target.id)) {
        const count = await deniedCount();
        const response = await run(route, target.id, cookie);
        expect([response.status, response.json], `${label} ${route[0]}`).toEqual([
          404,
          { error: { code: "NOT_FOUND", message: "No encontramos lo que buscás." } },
        ]);
        expect(response.headers.get("cache-control"), `${label} ${route[0]}`).toBe("private, no-store");
        expect(await deniedCount(), `${label} ${route[0]}`).toBe(count + 1);
      }
      const [last] = await sql`select actor_user_id from admin_audit_log where action = 'admin.access_denied' order by id desc limit 1`;
      expect(last!.actor_user_id, label).toBe(actorId);
    }
    expect(await subscriptionOf(target.id)).toEqual(before);
    expect(await auditOf(target.id)).toHaveLength(0);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("super-admin sin 2FA, sin segundo factor o con 12 h: rechazado sin anotarse; con 11 h 59 entra", async () => {
    const target = await seed();
    const email = newEmail();
    const plainId = await createAccount(sql, { email, password: PASSWORD, isSuperAdmin: true });
    const plain = sessionCookie((await signIn(email)).response);
    const aged = await createAdmin();
    const age = (seconds: number) =>
      sql`update session set created_at = now() - make_interval(secs => ${seconds}) where user_id = ${aged.id}`;
    const count = await deniedCount();
    try {
      for (const route of routes(target.id)) {
        const noTwoFactor = await run(route, target.id, plain);
        expect([noTwoFactor.status, noTwoFactor.json.error.code], route[0]).toEqual([403, "TWO_FACTOR_REQUIRED"]);
        const oldSession = await run(route, target.id, admin.oldCookie);
        expect([oldSession.status, oldSession.json.error.code], route[0]).toEqual([401, "UNAUTHENTICATED"]);
        await age(12 * 3600);
        const expired = await run(route, target.id, aged.cookie);
        expect([expired.status, expired.json.error.code], route[0]).toEqual([401, "UNAUTHENTICATED"]);
      }
      expect(await auditOf(target.id)).toHaveLength(0);
      expect(await deniedCount()).toBe(count);
      await age(12 * 3600 - 60);
      for (const route of routes(target.id)) {
        const response = await run(route, target.id, aged.cookie);
        expect(response.status, `${route[0]} ${JSON.stringify(response.json)}`).toBe(200);
        expect(response.headers.get("cache-control"), route[0]).toBe("private, no-store");
      }
    } finally {
      await sql`update "user" set is_super_admin = false where id in ${sql([plainId, aged.id])}`;
    }
  });

  it("los POST rechazan otro Origin (403) y otro Content-Type (415), sin cambios", async () => {
    const target = await seed();
    const before = await subscriptionOf(target.id);
    for (const route of routes(target.id).filter((r) => r[2] === "POST")) {
      for (const origin of ["https://otro.example", null]) {
        const response = await run(route, target.id, admin.cookie, { origin });
        expect([response.status, response.json.error.code], route[0]).toEqual([403, "FORBIDDEN"]);
      }
      const form = new FormData();
      form.set("reason", "motivo de prueba");
      const response = await run([route[0], route[1], "POST", route[3]], target.id, admin.cookie, { form });
      expect([response.status, response.json.error.code], route[0]).toEqual([415, "UNSUPPORTED_MEDIA_TYPE"]);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(await subscriptionOf(target.id)).toEqual(before);
    expect(await auditOf(target.id)).toHaveLength(0);
  });

  it("las rutas de admin anteriores también responden private, no-store", async () => {
    for (const handler of [adminRequests.GET, adminInvitations.GET]) {
      expect((await get(handler, "/api/v1/admin/x")).headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("id mal formado o inexistente: No encontramos ese negocio", async () => {
    for (const id of ["no-es-uuid", randomUUID()]) {
      const responses = [
        await detail(id),
        await preview(id, "mode=days&value=1"),
        await suspend(id),
        await reactivate(id),
        await post(extendRoute.POST, id, { mode: "days", value: 1, reason: "motivo de prueba", expectedCurrentEnd: today(), expectedNewEnd: today() }),
      ];
      for (const response of responses) {
        expect([response.status, response.json.error.message]).toEqual([404, "No encontramos ese negocio."]);
      }
    }
  });
});

describe("listado", () => {
  const tag = `lst${randomBytes(4).toString("hex")}`;
  const seeded: Record<string, string> = {};
  const nameOf = (label: string) => `${tag} ${label}`;

  beforeAll(async () => {
    const add = async (label: string, options: Seed) => {
      seeded[label] = (await seed({ name: nameOf(label), ...options })).id;
    };
    // 24 en prueba, con fechas distintas y algunas repetidas.
    for (let i = 0; i < 24; i += 1) await add(`p${String(i).padStart(2, "0")}`, { days: Math.floor(i / 2) });
    await add("vencida-ayer", { days: -1 });
    await add("vencida-vieja", { days: -40 });
    await add("vencida-periodo", { status: "activa", periodEnd: `${addDays(today(), -5)}T12:00:00-03:00` });
    await add("activa", { status: "activa", periodEnd: `${addDays(today(), 3)}T12:00:00-03:00`, createdAt: "2020-01-01T00:00:00Z" });
    await add("suspendida", { days: 2, status: "suspendida" });
    await add("Ñandú Peluquería 100%_x", { days: 90 });
  });

  const names = (response: { json: { items: { name: string }[] } }) => response.json.items.map((i) => i.name.slice(tag.length + 1));

  it("counts, paginado de 25 sin repetidos ni faltantes y page > pages", async () => {
    const first = await list(`q=${tag}`);
    expect(first.status).toBe(200);
    expect(first.json.counts).toEqual({ todos: 30, prueba: 25, activa: 1, vencida: 3, suspendida: 1 });
    expect([first.json.total, first.json.pages, first.json.page, first.json.pageSize, first.json.items.length]).toEqual([30, 2, 1, 25, 25]);
    const second = await list(`q=${tag}&page=2`);
    const ids = [...first.json.items, ...second.json.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(30);
    expect(ids.sort()).toEqual(Object.values(seeded).sort());
    const beyond = await list(`q=${tag}&page=99`);
    expect(beyond.json).toEqual(second.json);
    const empty = await list(`q=${tag}zzz&page=5`);
    expect(empty.json).toMatchObject({ items: [], total: 0, page: 1, pages: 0, counts: { todos: 0 } });
  });

  it("cada filtro trae lo suyo y las cantidades no cambian con el filtro", async () => {
    for (const [state, total] of [["prueba", 25], ["activa", 1], ["vencida", 3], ["suspendida", 1]] as const) {
      const response = await list(`q=${tag}&state=${state}`);
      expect(response.json.total, state).toBe(total);
      expect(response.json.counts.todos, state).toBe(30);
    }
    const expired = await list(`q=${tag}&state=vencida`);
    expect(expired.json.items.map((i: { state: string }) => i.state).sort()).toEqual(["prueba_vencida", "prueba_vencida", "vencida"]);
  });

  it("orden vence, nuevos y nombre", async () => {
    const all = async (sort: string) => [
      ...names(await list(`q=${tag}&sort=${sort}`)),
      ...names(await list(`q=${tag}&sort=${sort}&page=2`)),
    ];
    const expiry = await all("vence");
    expect(expiry.slice(0, 2)).toEqual(["p00", "p01"]);
    expect(expiry.slice(-4)).toEqual(["Ñandú Peluquería 100%_x", "vencida-ayer", "vencida-periodo", "vencida-vieja"]);
    // La suspendida se ordena por su fecha como las demás.
    expect(expiry.indexOf("suspendida")).toBe(expiry.indexOf("p05") + 1);
    expect((await all("nuevos")).at(-1)).toBe("activa");
    const byName = await all("nombre");
    expect(byName.slice(0, 3)).toEqual(["activa", "Ñandú Peluquería 100%_x", "p00"]);
  });

  it("busca por nombre o slug sin mayúsculas ni tildes; % y _ son texto", async () => {
    const found = async (q: string) => names(await list(`q=${encodeURIComponent(q)}`));
    for (const q of [`${tag} ñandu`, `${tag} NANDÚ PELUQUERIA`, "  peluqueria 100%_X  "]) {
      expect(await found(q), q).toContain("Ñandú Peluquería 100%_x");
    }
    for (const q of [`${tag} %`, `${tag} p_0`]) expect(await found(q), q).toEqual([]);
    const [row] = await sql<{ slug: string }[]>`select slug from business where id = ${seeded.activa!}`;
    expect(await found(row!.slug.toUpperCase())).toEqual(["activa"]);
  });

  it("datos de cada negocio y turnos de los últimos 30 días", async () => {
    const owner = await createOwner(sql, "Dueña del Listado");
    const pro = await sql<{ id: string }[]>`select id from professional where business_id = ${owner.businessId} limit 1`;
    const [service] = await sql<{ id: string }[]>`
      insert into service (business_id, name, duration_min, price_cents) values (${owner.businessId}, 'Corte', 30, 100) returning id`;
    const [client] = await sql<{ id: string }[]>`
      insert into client (business_id, name, phone_e164) values (${owner.businessId}, 'Alguien', '+5491100000009') returning id`;
    const add = async (day: number, time: string, status: string) => {
      const starts = `${addDays(today(), day)}T${time}:00-03:00`;
      const ends = new Date(Date.parse(starts) + 30 * 60_000).toISOString();
      await sql`insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at,
        occupied_until, duration_min, price_cents, source, status)
        values (${owner.businessId}, ${client!.id}, 'Alguien', ${pro[0]!.id}, ${service!.id}, ${starts}, ${ends}, ${ends}, 30, 100, 'manual', ${status}::appointment_status)`;
    };
    await add(-30, "23:00", "asistio"); // afuera
    await add(-29, "00:00", "asistio");
    await add(-3, "10:00", "no_vino");
    await add(-2, "10:00", "cancelado_por_cliente"); // cancelado
    await add(-1, "10:00", "cancelado_por_negocio"); // cancelado
    await add(0, "23:00", "confirmado");
    await add(1, "00:00", "confirmado"); // afuera
    const response = await list(`q=${owner.slug}`);
    expect(response.json.items).toEqual([
      {
        id: owner.businessId,
        name: `Negocio ${owner.slug}`,
        slug: owner.slug,
        category: "barberia",
        owner: { name: "Dueña del Listado", email: owner.email },
        createdAt: expect.stringMatching(/-03:00$/),
        plan: "Plan único",
        state: "prueba",
        currentEnd: addDays(today(), 30),
        daysLeft: 30,
        appointmentsLast30Days: 3,
      },
    ]);
    const seen = await detail(owner.businessId);
    expect(seen.json.activity).toEqual({
      activeProfessionals: 1,
      appointmentsLast30Days: 3,
      lastAppointmentCreatedAt: expect.stringMatching(/-03:00$/),
      upcomingConfirmed: expect.any(Number),
    });
    expect(seen.json.activity.upcomingConfirmed).toBeGreaterThanOrEqual(1);
    expect(seen.json.business).toMatchObject({
      publicUrl: `/${owner.slug}`,
      phone: "+5491155550000",
      address: null,
      whatsapp: null,
      instagram: null,
    });
    expect(seen.json.subscription).toMatchObject({
      plan: "Plan único",
      trialEndsOn: addDays(today(), 30),
      periodEndsOn: null,
      daysLeft: 30,
    });
    expect(seen.json.history).toEqual([]);
  });

  it("parámetros inválidos: 400 con el campo", async () => {
    for (const [query, field] of [
      [`q=${"a".repeat(101)}`, "q"],
      ["q=a%00b", "q"],
      ["state=otra", "state"],
      ["sort=otro", "sort"],
      ["page=0", "page"],
      ["page=1.5", "page"],
      ["extra=1", "extra"],
    ]) {
      const response = await list(query!);
      expect([response.status, response.json.error.code], query).toEqual([400, "VALIDATION_ERROR"]);
      expect(Object.keys(response.json.error.fields), query).toEqual([field]);
    }
  });
});

describe("fechas con reloj fijo", () => {
  const at = (local: string) => new Date(`${local}-03:00`);
  const query = (q: string) => businessListQuery.parse({ q });

  it("F-1 y F-3: listado y detalle dan el mismo número", async () => {
    const { id, slug } = await seed({ trialEndsAt: "2027-03-31T10:00:00-03:00" });
    for (const [now, daysLeft, state] of [
      ["2027-03-21T10:00:00", 10, "prueba"],
      ["2027-03-30T12:00:00", 1, "prueba"],
      ["2027-03-31T23:59:00", 0, "prueba"],
      ["2027-04-01T00:00:00", -1, "prueba_vencida"],
    ] as const) {
      const expected = { daysLeft, state, currentEnd: "2027-03-31" };
      expect((await listBusinesses(query(slug), at(now))).items[0], now).toMatchObject(expected);
      expect((await getBusinessDetail(id, at(now))).subscription, now).toMatchObject(expected);
    }
  });

  it("06.5: la fecha guardada es la mostrada y los días registrados son los sumados", async () => {
    const cases = [
      ["2027-01-31", 1, "2027-02-28", 28],
      ["2028-01-31", 1, "2028-02-29", 29],
      ["2027-01-31", 2, "2027-03-31", 59],
      ["2027-03-31", 1, "2027-04-30", 30],
      ["2027-02-28", 1, "2027-03-28", 28],
      ["2028-02-29", 12, "2029-02-28", 365],
      ["2026-12-31", 2, "2027-02-28", 59],
    ] as const;
    for (const [base, months, result, days] of cases) {
      const { id } = await seed({ trialEndsAt: `${base}T09:00:00-03:00` });
      const now = at("2026-12-01T12:00:00");
      const input = { mode: "months" as const, value: months };
      const seen = await previewExtension(id, input, now);
      expect(seen.newEnd, base).toBe(result);
      const done = await extendSubscription(
        id,
        { ...input, reason: "motivo de prueba", expectedCurrentEnd: base, expectedNewEnd: result },
        { userId: admin.id },
        now,
      );
      expect(done, base).toMatchObject({ changed: true, currentEnd: result });
      expect((await subscriptionOf(id)).trial_ends_at.toISOString()).toBe(new Date(`${result}T23:59:59.999-03:00`).toISOString());
      expect((await extensionsOf(id))[0]).toMatchObject({ days, reason: "motivo de prueba", granted_by: admin.id });
    }
  });

  it("06.4 y período: vencido suma desde hoy y cambia la columna vigente", async () => {
    const { id } = await seed({ status: "activa", trialEndsAt: "2027-01-01T12:00:00-03:00", periodEnd: "2027-03-01T12:00:00-03:00" });
    const now = at("2027-03-10T12:00:00");
    const done = await extendSubscription(
      id,
      { mode: "days", value: 5, reason: "motivo de prueba", expectedCurrentEnd: "2027-03-01", expectedNewEnd: "2027-03-15" },
      { userId: admin.id },
      now,
    );
    expect(done).toEqual({ changed: true, currentEnd: "2027-03-15", daysLeft: 5, state: "activa" });
    const row = await subscriptionOf(id);
    expect(row.trial_ends_at.toISOString()).toBe("2027-01-01T15:00:00.000Z");
    expect(row.current_period_end.toISOString()).toBe("2027-03-16T02:59:59.999Z");
    const [saved] = await extensionsOf(id);
    expect(saved).toMatchObject({ days: 5 });
    expect(saved!.previous_end.toISOString()).toBe("2027-03-01T15:00:00.000Z");
    expect(saved!.new_end).toEqual(row.current_period_end);
  });

  it("06.6 y tope: fecha igual a la vigente, hoy + 3650 y hoy + 3651", async () => {
    const { id } = await seed({ trialEndsAt: "2027-03-20T12:00:00-03:00" });
    const now = at("2027-03-10T12:00:00");
    const date = (day: string) => previewExtension(id, { mode: "date", date: day }, now);
    await expect(date("2027-03-20")).rejects.toMatchObject({
      status: 400,
      fields: { date: "Elegí una fecha posterior al 20/03/2027." },
    });
    await expect(date("2037-03-08")).rejects.toMatchObject({ status: 400 });
    const done = await extendSubscription(
      id,
      { mode: "date", date: "2037-03-07", reason: "motivo de prueba", expectedCurrentEnd: "2027-03-20", expectedNewEnd: "2037-03-07" },
      { userId: admin.id },
      now,
    );
    expect(done).toMatchObject({ currentEnd: "2037-03-07", daysLeft: 3650 });
    expect((await extensionsOf(id))[0]).toMatchObject({ days: 3640 });
  });

  it("06.8: si cambió el día y con eso el resultado, no se guarda", async () => {
    const { id } = await seed({ trialEndsAt: "2027-03-01T12:00:00-03:00" });
    const input = { mode: "days" as const, value: 5, reason: "motivo de prueba", expectedCurrentEnd: "2027-03-01", expectedNewEnd: "2027-03-15" };
    await expect(extendSubscription(id, input, { userId: admin.id }, at("2027-03-11T00:00:00"))).rejects.toMatchObject({
      status: 409,
      code: "DATES_CHANGED",
    });
    expect(await extensionsOf(id)).toHaveLength(0);
    expect(await auditOf(id)).toHaveLength(0);
  });

  it("D-75: pasados 10 minutos, repetir ya no es un reintento", async () => {
    const { id } = await seed({ trialEndsAt: "2027-03-20T12:00:00-03:00" });
    const input = { mode: "days" as const, value: 5, reason: "motivo de prueba", expectedCurrentEnd: "2027-03-20", expectedNewEnd: "2027-03-25" };
    const run = (time: string, userId = admin.id) => extendSubscription(id, input, { userId }, at(`2027-03-10T${time}`));
    expect((await run("12:00:00")).changed).toBe(true);
    expect((await run("12:09:59")).changed).toBe(false);
    await expect(run("12:01:00", other.id)).rejects.toMatchObject({ code: "DATES_CHANGED" });
    await expect(run("12:10:00")).rejects.toMatchObject({ code: "DATES_CHANGED" });
    expect(await extensionsOf(id)).toHaveLength(1);
    expect(await auditOf(id)).toHaveLength(1);
  });
});

describe("extender", () => {
  it("doble toque, a la vez o después, es una sola extensión; otra pestaña recibe 409", async () => {
    const { id } = await seed({ days: 10 });
    const body = await extension(id, 7);
    const [a, b] = await Promise.all([post(extendRoute.POST, id, body), post(extendRoute.POST, id, body)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.json.changed, b.json.changed].sort()).toEqual([false, true]);
    expect((await post(extendRoute.POST, id, body)).json).toEqual({
      changed: false,
      state: "prueba",
      currentEnd: addDays(today(), 17),
      daysLeft: 17,
    });
    expect(await extensionsOf(id)).toHaveLength(1);
    expect(await auditOf(id)).toHaveLength(1);

    const stale = await post(extendRoute.POST, id, { ...body, value: 8, expectedNewEnd: addDays(today(), 18) });
    expect([stale.status, stale.json.error]).toEqual([409, { code: "DATES_CHANGED", message: "Las fechas cambiaron. Revisá y confirmá de nuevo." }]);
    const mismatch = await post(extendRoute.POST, id, { ...body, expectedCurrentEnd: addDays(today(), 17) });
    expect(mismatch.status).toBe(409);
  });

  it("06.11: un suspendido se extiende y sigue suspendido, sin tocar la página pública", async () => {
    const { id } = await seed({ days: -3, status: "suspendida" });
    vi.mocked(revalidateTag).mockClear();
    const response = await extend(id, 5);
    expect(response.json).toEqual({ changed: true, state: "suspendida", currentEnd: addDays(today(), 5), daysLeft: 5 });
    expect((await subscriptionOf(id)).status).toBe("suspendida");
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("datos inválidos: 400 con el campo, sin cambios ni registro", async () => {
    const { id } = await seed({ days: 10 });
    const before = await subscriptionOf(id);
    const base = await extension(id, 5);
    const bodies: [unknown, string][] = [
      [{ ...base, value: 0 }, "value"],
      [{ ...base, value: -1 }, "value"],
      [{ ...base, value: 1.5 }, "value"],
      [{ ...base, value: 366 }, "value"],
      [{ ...base, value: "5" }, "value"],
      [{ ...base, value: undefined }, "value"],
      [{ ...base, mode: "months", value: 25 }, "value"],
      [{ ...base, mode: "years" }, "mode"],
      [{ ...base, reason: undefined }, "reason"],
      [{ ...base, reason: "  abcd  " }, "reason"],
      [{ ...base, reason: "a".repeat(201) }, "reason"],
      [{ ...base, reason: "motivo\u0000malo" }, "reason"],
      [{ ...base, expectedCurrentEnd: "ayer" }, "expectedCurrentEnd"],
      [{ mode: "date", date: "", reason: base.reason, expectedCurrentEnd: base.expectedCurrentEnd, expectedNewEnd: base.expectedNewEnd }, "date"],
      [{ mode: "date", date: "2027-02-30", reason: base.reason, expectedCurrentEnd: base.expectedCurrentEnd, expectedNewEnd: base.expectedNewEnd }, "date"],
      [{ mode: "date", date: base.expectedCurrentEnd, reason: base.reason, expectedCurrentEnd: base.expectedCurrentEnd, expectedNewEnd: base.expectedNewEnd }, "date"],
    ];
    for (const [body, field] of bodies) {
      const response = await post(extendRoute.POST, id, body);
      expect([response.status, response.json.error.code], JSON.stringify(body)).toEqual([400, "VALIDATION_ERROR"]);
      expect(Object.keys(response.json.error.fields), JSON.stringify(body)).toContain(field);
    }
    for (const queryString of ["mode=days&value=0", "mode=days&value=-1", "mode=days&value=1.5", "mode=days&value=", "mode=days", "mode=months&value=25", "mode=date&date=", "mode=otra"]) {
      expect((await preview(id, queryString)).status, queryString).toBe(400);
    }
    expect(await subscriptionOf(id)).toEqual(before);
    expect(await auditOf(id)).toHaveLength(0);
    expect((await post(extendRoute.POST, id, { ...base, reason: `  ${"a".repeat(200)}  ` })).status).toBe(200);
  });
});

describe("suspender y reactivar", () => {
  it("efecto real: sin reservas y en solo lectura; reactivar lo devuelve; turnos intactos", async () => {
    const owner = await createOwner(sql);
    const { businessId, slug, cookie } = owner;
    const pro = await call((await import("@/app/api/v1/panel/professionals/route")).POST, {
      method: "POST",
      cookie,
      body: { displayName: "Staff" },
    });
    const staff = await createStaff(sql, owner, pro.json.id);
    const service = await call((await import("@/app/api/v1/panel/services/route")).POST, {
      method: "POST",
      cookie,
      body: { name: "Corte", durationMin: 30, priceCents: 800000, professionalIds: [pro.json.id] },
    });
    const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "18:00" }));
    await call((await import("@/app/api/v1/panel/professionals/[id]/schedule/route")).PUT, {
      method: "PUT",
      cookie,
      params: { id: pro.json.id },
      body: { weekly },
    });
    await sql`update business set published_at = now() where id = ${businessId}`;
    const day = addDays(today(), 3);
    const book = (time: string) =>
      call(publicAppointments.POST, {
        method: "POST",
        origin: null,
        params: { slug },
        body: {
          serviceId: service.json.id,
          professionalId: "any",
          startsAt: `${day}T${time}:00-03:00`,
          client: { name: "Cliente Ficticio", phone: "11 4000-9999" },
          acceptPrivacy: true,
          website: "",
        },
      });
    expect((await book("10:00")).status).toBe(201);
    const bookingOpen = async () => (await call(publicRoute.GET, { params: { slug }, origin: null })).json.bookingOpen;
    const ownerWrite = () => call(businessRoute.PATCH, { method: "PATCH", cookie, body: { name: "Nombre nuevo" } });
    const staffWrite = () =>
      call(timeOffRoute.POST, {
        method: "POST",
        cookie: staff.cookie,
        body: { professionalId: pro.json.id, allDay: true, date: addDays(day, 5), kind: "vacaciones" },
      });
    const turns = async () => (await snapshot(sql, businessId)).appointment;
    const before = await turns();
    const notifications = (await snapshot(sql, businessId)).notification;
    expect(await bookingOpen()).toBe(true);

    vi.mocked(revalidateTag).mockClear();
    const suspended = await suspend(businessId, "Pedido del dueño de prueba");
    expect(suspended.json).toEqual({ changed: true, state: "suspendida" });
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([[publicPageTag(businessId), { expire: 0 }]]);
    expect(await subscriptionOf(businessId)).toMatchObject({ status: "suspendida", suspended_reason: "Pedido del dueño de prueba" });
    expect(await bookingOpen()).toBe(false);
    const rejected = await book("11:00");
    expect([rejected.status, rejected.json.error.code]).toEqual([423, "BOOKING_UNAVAILABLE"]);
    for (const write of [ownerWrite, staffWrite]) {
      const response = await write();
      expect([response.status, response.json.error.code]).toEqual([403, "READ_ONLY"]);
    }
    // S-5: el motivo no llega al dueño ni al público.
    for (const [handler, options] of [
      [(await import("@/app/api/v1/panel/me/route")).GET, { cookie }],
      [businessRoute.GET, { cookie }],
      [publicRoute.GET, { params: { slug }, origin: null }],
    ] as const) {
      expect(JSON.stringify((await call(handler, options)).json)).not.toContain("Pedido del dueño de prueba");
    }
    expect(await turns()).toEqual(before);
    expect((await snapshot(sql, businessId)).notification).toEqual(notifications);

    vi.mocked(revalidateTag).mockClear();
    const again = await suspend(businessId, "Otro motivo distinto");
    expect(again.json).toEqual({ changed: false, state: "suspendida", message: "Este negocio ya estaba suspendido." });
    expect(await subscriptionOf(businessId)).toMatchObject({ suspended_reason: "Pedido del dueño de prueba" });
    expect(revalidateTag).not.toHaveBeenCalled();

    const back = await reactivate(businessId);
    expect(back.json).toEqual({ changed: true, state: "prueba", currentEnd: addDays(today(), 30), daysLeft: 30 });
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([[publicPageTag(businessId), { expire: 0 }]]);
    expect(await subscriptionOf(businessId)).toMatchObject({ status: "prueba", suspended_reason: null });
    expect(await turns()).toEqual(before);
    expect(await bookingOpen()).toBe(true);
    expect((await book("11:00")).status).toBe(201);
    expect((await ownerWrite()).status).toBe(200);
    expect((await staffWrite()).status).toBe(201);
    expect((await reactivate(businessId)).json).toEqual({ changed: false, message: "Este negocio no está suspendido." });
    expect(await auditOf(businessId)).toHaveLength(2);
  });

  it("03.8: reactivar no despausa las reservas; con período queda activa o vencida", async () => {
    const paused = await seed({ status: "suspendida", periodEnd: `${addDays(today(), -2)}T12:00:00-03:00` });
    await sql`update business set online_booking_enabled = false where id = ${paused.id}`;
    expect((await reactivate(paused.id, { reason: "Ya está todo bien" })).json).toMatchObject({ state: "vencida", daysLeft: -2 });
    expect((await subscriptionOf(paused.id)).status).toBe("activa");
    const [row] = await sql`select online_booking_enabled from business where id = ${paused.id}`;
    expect(row!.online_booking_enabled).toBe(false);
  });

  it("dos a la vez: un solo cambio y un solo registro", async () => {
    const { id } = await seed();
    const both = await Promise.all([suspend(id), suspend(id)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both.map((r) => r.json.changed).sort()).toEqual([false, true]);
    expect(await auditOf(id)).toHaveLength(1);
    const back = await Promise.all([reactivate(id), reactivate(id)]);
    expect(back.map((r) => r.json.changed).sort()).toEqual([false, true]);
    expect(await auditOf(id)).toHaveLength(2);
  });

  it("motivo: obligatorio al suspender, opcional al reactivar", async () => {
    const { id } = await seed();
    for (const body of [{}, { reason: "" }, { reason: "    " }, { reason: "abcd" }, { reason: "a".repeat(201) }, { reason: "a\u0007bcdef" }, { reason: 5 }]) {
      const response = await post(suspendRoute.POST, id, body);
      expect([response.status, Object.keys(response.json.error.fields)], JSON.stringify(body)).toEqual([400, ["reason"]]);
    }
    expect((await subscriptionOf(id)).status).toBe("prueba");
    expect((await suspend(id)).status).toBe(200);
    for (const body of [{ reason: "abcd" }, { reason: "a".repeat(201) }, { otra: 1 }]) {
      expect((await reactivate(id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await reactivate(id, { reason: "   " })).json.changed).toBe(true);
    const [last] = (await auditOf(id)).slice(-1);
    expect(last!.after).not.toHaveProperty("reason");
  });
});

describe("auditoría", () => {
  it("5 acciones, 5 registros correctos, sin IP, en el historial y en la auditoría (08.9)", async () => {
    const name = `Auditado ${randomBytes(4).toString("hex")}`;
    const { id } = await seed({ name, days: -2 });
    const end = (days: number) => addDays(today(), days);
    expect((await extend(id, 5)).status).toBe(200);
    await suspend(id, "Motivo de la primera");
    await reactivate(id);
    await extend(id, 2);
    await suspend(id, "Motivo de la segunda");

    const snap = (state: string, days: number) => ({ state, currentEnd: end(days) });
    const expected = [
      ["business.suspend", snap("prueba", 7), snap("suspendida", 7), "Motivo de la segunda"],
      ["business.extend", snap("prueba", 5), snap("prueba", 7), "Le regalo unos días"],
      ["business.reactivate", snap("suspendida", 5), snap("prueba", 5), null],
      ["business.suspend", snap("prueba", 5), snap("suspendida", 5), "Motivo de la primera"],
      ["business.extend", snap("prueba_vencida", -2), snap("prueba", 5), "Le regalo unos días"],
    ];
    const rows = await auditOf(id);
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row).toMatchObject({ actor_user_id: admin.id, target_table: "subscription", ip: null });

    const history = (await detail(id)).json.history;
    const items = (await audit(`businessId=${id}`)).json.items;
    for (const found of [history, items]) {
      expect(found.map((h: Record<string, unknown>) => [h.action, h.before, h.after, h.reason])).toEqual(expected);
      expect(found[0].actor).toEqual({ name: "Director de Prueba", email: admin.email });
      expect(found[0].at).toMatch(/-03:00$/);
    }
    expect(items[0]).toMatchObject({ business: { id, name }, target: null });
    const listed = (await audit(`businessId=${id}&type=negocios`)).json;
    expect(listed.total).toBe(5);
    expect(listed.businesses).toContainEqual({ id, name });
    expect((await audit(`businessId=${id}&type=invitaciones`)).json.total).toBe(0);
  });

  it.each([
    ["extender", "business.extend"],
    ["suspender", "business.suspend"],
    ["reactivar", "business.reactivate"],
  ])("si la auditoría falla, %s no se hace (D-74)", async (label, action) => {
    const { id } = await seed({ status: label === "reactivar" ? "suspendida" : "prueba" });
    const body = label === "extender" ? await extension(id) : { reason: "motivo de prueba" };
    const handler = { extender: extendRoute.POST, suspender: suspendRoute.POST, reactivar: reactivateRoute.POST }[label]!;
    const before = await subscriptionOf(id);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await sql.unsafe(`create function romper_auditoria() returns trigger language plpgsql as
      $$ begin raise exception 'auditoria caida'; end $$`);
    await sql.unsafe(`create trigger romper_auditoria before insert on admin_audit_log
      for each row when (new.action = '${action}') execute function romper_auditoria()`);
    try {
      const response = await post(handler, id, body);
      expect([response.status, response.json.error]).toEqual([500, { code: "INTERNAL", message: "Algo salió mal. Probá de nuevo." }]);
    } finally {
      await sql.unsafe("drop trigger romper_auditoria on admin_audit_log");
      await sql.unsafe("drop function romper_auditoria");
      logged.mockRestore();
    }
    expect(await subscriptionOf(id)).toEqual(before);
    expect(await extensionsOf(id)).toHaveLength(0);
    expect(await auditOf(id)).toHaveLength(0);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect((await post(handler, id, body)).status).toBe(200);
  });

  it("lista blanca: nunca IP, tokens ni links; acción desconocida sin valores (08.4, 08.11)", async () => {
    const { id } = await seed();
    const secrets = { ip: "203.0.113.99", token: "tok-secreto-123", link: "https://x.example/secreto", password: "clave-secreta" };
    const insert = (action: string, targetId: string, after: Record<string, string>) =>
      sql`insert into admin_audit_log (actor_user_id, action, business_id, target_table, target_id, before, after, ip)
        values ('anonimo', ${action}, ${id}, 'x', ${targetId}, ${sql.json(after)}, ${sql.json(after)}, ${secrets.ip})`;
    const after = { email: "invitado@example.com", status: "cancelada", reason: "motivo", ...secrets };
    await insert("owner_invitation.cancel", "x", after);
    await insert("algo.nuevo", "x", after);
    await insert("admin.access_denied", "GET /api/v1/admin/businesses", after);
    const response = await audit(`businessId=${id}`);
    for (const secret of Object.values(secrets)) expect(JSON.stringify(response.json)).not.toContain(secret);
    const [denied, unknown, cancel] = response.json.items;
    expect(denied).toMatchObject({ actor: null, before: null, after: { method: "GET", path: "/api/v1/admin/businesses" }, reason: null });
    expect(unknown).toMatchObject({ action: "algo.nuevo", before: null, after: null, reason: null });
    expect(cancel).toMatchObject({ after: { email: "invitado@example.com", status: "cancelada" }, reason: "motivo" });
  });

  it("filtros por tipo y por fecha argentina, de a 50", async () => {
    const { id } = await seed();
    const add = (action: string, at: string, targetId = "x", after: Record<string, string> = {}) =>
      sql`insert into admin_audit_log (actor_user_id, action, business_id, target_table, target_id, after, created_at)
        values (${admin.id}, ${action}, ${id}, 'x', ${targetId}, ${sql.json(after)}, ${at})`;
    await add("business.suspend", "2025-05-09T23:59:59-03:00");
    await add("business.suspend", "2025-05-10T00:00:00-03:00");
    await add("owner_invitation.create", "2025-05-10T23:59:59-03:00");
    await add("access_request.discard", "2025-05-11T00:00:00-03:00");
    await add("super_admin.create", "2025-05-11T10:00:00-03:00");
    await add("admin.access_denied", "2025-05-11T11:00:00-03:00", "GET /api/v1/admin/audit");
    const times = async (query: string) =>
      (await audit(`businessId=${id}&${query}`)).json.items.map((i: { at: string }) => i.at.slice(0, 19));
    expect(await times("from=2025-05-10&to=2025-05-10")).toEqual(["2025-05-10T23:59:59", "2025-05-10T00:00:00"]);
    expect(await times("to=2025-05-09")).toEqual(["2025-05-09T23:59:59"]);
    expect(await times("from=2025-05-11")).toHaveLength(3);
    const total = async (type: string) => (await audit(`businessId=${id}&type=${type}`)).json.total;
    expect([await total("negocios"), await total("invitaciones"), await total("super_admin"), await total("denegados"), await total("todos")]).toEqual([2, 2, 1, 1, 6]);

    const wrong = await audit("from=2025-05-11&to=2025-05-10");
    expect([wrong.status, wrong.json.error.message]).toEqual([400, "Revisá las fechas."]);
    for (const query of ["from=ayer", "to=9999-12-31", "type=x", "businessId=1", "page=0"]) {
      expect((await audit(query)).status, query).toBe(400);
    }

    for (let i = 0; i < 50; i += 1) await add("business.extend", "2025-06-01T10:00:00-03:00");
    const first = (await audit(`businessId=${id}`)).json;
    expect([first.total, first.pages, first.pageSize, first.items.length]).toEqual([56, 2, 50, 50]);
    const last = (await audit(`businessId=${id}&page=9`)).json;
    expect([last.page, last.items.length]).toEqual([2, 6]);
    expect(new Set([...first.items, ...last.items].map((i: { id: number }) => i.id)).size).toBe(56);
  });
});

describe("privacidad: ningún dato de clientes finales (05.7, S-2)", () => {
  it("ni valores ni ids de cliente o turno en ninguna respuesta de /api/v1/admin", async () => {
    const owner = await createOwner(sql);
    const unique = randomBytes(5).toString("hex");
    const secret = {
      name: `ClienteSecreto ${unique}`,
      phone: "+5491187654321",
      email: `cliente-${unique}@example.com`,
      comment: `comentario-${unique}`,
      note: `nota-${unique}`,
    };
    const [pro] = await sql<{ id: string }[]>`select id from professional where business_id = ${owner.businessId} limit 1`;
    const [service] = await sql<{ id: string }[]>`
      insert into service (business_id, name, duration_min, price_cents) values (${owner.businessId}, 'Corte', 30, 100) returning id`;
    const [client] = await sql<{ id: string }[]>`
      insert into client (business_id, name, phone_e164, email, internal_note)
      values (${owner.businessId}, ${secret.name}, ${secret.phone}, ${secret.email}, ${secret.note}) returning id`;
    const starts = `${addDays(today(), 1)}T10:00:00-03:00`;
    const ends = `${addDays(today(), 1)}T10:30:00-03:00`;
    const [appointment] = await sql<{ id: string }[]>`
      insert into appointment (business_id, client_id, client_name, client_email, client_comment, professional_id, service_id,
        starts_at, ends_at, occupied_until, duration_min, price_cents, source)
      values (${owner.businessId}, ${client!.id}, ${secret.name}, ${secret.email}, ${secret.comment}, ${pro!.id}, ${service!.id},
        ${starts}, ${ends}, ${ends}, 30, 100, 'online') returning id`;
    const id = owner.businessId;
    const responses = [
      await list(""),
      await list(`q=${owner.slug}`),
      await list(`q=${encodeURIComponent(secret.name)}`),
      await detail(id),
      await preview(id, "mode=days&value=3"),
      await extend(id, 3),
      await suspend(id),
      await detail(id),
      await reactivate(id),
      await audit(""),
      await audit(`businessId=${id}`),
      await get(adminRequests.GET, "/api/v1/admin/access-requests"),
      await get(adminInvitations.GET, "/api/v1/admin/owner-invitations"),
    ];
    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 200));
    expect(responses[2]!.json.items).toEqual([]);
    const body = JSON.stringify(responses.map((r) => r.json));
    for (const value of [...Object.values(secret), secret.phone.slice(-8), client!.id, appointment!.id]) {
      expect(body).not.toContain(value);
    }
  });
});
