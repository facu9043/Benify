import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as activeBusiness from "@/app/api/v1/panel/active-business/route";
import * as business from "@/app/api/v1/panel/business/route";
import * as brand from "@/app/api/v1/panel/business/brand/route";
import * as preview from "@/app/api/v1/panel/business/brand/preview/route";
import * as images from "@/app/api/v1/panel/business/images/[kind]/route";
import * as slugCheck from "@/app/api/v1/panel/business/slug-check/route";
import * as me from "@/app/api/v1/panel/me/route";
import * as professionals from "@/app/api/v1/panel/professionals/route";
import * as professional from "@/app/api/v1/panel/professionals/[id]/route";
import * as invite from "@/app/api/v1/panel/professionals/[id]/invite/route";
import * as photo from "@/app/api/v1/panel/professionals/[id]/photo/route";
import * as schedule from "@/app/api/v1/panel/professionals/[id]/schedule/route";
import * as professionalServices from "@/app/api/v1/panel/professionals/[id]/services/route";
import * as services from "@/app/api/v1/panel/services/route";
import * as service from "@/app/api/v1/panel/services/[id]/route";
import * as serviceProfessionals from "@/app/api/v1/panel/services/[id]/professionals/route";
import * as timeOff from "@/app/api/v1/panel/time-off/route";
import * as timeOffItem from "@/app/api/v1/panel/time-off/[id]/route";
import * as agenda from "@/app/api/v1/panel/agenda/route";
import * as appointments from "@/app/api/v1/panel/appointments/route";
import * as appointmentItem from "@/app/api/v1/panel/appointments/[id]/route";
import * as appointmentCancel from "@/app/api/v1/panel/appointments/[id]/cancel/route";
import * as appointmentMove from "@/app/api/v1/panel/appointments/[id]/move/route";
import * as appointmentAttendance from "@/app/api/v1/panel/appointments/[id]/attendance/route";
import * as lookup from "@/app/api/v1/panel/client-lookup/route";
import * as clients from "@/app/api/v1/panel/clients/route";
import * as clientFile from "@/app/api/v1/panel/clients/[id]/route";
import * as cancelFuture from "@/app/api/v1/panel/clients/[id]/cancel-future/route";
import * as anonymize from "@/app/api/v1/panel/clients/[id]/anonymize/route";
import * as resend from "@/app/api/v1/panel/notifications/[id]/resend/route";
import * as notices from "@/app/api/v1/panel/notifications/route";
import * as noticesRead from "@/app/api/v1/panel/notifications/read/route";
import * as noticesCount from "@/app/api/v1/panel/notifications/unread-count/route";
import * as accept from "@/app/api/v1/invitations/[token]/accept/route";
import * as acceptOwner from "@/app/api/v1/owner-invitations/[token]/accept/route";
import { openSql, type Sql } from "../db/helpers";
import { createPopulated, createStaff, newSlug, snapshot, withTurn } from "./fixtures";
import { call, ensurePlan, resetLimits, type CallOptions } from "./helpers";

type Owner = Awaited<ReturnType<typeof withTurn<Awaited<ReturnType<typeof createPopulated>>>>>;

let sql: Sql;
let a: Owner;
let b: Owner;
let staff: { cookie: string };

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  a = await withTurn(sql, await createPopulated(sql));
  b = await withTurn(sql, await createPopulated(sql));
  const spare = await call(professionals.POST, { method: "POST", cookie: a.cookie, body: { displayName: "Staff" } });
  staff = await createStaff(sql, a, spare.json.id);
  await resetLimits(sql);
});
afterAll(async () => {
  await sql.end();
});

const png = () => {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]), "x.png");
  return form;
};

interface Route {
  id: string;
  handler: Parameters<typeof call>[0];
  method: string;
  /** Pedido de la sesión de A apuntando a recursos de `target`. */
  options: (target: Owner) => Omit<CallOptions, "cookie" | "method">;
  /** El recurso se identifica con un id del cliente: con ids de B tiene que dar 404. */
  byId?: boolean;
  /** Reservada al dueño (o, si se apunta a otro profesional del negocio, a él). */
  ownerOnly?: boolean;
}

