import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as accessRequests from "@/app/api/v1/access-requests/route";
import * as adminRequests from "@/app/api/v1/admin/access-requests/route";
import * as adminDiscard from "@/app/api/v1/admin/access-requests/[id]/discard/route";
import * as adminInvite from "@/app/api/v1/admin/access-requests/[id]/invite/route";
import * as adminInvitations from "@/app/api/v1/admin/owner-invitations/route";
import * as adminCancel from "@/app/api/v1/admin/owner-invitations/[id]/cancel/route";
import * as adminResend from "@/app/api/v1/admin/owner-invitations/[id]/resend/route";
import * as acceptRoute from "@/app/api/v1/owner-invitations/[token]/accept/route";
import * as activateRoute from "@/app/api/v1/owner-invitations/[token]/activate/route";
import * as previewRoute from "@/app/api/v1/owner-invitations/[token]/route";
import * as businessRoute from "@/app/api/v1/panel/business/route";
import * as meRoute from "@/app/api/v1/panel/me/route";
import { AdminBootstrapError, createSuperAdmin, EMAIL_TAKEN, SUPER_ADMIN_EXISTS } from "@/server/admin-bootstrap";
import { auth } from "@/server/auth";
import { emailSender, setEmailSender, type EmailSender } from "@/server/email";
import { hashToken } from "@/server/repos/invitations";
import { createAccount, totpFromUri } from "../e2e/support/owners";
import { openSql, type Sql } from "../db/helpers";
import { urlAs } from "../db/roles-url";
import { createOwner, createStaff, newSlug } from "./fixtures";
import {
  authCall,
  call,
  createSessionUser,
  ensurePlan,
  invited,
  newEmail,
  ORIGIN,
  outbox,
  PASSWORD,
  resetLimits,
  sessionCookie,
  signIn,
} from "./helpers";
import type { PwnedMode } from "./setup";

const pwned = globalThis as unknown as { pwnedMode: PwnedMode; pwnedPassword?: string };

let sql: Sql;
let admin: { id: string; email: string; cookie: string; totpURI: string; backupCodes: string[]; oldCookie: string };

/** Junta las cookies de una respuesta (p. ej. la del desafío de 2FA). */
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((c) => !/Max-Age=0/i.test(c))
    .map((c) => c.split(";")[0])
    .join("; ");

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  await resetLimits(sql);
  const email = newEmail();
  const id = await createAccount(sql, { email, password: PASSWORD, isSuperAdmin: true, canOwnBusiness: false });
  // Sesión creada solo con contraseña, antes de configurar el 2FA: no debe valer nunca como admin.
  const oldCookie = sessionCookie((await signIn(email)).response);
  const setup = sessionCookie((await signIn(email)).response);
  const enabled = await authCall("/two-factor/enable", { password: PASSWORD }, { cookie: setup });
  expect(enabled.status, JSON.stringify(enabled.json)).toBe(200);
  const verified = await authCall("/two-factor/verify-totp", { code: totpFromUri(enabled.json.totpURI) }, { cookie: setup });
  expect(verified.status, JSON.stringify(verified.json)).toBe(200);
  admin = {
    id,
    email,
    cookie: sessionCookie(verified.response),
    totpURI: enabled.json.totpURI,
    backupCodes: enabled.json.backupCodes,
    oldCookie,
  };
});
afterAll(async () => {
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  pwned.pwnedMode = "ok";
  vi.restoreAllMocks();
});

const mailsTo = (email: string) => outbox().filter((m) => m.to === email);
const tokenOf = (email: string) =>
  mailsTo(email)
    .at(-1)!
    .text.match(/\/invitacion-negocio\/([A-Za-z0-9_-]{43})/)![1]!;
const userRow = async (email: string) =>
  (
    await sql<{ id: string; name: string; email_verified: boolean; can_own_business: boolean; is_super_admin: boolean }[]>`
      select id, name, email_verified, can_own_business, is_super_admin from "user" where email = ${email}`
  )[0];
const count = async (table: string) => (await sql<{ n: number }[]>`select count(*)::int as n from ${sql(table)}`)[0]!.n;

const post = (handler: Parameters<typeof call>[0], body: unknown, cookie = admin.cookie, params?: Record<string, string>) =>
  call(handler, { method: "POST", cookie, body, params });
const get = (handler: Parameters<typeof call>[0], path: string, cookie?: string) => call(handler, { path, cookie });

const invite = (email: string, name?: string) => post(adminInvitations.POST, { email, ...(name ? { name } : {}) });
async function invitedOwner(email = newEmail(), name?: string) {
  const response = await invite(email, name);
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  const stored = email.toLowerCase();
  return { email: stored, id: response.json.id as string, token: tokenOf(stored) };
}
const preview = (token: string) => call(previewRoute.GET, { params: { token }, origin: null });
const activate = (token: string, body: unknown = { name: "Amigo", password: PASSWORD }) =>
  call(activateRoute.POST, { method: "POST", body, params: { token } });
const accept = (token: string, cookie: string) => call(acceptRoute.POST, { method: "POST", cookie, params: { token } });
const me = async (cookie: string) => (await get(meRoute.GET, "/api/v1/panel/me", cookie)).json;
const createBusiness = (cookie: string) =>
  call(businessRoute.POST, {
    method: "POST",
    cookie,
    body: { name: "Barbería", slug: newSlug(), category: "barberia", phone: "11 5555-0000" },
  });

