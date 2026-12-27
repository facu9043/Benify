import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as maintenance } from "@/app/api/cron/maintenance/route";
import { openSql, type Sql } from "../db/helpers";
import { authCall, call, invited, newEmail, ORIGIN, outbox, PASSWORD, resetLimits, sessionCookie, signIn, signUp } from "./helpers";
import type { PwnedMode } from "./setup";

const pwned = globalThis as unknown as { pwnedMode: PwnedMode; pwnedRequests: string[]; pwnedPassword?: string };

let sql: Sql;

beforeAll(() => {
  sql = openSql(5);
});
afterAll(async () => {
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  pwned.pwnedMode = "ok";
});

const verify = (email: string) => sql`update "user" set email_verified = true where email = ${email}`;
const shape = (value: object): string[] => Object.keys(value).sort();
const linkIn = (text: string) => new URL(text.match(/http:\/\/\S+/)![0]);

describe("registro y verificación de email", () => {
  it("no inicia sesión hasta verificar; el enlace del email activa la cuenta", async () => {
    const email = newEmail();
    const up = await signUp(email);
    expect(up.status).toBe(200);
    expect(up.json.token).toBeNull();
    expect(up.headers.getSetCookie()).toEqual([]);

    const before = await signIn(email);
    expect(before.status).toBe(403);
    expect(before.json.code).toBe("EMAIL_NOT_VERIFIED");

    const mail = outbox().filter((m) => m.to === email);
    expect(mail).toHaveLength(1);
    const link = linkIn(mail[0]!.text);
    const clicked = await authCall(`/verify-email${link.search}`, undefined, { method: "GET" });
    expect(clicked.status).toBeLessThan(400);

    const after = await signIn(email);
    expect(after.status).toBe(200);
    sessionCookie(after.response);
  });

  it("con un email ya registrado responde igual que con uno nuevo y avisa al dueño real", async () => {
    const email = newEmail();
    const first = await signUp(email, "Original");
    const second = await signUp(email, "Original");
    const other = await signUp(newEmail(), "Original");
    expect([first.status, second.status, other.status]).toEqual([200, 200, 200]);
    expect(shape(second.json)).toEqual(shape(other.json));
    expect(shape(second.json.user)).toEqual(shape(other.json.user));
    expect(second.json.token).toBeNull();
    for (const key of ["isSuperAdmin", "twoFactorEnabled", "emailVerified", "image"]) {
      expect(second.json.user[key], key).toEqual(other.json.user[key]);
    }
    expect([...second.headers.keys()].sort()).toEqual([...other.headers.keys()].sort());

    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from "user" where email = ${email}`;
    expect(n).toBe(1);
    const subjects = outbox().filter((m) => m.to === email).map((m) => m.subject);
    expect(subjects).toContain("Ya tenés una cuenta en BENi");
  });

  it("exige 10 caracteres y no permite fijar isSuperAdmin", async () => {
    expect((await signUp(newEmail(), "Corta", "123456789")).status).toBe(400);
    const email = newEmail();
    const invitationToken = await invited(email);
    await authCall("/sign-up/email", { name: "X", email, password: PASSWORD, isSuperAdmin: true, invitationToken });
    const rows = await sql<{ is_super_admin: boolean }[]>`select is_super_admin from "user" where email = ${email}`;
    expect(rows.every((r) => r.is_super_admin === false)).toBe(true);
  });

  it("un token de reseteo vencido no sirve", async () => {
    const email = newEmail();
    await signUp(email);
    await verify(email);
    await authCall("/request-password-reset", { email, redirectTo: `${ORIGIN}/nueva-clave` });
    const token = linkIn(outbox().filter((m) => m.to === email).at(-1)!.text).pathname.split("/").at(-1)!;
    await sql`update verification set expires_at = now() - interval '1 second'`;
    expect((await authCall("/reset-password", { token, newPassword: "otra-clave-larga-55" })).status).toBe(400);
  });

  it("el nombre se recorta y va de 1 a 80 caracteres en el alta y al editarlo", async () => {
    for (const name of ["", "   ", "x".repeat(81)]) {
      await resetLimits(sql);
      const email = newEmail();
      const response = await signUp(email, name);
      expect([response.status, response.json.code], JSON.stringify(name)).toEqual([400, "INVALID_NAME"]);
      expect(await sql`select 1 from "user" where email = ${email}`).toHaveLength(0);
    }
    await resetLimits(sql);
    const email = newEmail();
    expect((await signUp(email, `  ${"n".repeat(80)}  `)).status).toBe(200);
    await verify(email);
    const cookie = sessionCookie((await signIn(email)).response);
    const stored = async () => (await sql<{ name: string }[]>`select name from "user" where email = ${email}`)[0]!.name;
    expect(await stored()).toBe("n".repeat(80));

    for (const name of ["", "x".repeat(81), 7, null]) {
      expect((await authCall("/update-user", { name }, { cookie })).status, JSON.stringify(name)).toBe(400);
    }
    expect(await stored()).toBe("n".repeat(80));
    expect((await authCall("/update-user", { name: " Nuevo " }, { cookie })).status).toBe(200);
    expect(await stored()).toBe("Nuevo");
  });

  it("el reseteo vence en 1 h, sirve una sola vez y cierra las sesiones", async () => {
    const email = newEmail();
    await signUp(email);
    await verify(email);
    const login = await signIn(email);
    const [{ id: userId }] = await sql<{ id: string }[]>`select id from "user" where email = ${email}`;

    const asked = await authCall("/request-password-reset", { email, redirectTo: `${ORIGIN}/nueva-clave` });
    expect(asked.status).toBe(200);
    // El enlace del email es el único lugar donde está el token (SEG-E45-03).
    const mail = outbox().filter((m) => m.to === email && m.subject.startsWith("Restablecé")).at(-1)!;
    const link = linkIn(mail.text);
    const token = link.pathname.split("/").at(-1)!;
    const rows = await sql<{ identifier: string; segundos: number }[]>`
      select identifier, extract(epoch from (expires_at - created_at))::int as segundos
      from verification where value = ${userId}`;
    expect(rows).toHaveLength(1);
    expect(Math.abs(rows[0]!.segundos - 3600)).toBeLessThanOrEqual(5);
    expect(rows[0]!.identifier).not.toContain(token);
    expect(rows[0]!.identifier).not.toContain("reset-password");
    const callback = await authCall(`${link.pathname.replace("/api/auth", "")}${link.search}`, undefined, { method: "GET" });
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toContain(`token=${token}`);

    const done = await authCall("/reset-password", { token, newPassword: "otra-clave-larga-55" });
    expect(done.status).toBe(200);
    expect((await authCall("/reset-password", { token, newPassword: "tercera-clave-larga-7" })).status).toBe(400);
    expect(await sql`select 1 from session where user_id = ${userId}`).toHaveLength(0);
    const session = await authCall("/get-session", undefined, { method: "GET", cookie: sessionCookie(login.response) });
    expect(session.json).toBeNull();
    await resetLimits(sql);
    expect((await signIn(email, "otra-clave-larga-55")).status).toBe(200);
  });
});

describe("haveIBeenPwned (doble sin red)", () => {
  it("rechaza una contraseña filtrada con su código propio y no crea la cuenta", async () => {
    pwned.pwnedMode = "filtrada";
    pwned.pwnedPassword = PASSWORD;
    const email = newEmail();
    const up = await signUp(email);
    expect(up.status).toBe(400);
    expect(up.json.code).toBe("PASSWORD_COMPROMISED");
    expect(await sql`select 1 from "user" where email = ${email}`).toHaveLength(0);
  });

  it("solo envía los 5 primeros caracteres del SHA-1", async () => {
    pwned.pwnedRequests = [];
    await signUp(newEmail());
    expect(pwned.pwnedRequests).toHaveLength(1);
    expect(pwned.pwnedRequests[0]).toMatch(/\/range\/[0-9A-F]{5}$/);
  });

  it.each(["caida", "colgada"] as const)("con el servicio %s acepta la contraseña y avisa sin datos", async (mode) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    pwned.pwnedMode = mode;
    const email = newEmail();
    expect((await signUp(email)).status).toBe(200);
    expect(await sql`select 1 from "user" where email = ${email}`).toHaveLength(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("haveIBeenPwned");
    expect(logged).not.toContain(PASSWORD);
    warn.mockRestore();
  });

  it("con el servicio caído sigue exigiendo el largo mínimo", async () => {
    pwned.pwnedMode = "caida";
    expect((await signUp(newEmail(), "Corta", "123456789")).status).toBe(400);
  });
});

describe("rate limit en base", () => {
  const attempt = (forwardedFor?: string) =>
    authCall(
      "/sign-in/email",
      { email: newEmail(), password: PASSWORD },
      { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {} },
    );

  it("sign-in: 5 por minuto, contados en la tabla y sin saltarse con X-Forwarded-For", async () => {
    const statuses: number[] = [];
    for (let i = 1; i <= 6; i += 1) statuses.push((await attempt(`203.0.113.${i}`)).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    const rows = await sql<{ key: string; count: number }[]>`select key, count from rate_limit`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(5);
    expect(rows[0]!.key).not.toContain("203.0.113");
  });

  it("sign-up: 3 por minuto", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await signUp(newEmail())).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it("request-password-reset: 3 cada 15 minutos", async () => {
    const ask = () => authCall("/request-password-reset", { email: newEmail() });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await ask()).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    // A los 14 minutos sigue bloqueado.
    await sql`update rate_limit set last_request = last_request - ${14 * 60 * 1000}`;
    expect((await ask()).status).toBe(429);
  });

  it("con TRUSTED_IP_HEADER cuenta por la IP de ese encabezado", async () => {
    vi.resetModules();
    process.env.TRUSTED_IP_HEADER = "x-real-ip";
    try {
      const { auth } = await import("@/server/auth");
      const send = (ip: string) =>
        auth.handler(
          new Request(`${ORIGIN}/api/auth/sign-in/email`, {
            method: "POST",
            headers: { origin: ORIGIN, "content-type": "application/json", "x-real-ip": ip },
            body: JSON.stringify({ email: newEmail(), password: PASSWORD }),
          }),
        );
      const first: number[] = [];
      for (let i = 0; i < 6; i += 1) first.push((await send("198.51.100.1")).status);
      expect(first.at(-1)).toBe(429);
      expect((await send("198.51.100.2")).status).toBe(401);
    } finally {
      delete process.env.TRUSTED_IP_HEADER;
      vi.resetModules();
    }
  });
});

describe("bloqueo por cuenta", () => {
  // El límite por IP se vacía en cada intento para medir solo el bloqueo por cuenta.
  const tryLogin = async (email: string, password: string) => {
    await sql`delete from rate_limit`;
    return signIn(email, password);
  };

  async function lockout(email: string) {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await tryLogin(email, "clave-incorrecta-000")).status);
    const last = await tryLogin(email, PASSWORD);
    return { statuses, last };
  }

  it("10 fallos bloquean 15 minutos, igual exista o no la cuenta", async () => {
    const email = newEmail();
    await signUp(email);
    await verify(email);
    const real = await lockout(email);
    const fake = await lockout(newEmail());
    expect(real.statuses).toEqual([...Array(10).fill(401), 429]);
    expect(fake.statuses).toEqual(real.statuses);
    // Ni siquiera la contraseña correcta entra mientras dura el bloqueo.
    expect(real.last.status).toBe(429);
    expect(real.last.json).toEqual(fake.last.json);
    expect(Number(real.last.headers.get("retry-after"))).toBeGreaterThan(14 * 60);

    await sql`update login_attempt set locked_until = now() - interval '1 second'`;
    expect((await tryLogin(email, PASSWORD)).status).toBe(200);
  });

  const locks = (email: string) => outbox().filter((m) => m.to === email && m.subject.startsWith("Bloqueamos"));

  it("al bloquear avisa una sola vez al dueño de la cuenta, sin cambiar la respuesta", async () => {
    const [email, ghost] = [newEmail(), newEmail()];
    await signUp(email);
    await verify(email);
    for (let i = 0; i < 9; i += 1) await tryLogin(email, "clave-incorrecta-000");
    expect(locks(email)).toHaveLength(0);
    const real = await tryLogin(email, "clave-incorrecta-000");
    for (let i = 0; i < 3; i += 1) await tryLogin(email, "clave-incorrecta-000");
    await vi.waitFor(() => expect(locks(email)).toHaveLength(1));
    expect(locks(email)[0]!.text).toContain(`${ORIGIN}/ingresar/restablecer`);

    let fake = await tryLogin(ghost, "clave-incorrecta-000");
    for (let i = 0; i < 9; i += 1) fake = await tryLogin(ghost, "clave-incorrecta-000");
    expect([real.status, real.json]).toEqual([fake.status, fake.json]);

    // Un bloqueo nuevo vuelve a avisar.
    await sql`update login_attempt set locked_until = now() - interval '1 second'`;
    for (let i = 0; i < 10; i += 1) await tryLogin(email, "clave-incorrecta-000");
    await vi.waitFor(() => expect(locks(email)).toHaveLength(2));
    expect(locks(ghost)).toHaveLength(0);
  });

  it("si el décimo intento es correcto no hay bloqueo ni aviso", async () => {
    const email = newEmail();
    await signUp(email);
    await verify(email);
    for (let i = 0; i < 9; i += 1) await tryLogin(email, "clave-incorrecta-000");
    expect((await tryLogin(email, PASSWORD)).status).toBe(200);
    expect(locks(email)).toHaveLength(0);
  });

  it("la clave guardada es un HMAC, no el SHA-256 del email", async () => {
    const email = newEmail();
    await tryLogin(email, "clave-incorrecta-000");
    const [row] = await sql<{ key: string }[]>`select key from login_attempt`;
    expect(row!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.key).not.toBe(createHash("sha256").update(email).digest("hex"));
  });

  it("un ingreso correcto reinicia la cuenta de fallos", async () => {
    const email = newEmail();
    await signUp(email);
    await verify(email);
    for (let i = 0; i < 9; i += 1) await tryLogin(email, "clave-incorrecta-000");
    expect((await tryLogin(email, PASSWORD)).status).toBe(200);
    expect(await sql`select 1 from login_attempt`).toHaveLength(0);
  });

  it("pedidos en paralelo no superan los 10 intentos", async () => {
    const email = newEmail();
    const { reserveLoginAttempt } = await import("@/server/security/lockout");
    const results = await Promise.all(Array.from({ length: 25 }, () => reserveLoginAttempt(email)));
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
  });
});

describe("retención y cron de mantenimiento", () => {
  const run = (authorization?: string) =>
    call(maintenance, {
      method: "POST",
      origin: null,
      headers: authorization ? { authorization } : {},
    });

  it("exige el secreto", async () => {
    for (const header of [undefined, "Bearer otro", "cron-solo-para-pruebas"]) {
      expect((await run(header)).status, String(header)).toBe(401);
    }
  });

  it("borra IP y user-agent de más de 30 días y las sesiones vencidas", async () => {
    const email = newEmail();
    await signUp(email);
    const [{ id }] = await sql<{ id: string }[]>`select id from "user" where email = ${email}`;
    const add = (name: string, createdDaysAgo: number, expiresInDays: number) => sql`
      insert into session (id, token, user_id, ip_address, user_agent, created_at, updated_at, expires_at)
      values (${`${id}-${name}`}, ${`${id}-${name}`}, ${id}, '192.0.2.1', 'agente',
        now() - make_interval(days => ${createdDaysAgo}), now(), now() + make_interval(days => ${expiresInDays}))`;
    await add("vieja", 31, 5);
    await add("reciente", 29, 5);
    await add("vencida", 2, -1);

    const response = await run("Bearer cron-solo-para-pruebas");
    expect(response.status).toBe(200);
    const rows = await sql<{ id: string; ip_address: string | null; user_agent: string | null }[]>`
      select id, ip_address, user_agent from session where user_id = ${id} order by id`;
    expect(rows).toEqual([
      { id: `${id}-reciente`, ip_address: "192.0.2.1", user_agent: "agente" },
      { id: `${id}-vieja`, ip_address: null, user_agent: null },
    ]);
  });
});