const define = (
  id: string,
  handler: Route["handler"],
  options: Route["options"] = () => ({}),
  flags: Pick<Route, "byId" | "ownerOnly"> = {},
): Route => ({ id, handler, method: id.split(" ")[0]!, options, ...flags });

const owner = { ownerOnly: true };
const ownerById = { ownerOnly: true, byId: true };
const id = (value: string) => ({ params: { id: value } });

const ROUTES: Route[] = [
  define("GET business", business.GET, undefined, owner),
  define("PATCH business", business.PATCH, () => ({ body: { name: "Cambiado" } }), owner),
  define("POST business/brand/preview", preview.POST, () => ({ body: { brandColor: "#1d4ed8" } }), owner),
  define("PUT business/brand", brand.PUT, () => ({ body: { brandColor: "#e7000b" } }), owner),
  define("PUT business/images/[kind]", images.PUT, () => ({ params: { kind: "logo" }, form: png() }), owner),
  define("DELETE business/images/[kind]", images.DELETE, () => ({ params: { kind: "cover" } }), owner),
  define("GET services", services.GET),
  define("POST services", services.POST, (t) => ({
    body: { name: "Intruso", durationMin: 30, priceCents: 1, professionalIds: [t.professionalId] },
  }), ownerById),
  define("GET services/[id]", service.GET, (t) => id(t.serviceId), ownerById),
  define("PATCH services/[id]", service.PATCH, (t) => ({ ...id(t.serviceId), body: { name: "Robado" } }), ownerById),
  define("DELETE services/[id]", service.DELETE, (t) => id(t.serviceId), ownerById),
  define("PUT services/[id]/professionals", serviceProfessionals.PUT, (t) => ({
    ...id(t.serviceId),
    body: { professionalIds: [] },
  }), ownerById),
  define("GET professionals", professionals.GET),
  define("POST professionals", professionals.POST, () => ({ body: { displayName: "Nuevo" } }), owner),
  define("GET professionals/[id]", professional.GET, (t) => id(t.professionalId), ownerById),
  define("PATCH professionals/[id]", professional.PATCH, (t) => ({
    ...id(t.professionalId),
    body: { displayName: "Robado" },
  }), ownerById),
  define("PUT professionals/[id]/photo", photo.PUT, (t) => ({ ...id(t.professionalId), form: png() }), ownerById),
  define("DELETE professionals/[id]/photo", photo.DELETE, (t) => id(t.professionalId), ownerById),
  define("GET professionals/[id]/schedule", schedule.GET, (t) => id(t.professionalId), ownerById),
  define("PUT professionals/[id]/schedule", schedule.PUT, (t) => ({
    ...id(t.professionalId),
    body: { weekly: [{ weekday: 1, start: "09:00", end: "10:00" }] },
  }), ownerById),
  define("POST professionals/[id]/invite", invite.POST, (t) => ({
    ...id(t.professionalId),
    body: { email: "intruso@example.com" },
  }), ownerById),
  define("PUT professionals/[id]/services", professionalServices.PUT, (t) => ({
    ...id(t.professionalId),
    body: { serviceIds: [] },
  }), ownerById),
  define("GET time-off", timeOff.GET, () => ({ path: "/api/v1/panel/time-off?from=2027-01-01&to=2027-01-31" })),
  define("POST time-off", timeOff.POST, (t) => ({
    body: { professionalId: t.professionalId, allDay: true, date: "2027-01-05", kind: "bloqueo" },
  }), ownerById),
  define("DELETE time-off/[id]", timeOffItem.DELETE, (t) => id(t.timeOffId), ownerById),
  // Panel de la etapa 8. La tabla de permisos completa está en panel.test.ts.
  define("GET agenda", agenda.GET, () => ({ path: "/api/v1/panel/agenda?from=2027-01-04&days=7" })),
  define("POST appointments", appointments.POST, (t) => ({
    body: {
      client: { name: "Intruso", phone: "11 5555-9999" },
      serviceId: t.serviceId,
      professionalId: t.professionalId,
      startsAt: "2027-01-05T10:00:00-03:00",
    },
  }), ownerById),
  define("GET appointments/[id]", appointmentItem.GET, (t) => id(t.appointmentId), ownerById),
  define("POST appointments/[id]/cancel", appointmentCancel.POST, (t) => ({
    ...id(t.appointmentId),
    body: { version: "x" },
  }), ownerById),
  define("POST appointments/[id]/move", appointmentMove.POST, (t) => ({
    ...id(t.appointmentId),
    body: { version: "x", professionalId: t.professionalId, startsAt: "2027-01-05T11:00:00-03:00" },
  }), ownerById),
  define("POST appointments/[id]/attendance", appointmentAttendance.POST, (t) => ({
    ...id(t.appointmentId),
    body: { version: "x", value: "asistio" },
  }), ownerById),
  define("POST notifications/[id]/resend", resend.POST, (t) => ({
    ...id(t.notificationId),
    body: { version: "x" },
  }), ownerById),
  // Campanita (revisión v1). Sus casos propios están en avisos.test.ts.
  define("GET notifications", notices.GET, undefined, owner),
  define("GET notifications/unread-count", noticesCount.GET, undefined, owner),
  define("POST notifications/read", noticesRead.POST, () => ({ body: { all: true } }), owner),
  define("GET client-lookup", lookup.GET, () => ({ path: "/api/v1/panel/client-lookup?q=Ajeno" })),
  define("GET clients", clients.GET, undefined, owner),
  define("GET clients/[id]", clientFile.GET, (t) => id(t.clientId), ownerById),
  define("PATCH clients/[id]", clientFile.PATCH, (t) => ({ ...id(t.clientId), body: { name: "Robado" } }), ownerById),
  define("POST clients/[id]/cancel-future", cancelFuture.POST, (t) => ({
    ...id(t.clientId),
    body: { appointments: [{ id: t.appointmentId, version: "x" }] },
  }), ownerById),
  define("POST clients/[id]/anonymize", anonymize.POST, (t) => ({
    ...id(t.clientId),
    body: { confirm: true },
  }), ownerById),
];