const request = (over: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  call(accessRequests.POST, {
    method: "POST",
    headers,
    body: { name: "Juan Pérez", email: newEmail(), businessName: "La Navaja", category: "barberia", website: "", ...over },
  });
const requestsOf = (email: string) => sql`select * from access_request where email = ${email} order by created_at`;

describe("registro cerrado (CA-01)", () => {
  it("sin invitación: mismo código y cuerpo con email nuevo, existente y con campos extra; ni cuenta ni email", async () => {
    const existing = newEmail();
    await createAccount(sql, { email: existing });
    const fresh = newEmail();
    const extra = newEmail();
    const before = [await count("user"), outbox().length];
    const attempts = [
      await authCall("/sign-up/email", { name: "X", email: fresh, password: PASSWORD }),
      await authCall("/sign-up/email", { name: "X", email: existing, password: PASSWORD }),
      await authCall("/sign-up/email", {
        name: "X",
        email: extra,
        password: PASSWORD,
        invited: true,
        canOwnBusiness: true,
        can_own_business: true,
        isSuperAdmin: true,
        emailVerified: true,
      }),
    ];
    for (const response of attempts) {
      expect([response.status, response.json]).toEqual([403, attempts[0]!.json]);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect(attempts[0]!.json.code).toBe("INVITATION_REQUIRED");
    expect([await count("user"), outbox().length]).toEqual(before);
  });

  it("un email mal formado sigue dando 400, como antes", async () => {
    const response = await authCall("/sign-up/email", { name: "X", email: "no-es-email", password: PASSWORD });
    expect(response.status).toBe(400);
  });

  it("el hook de la base frena la creación aunque se llame a la API del servidor", async () => {
    const email = newEmail();
    await expect(auth.api.signUpEmail({ body: { email, name: "X", password: PASSWORD } })).rejects.toMatchObject({
      body: { code: "INVITATION_REQUIRED" },
    });
    expect(await userRow(email)).toBeUndefined();
  });

  it("con invitación de profesional vigente crea la cuenta, sin habilitación de dueño aunque la pida", async () => {
    const email = newEmail();
    const invitationToken = await invited(email);
    const up = await authCall("/sign-up/email", {
      name: "Pro",
      email: email.toUpperCase(),
      password: PASSWORD,
      canOwnBusiness: true,
      invitationToken,
    });
    expect(up.status, JSON.stringify(up.json)).toBe(200);
    expect(JSON.stringify(up.json)).not.toContain(invitationToken);
    const [stored] = await sql`select to_jsonb(u) as row from "user" u where email = ${email}`;
    expect(JSON.stringify(stored)).not.toContain(invitationToken);
    expect(await userRow(email)).toMatchObject({ can_own_business: false, is_super_admin: false, email_verified: false });
    expect(mailsTo(email).map((m) => m.subject)).toEqual(["Confirmá tu email en BENi"]);
  });

  it.each([
    ["vencida", "expires_at = now() - interval '1 second'"],
    ["usada", "accepted_at = now()"],
  ])("con una invitación de profesional %s no crea nada", async (_label, change) => {
    const email = newEmail();
    const invitationToken = await invited(email);
    await sql.unsafe(`update invitation set ${change} where email = $1`, [email]);
    const up = await authCall("/sign-up/email", { name: "Pro", email, password: PASSWORD, invitationToken });
    expect([up.status, up.json.code]).toEqual([403, "INVITATION_REQUIRED"]);
    expect(await userRow(email)).toBeUndefined();
  });

  it("sin el token propio, un email invitado responde igual que uno sin invitación (D-62)", async () => {
    const email = newEmail();
    const registered = newEmail();
    const own = await invited(email);
    await invited(registered);
    await createAccount(sql, { email: registered });
    const foreign = await invited(newEmail());
    const attempt = async (address: string, invitationToken?: unknown) => {
      await resetLimits(sql);
      return authCall("/sign-up/email", { name: "X", email: address, password: PASSWORD, invitationToken });
    };
    const before = [await count("user"), outbox().length];
    const baseline = await attempt(newEmail());
    const attempts = [
      await attempt(email),
      await attempt(registered),
      await attempt(email, foreign),
      await attempt(newEmail(), own),
      await attempt(email, randomBytes(32).toString("base64url")),
      await attempt(email, ""),
      await attempt(email, [own]),
      await attempt(email, hashToken(own)),
    ];
    for (const response of attempts) {
      expect([response.status, response.json]).toEqual([403, baseline.json]);
      expect([...response.headers.entries()]).toEqual([...baseline.headers.entries()]);
    }
    expect(baseline.json.code).toBe("INVITATION_REQUIRED");
    expect([await count("user"), outbox().length]).toEqual(before);
    expect((await attempt(email, own)).status).toBe(200);
  });

  it("canOwnBusiness e isSuperAdmin tampoco se cambian con update-user", async () => {
    const user = await createSessionUser(sql, "Pro", false);
    for (const body of [{ canOwnBusiness: true }, { isSuperAdmin: true }]) {
      expect((await authCall("/update-user", body, { cookie: user.cookie })).status).toBe(400);
    }
    expect(await userRow(user.email)).toMatchObject({ can_own_business: false, is_super_admin: false });
  });

  it("recuperar la contraseña de un invitado que no aceptó responde igual y no crea nada (CA-14.4)", async () => {
    const { email } = await invitedOwner();
    const sent = outbox().length;
    const asked = await authCall("/request-password-reset", { email });
    const other = await authCall("/request-password-reset", { email: newEmail() });
    expect([asked.status, asked.json]).toEqual([other.status, other.json]);
    expect(outbox().length).toBe(sent);
    expect(await userRow(email)).toBeUndefined();
  });
});

describe("pedidos de acceso (CA-02)", () => {
  beforeEach(async () => {
    await sql`delete from access_request`;
  });

  const processed = async () =>
    (await sql<{ count: number }[]>`select count from app_rate_limit where key = 'access-request-global'`)[0]?.count ?? 0;

  it("el tope global cuenta guardados, repetidos y de dueño; no los inválidos ni la trampa (D-62, D-64)", async () => {
    const owner = await createOwner(sql);
    await resetLimits(sql);
    vi.stubEnv("ACCESS_REQUEST_HOURLY_CAP", "4");
    try {
      const email = newEmail();
      expect((await request({ name: "a" })).status).toBe(400);
      for (const over of [{ email }, { email }, { email: owner.email }, {}]) {
        expect((await request(over)).status).toBe(202);
      }
      expect(await count("access_request")).toBe(2);
      expect(await processed()).toBe(4);
      const full = await request();
      expect([full.status, full.json.error.code]).toEqual([429, "TOO_MANY_REQUESTS"]);
      expect(Number(full.headers.get("retry-after"))).toBeGreaterThan(3500);
      expect(await count("access_request")).toBe(2);
      // Con el tope lleno la trampa sigue igual que un pedido aceptado y no lo mueve.
      await sql`delete from app_rate_limit where key like 'access-request:%'`; // cupo del origen, aparte
      expect((await request({ website: "x" })).status).toBe(202);
      expect(await processed()).toBe(5);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("nuevo, repetido, de un dueño y con trampa responden igual y sin email", async () => {
    const owner = await createOwner(sql);
    await resetLimits(sql);
    const email = newEmail();
    const sent = outbox().length;
    const responses = [
      await request({ email, name: "Primero" }),
      await request({ email: `  ${email.toUpperCase()} `, name: "Segundo" }),
      await request({ email: owner.email }),
      await request({ website: "http://spam.example" }),
    ];
    for (const response of responses) {
      expect([response.status, response.json]).toEqual([202, {}]);
      expect([...response.headers.entries()]).toEqual([...responses[0]!.headers.entries()]);
    }
    expect(await count("access_request")).toBe(1);
    expect((await requestsOf(email))[0]).toMatchObject({ name: "Primero", status: "nuevo" });
    expect(outbox().length).toBe(sent);
    expect(await userRow(email)).toBeUndefined();
  });

  it("de una cuenta que no es dueña sí se guarda (PA-1); tras resolverse se puede pedir otra vez", async () => {
    const staff = await createSessionUser(sql);
    expect((await request({ email: staff.email })).status).toBe(202);
    await sql`update access_request set status = 'descartado' where email = ${staff.email}`;
    expect((await request({ email: staff.email })).status).toBe(202);
    expect((await requestsOf(staff.email)).map((r) => r.status)).toEqual(["descartado", "nuevo"]);
  });

  it("datos inválidos: 400 con el campo y no guarda", async () => {
    for (const [over, field] of [
      [{ name: "a" }, "name"],
      [{ email: "no-es-email" }, "email"],
      [{ businessName: "x".repeat(81) }, "businessName"],
      [{ category: "otra-cosa" }, "category"],
      [{ name: "Juan\nPérez" }, "name"],
    ] as const) {
      const response = await request(over);
      expect([response.status, response.json.error.code], field).toEqual([400, "VALIDATION_ERROR"]);
      expect(Object.keys(response.json.error.fields)).toContain(field);
    }
    expect(await count("access_request")).toBe(0);
  });

  it("exige Origin propio", async () => {
    const response = await call(accessRequests.POST, { method: "POST", origin: "http://otro.example", body: {} });
    expect(response.status).toBe(403);
  });

  it("40 pedidos con trampa no agotan el tope global (SEG-INV-01)", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    try {
      for (let i = 0; i < 40; i += 1) {
        const trap = await request({ website: "x" }, { "x-real-ip": `10.30.${i}.1` });
        expect([trap.status, trap.json]).toEqual([202, {}]);
      }
      expect(await processed()).toBe(0);
      expect(await count("access_request")).toBe(0);
      expect((await request({}, { "x-real-ip": "10.31.0.1" })).status).toBe(202);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ["IPv4 /24", ["203.0.113.1", "203.0.113.2", "203.0.113.77", "203.0.113.128", "203.0.113.200", "203.0.113.255"], "203.0.114.1"],
    ["IPv6 /64", ["2001:db8:1:2::1", "2001:db8:1:2::2", "2001:0DB8:0001:0002:ffff::1", "2001:db8:1:2:a:b:c:d", "2001:db8:1:2::9", "2001:db8:1:2:ffff:ffff:ffff:ffff"], "2001:db8:1:3::1"],
  ])("el límite por origen es por red, %s: 5 por hora, la trampa incluida", async (_label, same, other) => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    try {
      const statuses: number[] = [];
      for (const [i, ip] of same.entries()) {
        statuses.push((await request(i === 0 ? { website: "x" } : {}, { "x-real-ip": ip })).status);
      }
      expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
      expect((await request({}, { "x-real-ip": other })).status).toBe(202);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("tope global: 100 envíos simultáneos dejan 30, y con el tope lleno repetido y nuevo responden igual", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    try {
      const ip = (i: number) => ({ "x-real-ip": `10.20.${i}.1` }); // una red por envío
      const responses = await Promise.all(Array.from({ length: 100 }, (_, i) => request({}, ip(i))));
      expect(responses.filter((r) => r.status === 202)).toHaveLength(30);
      expect(responses.filter((r) => r.status === 429)).toHaveLength(70);
      expect(await count("access_request")).toBe(30);

      const [saved] = await sql<{ email: string }[]>`select email from access_request limit 1`;
      const repeated = await request({ email: saved!.email }, ip(150));
      const fresh = await request({}, ip(151));
      const trap = await request({ website: "x" }, ip(152));
      expect([repeated.status, repeated.json.error]).toEqual([429, fresh.json.error]);
      expect([trap.status, trap.json]).toEqual([202, {}]);
      expect(fresh.json.error).toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: "Estamos recibiendo muchos pedidos. Probá de nuevo en un rato.",
      });
      // Pasada la hora vuelve a entrar.
      await sql`update app_rate_limit set window_start = window_start - interval '61 minutes' where key = 'access-request-global'`;
      expect((await request({}, ip(153))).status).toBe(202);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("el tiempo de respuesta no distingue los casos (medición)", async () => {
    const owner = await createOwner(sql);
    const email = newEmail();
    await resetLimits(sql);
    await request({ email });
    const cases: Record<string, () => Record<string, unknown>> = {
      nuevo: () => ({}),
      repetido: () => ({ email }),
      duenio: () => ({ email: owner.email }),
      trampa: () => ({ website: "x" }),
    };
    const times: Record<string, number[]> = {};
    for (let round = 0; round < 8; round += 1) {
      for (const [label, over] of Object.entries(cases)) {
        await resetLimits(sql);
        const start = performance.now();
        expect((await request(over())).status).toBe(202);
        (times[label] ??= []).push(performance.now() - start);
      }
    }
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    const medians = Object.entries(times).map(([label, values]) => [label, Math.round(median(values))] as const);
    console.info(`[medicion] POST access-requests, mediana ms (n=8): ${JSON.stringify(Object.fromEntries(medians))}`);
    const all = medians.map(([, ms]) => ms);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(395);
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(40);
  });
});

describe("guard de super-admin (CA-03)", () => {
  const routes: [string, Parameters<typeof call>[0], "GET" | "POST"][] = [
    ["pedidos", adminRequests.GET, "GET"],
    ["invitar pedido", adminInvite.POST, "POST"],
    ["descartar", adminDiscard.POST, "POST"],
    ["invitaciones", adminInvitations.GET, "GET"],
    ["invitar", adminInvitations.POST, "POST"],
    ["reenviar", adminResend.POST, "POST"],
    ["cancelar", adminCancel.POST, "POST"],
  ];
  const run = (handler: Parameters<typeof call>[0], method: string, cookie?: string) =>
    call(handler, {
      method,
      cookie,
      path: "/api/v1/admin/x",
      params: { id: randomUUID() },
      body: method === "POST" ? { email: newEmail(), reason: "motivo de prueba" } : undefined,
    });

  it("sin sesión, dueño y profesional: 404 en todo, nada cambia y queda registrado", async () => {
    const owner = await createOwner(sql);
    const spare = await call((await import("@/app/api/v1/panel/professionals/route")).POST, {
      method: "POST",
      cookie: owner.cookie,
      body: { displayName: "Staff" },
    });
    const staff = await createStaff(sql, owner, spare.json.id);
    const before = [await count("owner_invitation"), outbox().length];
    for (const [label, cookie] of [["anónimo"], ["dueño", owner.cookie], ["profesional", staff.cookie]] as const) {
      await resetLimits(sql);
      for (const [name, handler, method] of routes) {
        const response = await run(handler, method, cookie);
        expect([response.status, response.json.error.code], `${label} ${name}`).toEqual([404, "NOT_FOUND"]);
      }
    }
    expect([await count("owner_invitation"), outbox().length]).toEqual(before);
    const denied = await sql`select actor_user_id, target_id from admin_audit_log where action = 'admin.access_denied'`;
    expect(denied.map((r) => r.actor_user_id)).toEqual(expect.arrayContaining(["anonimo", owner.id, staff.id]));
  });

  it("super-admin sin 2FA: 403 TWO_FACTOR_REQUIRED", async () => {
    const email = newEmail();
    await createAccount(sql, { email, password: PASSWORD, isSuperAdmin: true });
    const cookie = sessionCookie((await signIn(email)).response);
    for (const [name, handler, method] of routes) {
      const response = await run(handler, method, cookie);
      expect([response.status, response.json.error.code], name).toEqual([403, "TWO_FACTOR_REQUIRED"]);
    }
  });

  it("una sesión hecha solo con contraseña antes de configurar el 2FA no sirve (CA-03.5)", async () => {
    const response = await get(adminRequests.GET, "/api/v1/admin/access-requests", admin.oldCookie);
    expect([response.status, response.json.error.code]).toEqual([401, "UNAUTHENTICATED"]);
    expect((await get(adminRequests.GET, "/api/v1/admin/access-requests", admin.cookie)).status).toBe(200);
  });

  it("una sesión de más de 12 h no sirve para administrar y hay que volver a ingresar (SEG-INV-02)", async () => {
    const login = async () => {
      await resetLimits(sql);
      await sql`update two_factor set locked_until = null, failed_verification_count = 0 where user_id = ${admin.id}`;
      const challenge = cookiesOf((await signIn(admin.email)).response);
      const verified = await authCall("/two-factor/verify-totp", { code: totpFromUri(admin.totpURI) }, { cookie: challenge });
      expect(verified.status, JSON.stringify(verified.json)).toBe(200);
      return sessionCookie(verified.response);
    };
    const cookie = await login();
    const age = (interval: string) =>
      sql`update session set created_at = now() - ${interval}::interval
        where token = ${decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!}`;

    expect((await age("11 hours 59 minutes")).count).toBe(1);
    expect((await get(adminRequests.GET, "/api/v1/admin/access-requests", cookie)).status).toBe(200);
    await age("12 hours 1 minute");
    for (const [name, handler, method] of routes) {
      const response = await run(handler, method, cookie);
      expect([response.status, response.json.error.code], name).toEqual([401, "UNAUTHENTICATED"]);
    }
    // Sigue siendo una sesión para todo lo demás; volver a ingresar devuelve el acceso.
    expect((await get(meRoute.GET, "/api/v1/panel/me", cookie)).status).toBe(200);
    expect((await get(adminRequests.GET, "/api/v1/admin/access-requests", await login())).status).toBe(200);
  });

  it("los rechazos se registran hasta 200 por hora en total; después se sigue rechazando sin registrar (SEG-INV-07)", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    try {
      const denied = async () =>
        (await sql<{ n: number }[]>`select count(*)::int as n from admin_audit_log where action = 'admin.access_denied'`)[0]!.n;
      const hit = async (ip: string) => {
        const response = await call(adminRequests.GET, { path: "/api/v1/admin/x", headers: { "x-real-ip": ip } });
        expect([response.status, response.json.error.code]).toEqual([404, "NOT_FOUND"]);
      };
      await sql`insert into app_rate_limit (key, count, window_start) values ('admin-denied-global', 198, now())`;
      const before = await denied();
      for (let i = 0; i < 6; i += 1) await hit(`10.40.${i}.1`);
      expect((await denied()) - before).toBe(2);
      await sql`update app_rate_limit set window_start = window_start - interval '61 minutes' where key = 'admin-denied-global'`;
      await hit("10.41.0.1");
      expect((await denied()) - before).toBe(3);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("el super-admin no puede crear un negocio aunque tenga la habilitación (SEG-INV-05)", async () => {
    await sql`update "user" set can_own_business = true where id = ${admin.id}`;
    try {
      expect(await me(admin.cookie)).toMatchObject({ canCreateBusiness: false, createBlockedReason: "invitation_required" });
      const response = await createBusiness(admin.cookie);
      expect([response.status, response.json.error.code]).toEqual([403, "OWNER_INVITATION_REQUIRED"]);
    } finally {
      await sql`update "user" set can_own_business = false where id = ${admin.id}`;
    }
  });

  it("el ingreso pide el código: sin él no hay sesión; con él sí, y no se puede confiar en el dispositivo", async () => {
    const first = await signIn(admin.email);
    expect(first.json).toMatchObject({ twoFactorRedirect: true });
    expect(cookiesOf(first.response)).not.toContain("session_token=");
    const challenge = cookiesOf(first.response);
    const verified = await authCall(
      "/two-factor/verify-totp",
      { code: totpFromUri(admin.totpURI), trustDevice: true },
      { cookie: challenge },
    );
    expect(verified.status, JSON.stringify(verified.json)).toBe(200);
    expect(cookiesOf(verified.response)).not.toContain("trust_device");
    const cookie = sessionCookie(verified.response);
    expect((await get(adminRequests.GET, "/api/v1/admin/access-requests", cookie)).status).toBe(200);
  });

  it("un código de respaldo entra una sola vez (CA-03.6)", async () => {
    const use = async () => {
      await resetLimits(sql);
      const challenge = cookiesOf((await signIn(admin.email)).response);
      return authCall("/two-factor/verify-backup-code", { code: admin.backupCodes[0] }, { cookie: challenge });
    };
    const ok = await use();
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((await get(adminRequests.GET, "/api/v1/admin/access-requests", sessionCookie(ok.response))).status).toBe(200);
    expect((await use()).status).toBe(401);
  });

  it("5 códigos errados frenan la cuenta 10 minutos, también con el código correcto (CA-03.3)", async () => {
    const attempt = async (code: string) => {
      await resetLimits(sql);
      const challenge = cookiesOf((await signIn(admin.email)).response);
      return authCall("/two-factor/verify-totp", { code }, { cookie: challenge });
    };
    const wrong = () => (totpFromUri(admin.totpURI) === "000000" ? "111111" : "000000");
    await sql`update two_factor set locked_until = null, failed_verification_count = 0 where user_id = ${admin.id}`;
    for (let i = 0; i < 5; i += 1) expect((await attempt(wrong())).status).toBe(401);
    const locked = await attempt(totpFromUri(admin.totpURI));
    expect([locked.status, locked.json.code]).toEqual([429, "ACCOUNT_TEMPORARILY_LOCKED"]);
    const [{ seconds }] = await sql<{ seconds: number }[]>`
      select extract(epoch from (locked_until - now()))::int as seconds from two_factor where user_id = ${admin.id}`;
    expect(seconds).toBeGreaterThan(9 * 60);
    expect(seconds).toBeLessThanOrEqual(10 * 60);
    await sql`update two_factor set locked_until = null, failed_verification_count = 0 where user_id = ${admin.id}`;
  });
});

describe("invitar, reenviar y cancelar (HU-INV-05..07)", () => {
  it("crea la invitación, manda el email y no crea cuenta; en la base no queda el token", async () => {
    const email = newEmail();
    const response = await invite(email.toUpperCase(), "Carlos");
    expect([response.status, response.json]).toEqual([
      201,
      { id: expect.any(String), email, hasAccount: false, expiresAt: expect.stringMatching(/-03:00$/) },
    ]);
    const [mail] = mailsTo(email);
    expect(mail!.subject).toBe("Te invitaron a BENi");
    expect(mail!.text).toContain("Hola Carlos,");
    expect(mail!.text).toContain("para crear tu cuenta");
    expect(mail!.text).toContain("vence en 24 horas");
    expect(mail!.html).toContain(`${ORIGIN}/invitacion-negocio/${tokenOf(email)}`);
    expect(await userRow(email)).toBeUndefined();
    const [row] = await sql`select token_hash, send_status, expires_at - last_sent_at as ttl from owner_invitation where email = ${email}`;
    expect(row).toMatchObject({ token_hash: hashToken(tokenOf(email)), send_status: "enviado" });
    const audit = await sql`select action, before, after from admin_audit_log where target_id = ${response.json.id}`;
    expect(audit).toEqual([{ action: "owner_invitation.create", before: null, after: { email, status: "pendiente" } }]);
    expect(JSON.stringify(audit)).not.toContain(tokenOf(email));
  });

  it("email inválido, repetida, de un dueño y de una cuenta que no es dueña", async () => {
    const bad = await invite("nada");
    expect([bad.status, bad.json.error.fields.email]).toEqual([400, "Ingresá un email válido."]);

    const { email } = await invitedOwner();
    const again = await invite(email.toUpperCase());
    expect([again.status, again.json.error.code]).toEqual([409, "INVITATION_EXISTS"]);
    await sql`update owner_invitation set expires_at = now() - interval '1 hour' where email = ${email}`;
    expect((await invite(email)).json.error.code).toBe("INVITATION_EXISTS");

    const owner = await createOwner(sql);
    const taken = await invite(owner.email);
    expect([taken.status, taken.json.error]).toEqual([409, expect.objectContaining({ code: "ALREADY_OWNER" })]);
    expect(mailsTo(owner.email).map((m) => m.subject)).not.toContain("Te invitaron a BENi");

    const staff = await createSessionUser(sql, "Pro", false);
    const ok = await invite(staff.email);
    expect([ok.status, ok.json.hasAccount]).toEqual([201, true]);
    expect(mailsTo(staff.email).at(-1)!.text).toContain("ingresá con tu contraseña de siempre");
  });

  it("dos envíos simultáneos: una invitación y un email (CA-06.8)", async () => {
    const email = newEmail();
    const results = await Promise.all([invite(email), invite(email)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(mailsTo(email)).toHaveLength(1);
    expect(await sql`select 1 from owner_invitation where email = ${email}`).toHaveLength(1);
  });

  it("desde un pedido: lo pasa a invitado y precarga; resuelto no se repite", async () => {
    await sql`delete from access_request`;
    const email = newEmail();
    await request({ email, name: "Ana Gómez", businessName: "Uñas Ana", category: "unas" });
    const list = await get(adminRequests.GET, "/api/v1/admin/access-requests", admin.cookie);
    expect(list.json.counts).toEqual({ nuevo: 1, invitado: 0, descartado: 0 });
    expect(list.json.items[0]).toMatchObject({ email, status: "nuevo", hasAccount: false, invitation: null });
    const { id } = list.json.items[0];

    const results = await Promise.all([
      post(adminInvite.POST, undefined, admin.cookie, { id }),
      post(adminInvite.POST, undefined, admin.cookie, { id }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.json.error.code).toBe("ALREADY_RESOLVED");
    expect(mailsTo(email)).toHaveLength(1);
    expect(mailsTo(email)[0]!.text).toContain("Hola Ana Gómez,");
    expect((await preview(tokenOf(email))).json).toEqual({
      email,
      name: "Ana Gómez",
      hasAccount: false,
      businessName: "Uñas Ana",
      category: "unas",
    });
    const invitedList = await get(adminRequests.GET, "/api/v1/admin/access-requests?status=invitado", admin.cookie);
    expect(invitedList.json.items[0]).toMatchObject({ invitation: { status: "pendiente", sendStatus: "enviado" } });
    const late = await post(adminDiscard.POST, { reason: "ya no" + " va" }, admin.cookie, { id });
    expect([late.status, late.json.error.code]).toEqual([409, "ALREADY_RESOLVED"]);

    const done = await activate(tokenOf(email), { name: "Ana", password: PASSWORD });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const cookie = sessionCookie(done.response);
    expect((await me(cookie)).ownerInvitationPrefill).toEqual({ businessName: "Uñas Ana", category: "unas" });
    expect((await createBusiness(cookie)).status).toBe(201);
    expect((await me(cookie)).ownerInvitationPrefill).toBeNull();
  });

  it("invitar directo resuelve el pedido nuevo del mismo email (CA-06.7)", async () => {
    await sql`delete from access_request`;
    const email = newEmail();
    await request({ email });
    await invitedOwner(email);
    const [row] = await requestsOf(email);
    expect(row).toMatchObject({ status: "invitado", owner_invitation_id: expect.any(String) });
    expect((await preview(tokenOf(email))).json).toMatchObject({ name: "Juan Pérez", businessName: "La Navaja" });
  });

  it("un pedido con invitación pendiente o de un dueño sigue nuevo (CA-05.6)", async () => {
    await sql`delete from access_request`;
    const { email } = await invitedOwner();
    await request({ email });
    const [row] = await requestsOf(email);
    const response = await post(adminInvite.POST, undefined, admin.cookie, { id: row!.id });
    expect([response.status, response.json.error.code]).toEqual([409, "INVITATION_EXISTS"]);
    expect((await requestsOf(email))[0]!.status).toBe("nuevo");
    expect(mailsTo(email)).toHaveLength(1);
  });

  it("descartar pide motivo, no avisa y se audita", async () => {
    await sql`delete from access_request`;
    const email = newEmail();
    await request({ email });
    const [row] = await requestsOf(email);
    const short = await post(adminDiscard.POST, { reason: "  no  " }, admin.cookie, { id: row!.id });
    expect([short.status, Object.keys(short.json.error.fields)]).toEqual([400, ["reason"]]);
    expect((await post(adminDiscard.POST, { reason: "No es un negocio" }, admin.cookie, { id: row!.id })).status).toBe(204);
    expect((await requestsOf(email))[0]).toMatchObject({ status: "descartado", discard_reason: "No es un negocio", resolved_by: admin.id });
    expect(mailsTo(email)).toHaveLength(0);
    const [audit] = await sql`select action, after from admin_audit_log where target_id = ${row!.id}`;
    expect(audit).toMatchObject({ action: "access_request.discard", after: { status: "descartado", reason: "No es un negocio" } });
  });

  it("si el email no sale: 502, nunca 'enviada', queda para reenviar", async () => {
    const working = emailSender();
    const email = newEmail();
    vi.spyOn(console, "error").mockImplementation(() => {});
    setEmailSender({ send: async () => { throw new Error("proveedor caído"); } } satisfies EmailSender);
    let id: string;
    try {
      const response = await invite(email);
      expect([response.status, response.json.error.code]).toEqual([502, "EMAIL_FAILED"]);
      const list = await get(adminInvitations.GET, "/api/v1/admin/owner-invitations?status=pendiente", admin.cookie);
      const row = list.json.items.find((i: { email: string }) => i.email === email);
      expect(row).toMatchObject({ status: "pendiente", sendStatus: "fallido" });
      id = row.id;
    } finally {
      setEmailSender(working);
    }
    expect((await post(adminResend.POST, undefined, admin.cookie, { id })).status).toBe(200);
    const [row] = await sql`select send_status from owner_invitation where id = ${id}`;
    expect(row!.send_status).toBe("enviado");
  });

  it("un envío colgado corta a los 5 s con 502", async () => {
    const working = emailSender();
    vi.spyOn(console, "error").mockImplementation(() => {});
    setEmailSender({ send: () => new Promise<void>(() => {}) });
    try {
      const start = Date.now();
      expect((await invite(newEmail())).json.error.code).toBe("EMAIL_FAILED");
      expect(Date.now() - start).toBeGreaterThanOrEqual(4900);
      expect(Date.now() - start).toBeLessThan(8000);
    } finally {
      setEmailSender(working);
    }
  });

  it("reenviar mata el link anterior; el cuarto reenvío en la hora se frena y el último sigue valiendo", async () => {
    const { email, id, token } = await invitedOwner();
    const tokens = [token];
    for (let i = 0; i < 3; i += 1) {
      expect((await post(adminResend.POST, undefined, admin.cookie, { id })).status).toBe(200);
      tokens.push(tokenOf(email));
    }
    const fourth = await post(adminResend.POST, undefined, admin.cookie, { id });
    expect([fourth.status, fourth.json.error.message]).toEqual([429, "Ya enviamos un email hace poco. Esperá unos minutos para reenviar."]);
    expect(new Set(tokens).size).toBe(4);
    for (const old of tokens.slice(0, 3)) expect((await preview(old)).status).toBe(404);
    expect((await preview(tokens[3]!)).status).toBe(200);
  });

  it("cancelar pide motivo, saca de la lista y mata el link; después 409 NOT_PENDING y se puede invitar de nuevo", async () => {
    const { email, id, token } = await invitedOwner();
    expect((await post(adminCancel.POST, { reason: "no" }, admin.cookie, { id })).status).toBe(400);
    expect((await post(adminCancel.POST, { reason: "Email equivocado" }, admin.cookie, { id })).status).toBe(204);
    expect((await preview(token)).status).toBe(404);
    for (const [handler, body] of [[adminCancel.POST, { reason: "Otra vez" }], [adminResend.POST, undefined]] as const) {
      const response = await post(handler, body, admin.cookie, { id });
      expect([response.status, response.json.error.code]).toEqual([409, "NOT_PENDING"]);
    }
    const list = await get(adminInvitations.GET, "/api/v1/admin/owner-invitations", admin.cookie);
    expect(list.json.items.map((i: { id: string }) => i.id)).not.toContain(id);
    expect((await invite(email)).status).toBe(201);
  });
});

describe("el link (HU-INV-08, 09, 11)", () => {
  it("abrirlo 10 veces no lo gasta", async () => {
    const { token } = await invitedOwner();
    for (let i = 0; i < 10; i += 1) expect((await preview(token)).status).toBe(200);
    expect((await activate(token)).status).toBe(200);
  });

  it("vencido (borde 24 h), cancelado, usado, reemplazado, incompleto e inventado: la misma respuesta", async () => {
    const age = (id: string, interval: string) => sql`
      update owner_invitation set last_sent_at = now() - ${interval}::interval,
        expires_at = now() - ${interval}::interval + interval '24 hours' where id = ${id}`;
    const alive = await invitedOwner();
    await age(alive.id, "23 hours 59 minutes");
    expect((await preview(alive.token)).status).toBe(200);
    await age(alive.id, "24 hours 1 minute");

    const cancelled = await invitedOwner();
    await post(adminCancel.POST, { reason: "Cancelada en prueba" }, admin.cookie, { id: cancelled.id });
    const used = await invitedOwner();
    expect((await activate(used.token)).status).toBe(200);
    const replaced = await invitedOwner();
    await post(adminResend.POST, undefined, admin.cookie, { id: replaced.id });

    const dead = [alive.token, cancelled.token, used.token, replaced.token, "abc", randomBytes(32).toString("base64url")];
    const answers = [];
    for (const token of dead) {
      await resetLimits(sql);
      const start = performance.now();
      const seen = await preview(token);
      expect(performance.now() - start).toBeGreaterThanOrEqual(145);
      const activated = await activate(token);
      const accepted = await accept(token, admin.cookie);
      answers.push(seen.json);
      expect([seen.status, activated.status, accepted.status]).toEqual([404, 404, 404]);
      expect(activated.json).toEqual(seen.json);
      expect(accepted.json).toEqual(seen.json);
    }
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  it("activar: cuenta verificada y habilitada, con sesión, sin otro email, auditada; el email ajeno se ignora", async () => {
    const { email, id, token } = await invitedOwner();
    const intruder = newEmail();
    const done = await activate(token, { name: "  Mi Amigo ", password: PASSWORD, email: intruder });
    expect([done.status, done.json]).toEqual([200, { next: "/panel/alta" }]);
    expect(await userRow(email)).toMatchObject({ name: "Mi Amigo", email_verified: true, can_own_business: true, is_super_admin: false });
    expect(await userRow(intruder)).toBeUndefined();
    expect(mailsTo(email).map((m) => m.subject)).toEqual(["Te invitaron a BENi"]);
    const mine = await me(sessionCookie(done.response));
    expect(mine).toMatchObject({
      user: { email },
      canCreateBusiness: true,
      createBlockedReason: null,
      ownerInvitationPrefill: null,
    });
    const [row] = await sql`select status, accepted_user_id from owner_invitation where id = ${id}`;
    expect(row).toEqual({ status: "aceptada", accepted_user_id: (await userRow(email))!.id });
    const actions = await sql`select action from admin_audit_log where target_id = ${id} order by id`;
    expect(actions.map((a) => a.action)).toEqual(["owner_invitation.create", "owner_invitation.accept"]);
    expect((await signIn(email)).status).toBe(200);
  });

  it("errores del formulario y contraseña filtrada: la invitación sigue vigente", async () => {
    const { email, token } = await invitedOwner();
    for (const [body, field] of [
      [{ name: "", password: PASSWORD }, "name"],
      [{ name: "x".repeat(81), password: PASSWORD }, "name"],
      [{ name: "Ok", password: "corta" }, "password"],
    ] as const) {
      const response = await activate(token, body);
      expect([response.status, Object.keys(response.json.error.fields)]).toEqual([400, [field]]);
    }
    pwned.pwnedMode = "filtrada";
    pwned.pwnedPassword = PASSWORD;
    const leaked = await activate(token);
    expect([leaked.status, leaked.json.error.fields.password]).toEqual([400, expect.stringContaining("filtraciones")]);
    expect(await userRow(email)).toBeUndefined();
    expect((await preview(token)).status).toBe(200);
  });

  it("dos activaciones simultáneas: una cuenta y el otro ve 404 (CA-09.4)", async () => {
    const { email, token } = await invitedOwner();
    const results = await Promise.all([activate(token), activate(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await sql`select 1 from "user" where email = ${email}`).toHaveLength(1);
  });

  it("varias activaciones a la vez no traban el pool", async () => {
    const invitations = [];
    for (let i = 0; i < 5; i += 1) invitations.push(await invitedOwner()); // 10 pedidos: el límite por IP
    await resetLimits(sql);
    const results = await Promise.all(invitations.flatMap((inv) => [activate(inv.token), activate(inv.token)]));
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
  });

  it("sin Origin propio no activa ni acepta", async () => {
    const { email, token } = await invitedOwner();
    const foreign = await call(activateRoute.POST, {
      method: "POST",
      origin: "http://otro.example",
      body: { name: "X", password: PASSWORD },
      params: { token },
    });
    expect(foreign.status).toBe(403);
    expect(await userRow(email)).toBeUndefined();
  });

  it("el token no sale en los logs, tampoco ante un error de base", async () => {
    const { email, token } = await invitedOwner();
    const lines: string[] = [];
    for (const level of ["log", "warn", "error", "info", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.map(String).join(" ")));
    }
    await sql`alter table owner_invitation rename column expires_at to be_oculta`;
    try {
      expect((await preview(token)).status).toBe(500);
      expect((await activate(token)).status).toBe(500);
    } finally {
      await sql`alter table owner_invitation rename column be_oculta to expires_at`;
    }
    expect(lines.join("\n")).toContain("error no previsto");
    for (const secret of [token, hashToken(token), email, PASSWORD]) expect(lines.join("\n")).not.toContain(secret);
  });
});

describe("aceptar con cuenta existente (HU-INV-10) y permiso de alta", () => {
  it("un profesional no crea negocio hasta aceptar; con otro email se rechaza", async () => {
    const owner = await createOwner(sql);
    const pro = await createSessionUser(sql, "Profe", false);
    const blocked = await createBusiness(pro.cookie);
    expect([blocked.status, blocked.json.error]).toEqual([
      403,
      { code: "OWNER_INVITATION_REQUIRED", message: "Para crear un negocio necesitás una invitación." },
    ]);
    expect(await me(pro.cookie)).toMatchObject({ canCreateBusiness: false, createBlockedReason: "invitation_required" });

    const { email, token } = await invitedOwner(pro.email.toUpperCase());
    expect((await preview(token)).json.hasAccount).toBe(true);
    const exists = await activate(token);
    expect([exists.status, exists.json.error.code]).toEqual([409, "ACCOUNT_EXISTS"]);
    const other = await accept(token, owner.cookie);
    expect([other.status, other.json.error.code]).toEqual([403, "INVITATION_EMAIL_MISMATCH"]);
    expect((await call(acceptRoute.POST, { method: "POST", params: { token } })).status).toBe(401);

    const before = await sql`select name, a.password from "user" u join account a on a.user_id = u.id where u.id = ${pro.id}`;
    const done = await accept(token, pro.cookie);
    expect([done.status, done.json]).toEqual([200, { next: "/panel/alta" }]);
    expect(await sql`select name, a.password from "user" u join account a on a.user_id = u.id where u.id = ${pro.id}`).toEqual(before);
    expect(await userRow(email.toLowerCase())).toMatchObject({ can_own_business: true });
    expect((await createBusiness(pro.cookie)).status).toBe(201);
    expect((await accept(token, pro.cookie)).status).toBe(404);
  });

  it("la cuenta de super-admin no acepta invitaciones de dueño", async () => {
    const { token } = await invitedOwner(admin.email);
    expect((await accept(token, admin.cookie)).status).toBe(403);
    expect(await userRow(admin.email)).toMatchObject({ can_own_business: false });
  });

  it("con un negocio suspendido el motivo es suspended, aunque no tuviera habilitación (DIR-01)", async () => {
    const owner = await createOwner(sql);
    await sql`update subscription set status = 'suspendida' where business_id = ${owner.businessId}`;
    await sql`update "user" set can_own_business = false where id = ${owner.id}`;
    expect((await me(owner.cookie)).createBlockedReason).toBe("suspended");
    expect((await createBusiness(owner.cookie)).json.error.code).toBe("OWNER_SUSPENDED");
  });
});

describe("primer super-admin (HU-INV-15)", () => {
  it("crea solo uno, no toca cuentas existentes y se audita", async () => {
    const ownerSql = postgres(urlAs(process.env.TEST_DATABASE_URL!, "beni_owner"), { max: 1, onnotice: () => {} });
    const db = drizzle(ownerSql);
    const input = { email: newEmail(), name: "Director", password: PASSWORD };
    // Las pruebas anteriores ya dejaron super-admins: se apartan y se restauran por id.
    const previous = (await sql<{ id: string }[]>`update "user" set is_super_admin = false where is_super_admin returning id`).map((r) => r.id);
    try {
      const taken = newEmail();
      await createAccount(sql, { email: taken });
      await expect(createSuperAdmin(db, { ...input, email: taken })).rejects.toThrow(new AdminBootstrapError(EMAIL_TAKEN));
      expect(await userRow(taken)).toMatchObject({ is_super_admin: false });

      const results = await Promise.allSettled([createSuperAdmin(db, input), createSuperAdmin(db, { ...input, email: newEmail() })]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toBe(SUPER_ADMIN_EXISTS);
      const [created] = await sql<{ id: string; email: string; email_verified: boolean; can_own_business: boolean }[]>`
        select id, email, email_verified, can_own_business from "user" where is_super_admin`;
      expect(created).toMatchObject({ email_verified: true, can_own_business: false });
      await resetLimits(sql);
      expect((await signIn(created!.email)).status).toBe(200);
      const audit = await sql`select action, after from admin_audit_log where target_id = ${created!.id}`;
      expect(audit[0]).toMatchObject({ action: "super_admin.create" });
      expect(JSON.stringify(audit)).not.toContain(PASSWORD);
    } finally {
      await sql`update "user" set is_super_admin = false where is_super_admin`;
      await sql`update "user" set is_super_admin = true where id in ${sql(previous)}`;
      await ownerSql.end();
    }
  });

  it.each([
    ["sin terminal", [], "interactivo"],
    ["con la contraseña por argumento", ["--password=secreta-de-prueba"], "no recibe argumentos"],
  ])("el script se niega %s", (_label, args, message) => {
    let stderr = "";
    try {
      execFileSync(process.execPath, ["--import", "tsx", "scripts/crear-admin.ts", ...args], { stdio: "pipe", input: "x\n" });
    } catch (error) {
      stderr = String((error as { stderr: Buffer }).stderr);
    }
    expect(stderr).toContain(message);
    expect(stderr).not.toContain("secreta-de-prueba");
  });
});

describe("usuarios sin verificar de antes (CA-14.3)", () => {
  it("pueden verificarse y entrar", async () => {
    const email = newEmail();
    await createAccount(sql, { email, password: PASSWORD, emailVerified: false });
    expect((await signIn(email)).json.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await authCall("/send-verification-email", { email })).status).toBe(200);
    const link = new URL(mailsTo(email).at(-1)!.text.match(/http:\/\/\S+/)![0]);
    await authCall(`/verify-email${link.search}`, undefined, { method: "GET" });
    expect((await signIn(email)).status).toBe(200);
  });
});