/** Sin negocio activo: actúan sobre el usuario y tienen sus propias pruebas. */
const SESSION_ROUTES = [
  "POST business",
  "GET business/slug-check",
  "GET me",
  "PUT active-business",
  "POST invitations/[token]/accept",
  "POST owner-invitations/[token]/accept",
];
const SESSION_HANDLERS = [business.POST, slugCheck.GET, me.GET, activeBusiness.PUT, accept.POST, acceptOwner.POST];

/** Super-admin con 2FA: sin negocio; el guard y sus 404 se prueban en duenos.test.ts y admin-negocios.test.ts. */
const ADMIN_ROUTES = [
  "GET admin/access-requests",
  "POST admin/access-requests/[id]/invite",
  "POST admin/access-requests/[id]/discard",
  "GET admin/owner-invitations",
  "POST admin/owner-invitations",
  "POST admin/owner-invitations/[id]/resend",
  "POST admin/owner-invitations/[id]/cancel",
  "GET admin/audit",
  "GET admin/businesses",
  "GET admin/businesses/[id]",
  "GET admin/businesses/[id]/extension-preview",
  "POST admin/businesses/[id]/extend",
  "POST admin/businesses/[id]/suspend",
  "POST admin/businesses/[id]/reactivate",
];

/** Sin sesión: el negocio sale del slug (publico.test.ts) o del token (invitacion.test.ts). */
const PUBLIC_ROUTES = [
  "POST access-requests",
  "GET owner-invitations/[token]",
  "POST owner-invitations/[token]/activate",
  "GET invitations/[token]",
  "GET manage/[token]",
  "GET manage/[token]/availability",
  "POST manage/[token]/cancel",
  "POST manage/[token]/reschedule",
  "GET public/[slug]",
  "GET public/[slug]/availability",
  "POST public/[slug]/appointments",
];

function declaredRoutes(): string[] {
  const root = path.join(process.cwd(), "src/app/api/v1");
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "route.ts")
    .flatMap((file) => {
      const source = readFileSync(path.join(root, file), "utf8");
      const name = path.dirname(file).replaceAll("\\", "/").replace(/^panel\//, "");
      return [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => `${m[1]} ${name}`);
    });
}

it("todas las rutas de /api/v1 están cubiertas acá", () => {
  expect(declaredRoutes().sort()).toEqual([...ROUTES.map((r) => r.id), ...SESSION_ROUTES, ...ADMIN_ROUTES, ...PUBLIC_ROUTES].sort());
  expect(SESSION_HANDLERS).toHaveLength(SESSION_ROUTES.length);
});

const run = (route: Route, cookie: string | undefined, target: Owner, extra: Partial<CallOptions> = {}) =>
  call(route.handler, { method: route.method, cookie, ...route.options(target), ...extra });

describe("aislamiento entre negocios", () => {
  it.each(ROUTES.filter((r) => r.byId))("$id con ids de B da 404 y no cambia nada", async (route) => {
    await resetLimits(sql);
    const [beforeA, beforeB] = [await snapshot(sql, a.businessId), await snapshot(sql, b.businessId)];
    const response = await run(route, a.cookie, b);
    expect(response.status, JSON.stringify(response.json)).toBe(404);
    expect(response.json.error.code).toBe("NOT_FOUND");
    expect(await snapshot(sql, b.businessId)).toEqual(beforeB);
    expect(await snapshot(sql, a.businessId)).toEqual(beforeA);
  });

  it.each(ROUTES.filter((r) => !r.byId))("$id sin id nunca devuelve ni toca datos de B", async (route) => {
    const before = await snapshot(sql, b.businessId);
    const response = await run(route, a.cookie, b);
    const body = JSON.stringify(response.json);
    for (const secret of [b.businessId, b.slug, b.serviceId, b.professionalId, b.timeOffId, b.clientId, b.appointmentId]) {
      expect(body ?? "").not.toContain(secret);
    }
    expect(await snapshot(sql, b.businessId)).toEqual(before);
  });

  it("asignar a un profesional propio servicios de B da 404 y no cambia nada", async () => {
    const [beforeA, beforeB] = [await snapshot(sql, a.businessId), await snapshot(sql, b.businessId)];
    for (const serviceIds of [[b.serviceId], [a.serviceId, b.serviceId]]) {
      const response = await call(professionalServices.PUT, {
        method: "PUT",
        cookie: a.cookie,
        params: { id: a.professionalId },
        body: { serviceIds },
      });
      expect(response.status).toBe(404);
    }
    expect(await snapshot(sql, a.businessId)).toEqual(beforeA);
    expect(await snapshot(sql, b.businessId)).toEqual(beforeB);
  });

  it("un businessId en el cuerpo se rechaza", async () => {
    const response = await call(business.PATCH, {
      method: "PATCH",
      cookie: a.cookie,
      body: { businessId: b.businessId, name: "X y Z" },
    });
    expect(response.status).toBe(400);
  });

  it("elegir como activo un negocio ajeno da 404 y no cambia la sesión", async () => {
    const response = await call(activeBusiness.PUT, {
      method: "PUT",
      cookie: a.cookie,
      body: { businessId: b.businessId },
    });
    expect(response.status).toBe(404);
    expect((await call(me.GET, { cookie: a.cookie })).json.activeBusinessId).toBe(a.businessId);
  });

  it("un negocio activo sin membresía no sirve aunque esté en la sesión", async () => {
    await sql`update session set active_business_id = ${b.businessId} where user_id = ${a.id}`;
    try {
      const response = await call(services.GET, { cookie: a.cookie });
      expect([response.status, response.json.error.code]).toEqual([409, "NO_ACTIVE_BUSINESS"]);
      expect((await call(me.GET, { cookie: a.cookie })).json.activeBusinessId).toBeNull();
    } finally {
      await sql`update session set active_business_id = ${a.businessId} where user_id = ${a.id}`;
    }
  });

  it("un id mal formado responde 404, no 500", async () => {
    const response = await call(service.PATCH, { method: "PATCH", cookie: a.cookie, body: {}, params: { id: "1 or 1" } });
    expect(response.status).toBe(404);
  });
});

describe("roles, sesión y Origin", () => {
  it.each(ROUTES.filter((r) => r.ownerOnly))("$id: un profesional recibe 403", async (route) => {
    const before = await snapshot(sql, a.businessId);
    const response = await run(route, staff.cookie, a);
    expect(response.status, JSON.stringify(response.json)).toBe(403);
    expect(await snapshot(sql, a.businessId)).toEqual(before);
  });

  it.each(ROUTES)("$id: sin sesión da 401", async (route) => {
    const response = await run(route, undefined, a);
    expect([response.status, response.json.error.code]).toEqual([401, "UNAUTHENTICATED"]);
  });

  it("las rutas de sesión sin cookie dan 401", async () => {
    for (const [index, handler] of SESSION_HANDLERS.entries()) {
      const method = SESSION_ROUTES[index]!.split(" ")[0]!;
      const body = method === "GET" ? undefined : {};
      const response = await call(handler as Route["handler"], { method, body, params: { token: "x" } });
      expect(response.status, SESSION_ROUTES[index]).toBe(401);
    }
  });

  const mutations = [
    ...ROUTES.filter((r) => r.method !== "GET"),
    define("POST business", business.POST, () => ({ body: {} })),
    define("PUT active-business", activeBusiness.PUT, (t) => ({ body: { businessId: t.businessId } })),
    define("POST invitations/[token]/accept", accept.POST, () => ({ params: { token: "x" } })),
  ];

  it.each(mutations)("$id: sin Origin propio da 403 y no cambia nada", async (route) => {
    const before = await snapshot(sql, a.businessId);
    for (const origin of [null, "http://evil.example", "http://localhost:3101", "null"]) {
      const response = await run(route, a.cookie, a, { origin });
      expect([response.status, response.json.error.code], String(origin)).toEqual([403, "FORBIDDEN"]);
    }
    expect(await snapshot(sql, a.businessId)).toEqual(before);
  });
});

describe("D-41: horario semanal del profesional", () => {
  const weekly = [{ weekday: 2, start: "10:00", end: "14:00" }];
  const read = (professionalId: string) => call(schedule.GET, { cookie: staff.cookie, params: { id: professionalId } });
  const write = (professionalId: string) =>
    call(schedule.PUT, { method: "PUT", cookie: staff.cookie, params: { id: professionalId }, body: { weekly } });
  const staffProfessionalId = async () => {
    const [row] = await sql<{ professional_id: string }[]>`
      select professional_id from membership where business_id = ${a.businessId} and role = 'profesional'`;
    return row!.professional_id;
  };

  it("lee y edita el suyo", async () => {
    const own = await staffProfessionalId();
    const saved = await write(own);
    expect([saved.status, saved.json]).toEqual([200, { weekly }]);
    expect((await read(own)).json).toEqual({ weekly });
  });

  it.each([
    ["otro profesional del negocio", () => a.professionalId, 403],
    ["un profesional de otro negocio", () => b.professionalId, 404],
  ] as const)("sobre %s recibe %i y no cambia nada", async (_label, target, status) => {
    const before = [await snapshot(sql, a.businessId), await snapshot(sql, b.businessId)];
    expect([(await read(target())).status, (await write(target())).status]).toEqual([status, status]);
    expect([await snapshot(sql, a.businessId), await snapshot(sql, b.businessId)]).toEqual(before);
  });
});

describe("negocio suspendido: panel en solo lectura (pregunta K)", () => {
  let s: Owner;
  let sStaff: { cookie: string };
  let staffProfessionalId: string;
  let ownBlockId: string;
  // Calcular la vista previa no guarda nada; marcar avisos es la única escritura permitida (N-7).
  const allowed = ["POST business/brand/preview", "POST notifications/read"];
  const writes = ROUTES.filter((r) => r.method !== "GET" && !allowed.includes(r.id));
  const block = (cookie: string) =>
    call(timeOff.POST, {
      method: "POST",
      cookie,
      body: { professionalId: staffProfessionalId, allDay: true, date: "2031-01-01", kind: "bloqueo" },
    });
  const setStatus = (status: string) =>
    sql`update subscription set status = ${status}::subscription_status where business_id = ${s.businessId}`;

  beforeAll(async () => {
    await resetLimits(sql);
    s = await withTurn(sql, await createPopulated(sql));
    const spare = await call(professionals.POST, { method: "POST", cookie: s.cookie, body: { displayName: "Staff" } });
    staffProfessionalId = spare.json.id;
    sStaff = await createStaff(sql, s, staffProfessionalId);
    ownBlockId = (await block(sStaff.cookie)).json.id;
    await setStatus("suspendida");
    await resetLimits(sql);
  });

  it.each(writes)("$id: 403 READ_ONLY y no cambia nada", async (route) => {
    const before = await snapshot(sql, s.businessId);
    const response = await run(route, s.cookie, s);
    expect([response.status, response.json.error.code]).toEqual([403, "READ_ONLY"]);
    expect(await snapshot(sql, s.businessId)).toEqual(before);
  });

  it.each(ROUTES.filter((r) => r.method === "GET" || allowed.includes(r.id)))(
    "$id: sigue respondiendo 200",
    async (route) => {
      expect((await run(route, s.cookie, s)).status).toBe(200);
    },
  );

  it("D-42: me y el negocio avisan la suspensión, al dueño y al profesional", async () => {
    for (const cookie of [s.cookie, sStaff.cookie]) {
      const memberships = (await call(me.GET, { cookie })).json.memberships as { businessId: string; suspended: boolean }[];
      expect(memberships.find((m) => m.businessId === s.businessId)!.suspended).toBe(true);
    }
    expect((await call(business.GET, { cookie: s.cookie })).json.suspended).toBe(true);
  });

  it("el profesional lee su horario pero no lo edita", async () => {
    const options = { cookie: sStaff.cookie, params: { id: staffProfessionalId } };
    expect((await call(schedule.GET, options)).status).toBe(200);
    const saved = await call(schedule.PUT, { ...options, method: "PUT", body: { weekly: [] } });
    expect([saved.status, saved.json.error.code]).toEqual([403, "READ_ONLY"]);
  });

  it("el profesional tampoco puede crear ni borrar sus bloqueos", async () => {
    const created = await block(sStaff.cookie);
    const removed = await call(timeOffItem.DELETE, { method: "DELETE", cookie: sStaff.cookie, params: { id: ownBlockId } });
    expect([created.json.error.code, removed.json.error.code]).toEqual(["READ_ONLY", "READ_ONLY"]);
    expect((await call(services.GET, { cookie: sStaff.cookie })).status).toBe(200);
  });

  it("el usuario puede cambiar de negocio, pero no dar de alta otro (DIR-01)", async () => {
    const chosen = await call(activeBusiness.PUT, { method: "PUT", cookie: s.cookie, body: { businessId: s.businessId } });
    expect(chosen.status).toBe(200);
    const create = () =>
      call(business.POST, {
        method: "POST",
        cookie: s.cookie,
        body: { name: "Otro negocio", slug: newSlug(), category: "otro", phone: "11 5555-0000" },
      });
    expect((await create()).json.error.code).toBe("OWNER_SUSPENDED");
    // Uno creado antes de la suspensión no la hereda.
    await setStatus("activa");
    expect((await create()).status).toBe(201);
    await setStatus("suspendida");
    expect((await run(writes[0]!, s.cookie, s)).status).toBe(200);
    await call(activeBusiness.PUT, { method: "PUT", cookie: s.cookie, body: { businessId: s.businessId } });
  });

  it.each(["prueba", "activa", "vencida"])("con estado %s y la prueba vencida no se bloquea", async (status) => {
    await setStatus(status);
    await sql`update subscription set trial_ends_at = now() - interval '90 days' where business_id = ${s.businessId}`;
    const response = await call(business.PATCH, { method: "PATCH", cookie: s.cookie, body: { name: `Sigo ${status}` } });
    expect([response.status, response.json.suspended]).toEqual([200, false]);
    const memberships = (await call(me.GET, { cookie: s.cookie })).json.memberships as { businessId: string; suspended: boolean }[];
    expect(memberships.find((m) => m.businessId === s.businessId)!.suspended).toBe(false);
  });
});
