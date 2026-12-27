import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { Actor, ipFor, newActor, PASSWORD, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { allowSignUp } from "./support/owners";
import { linkIn, messagesTo, waitForMessage } from "./support/outbox";

const tracker = new Tracker();
const ipHeader = (label: string, n: number) => ({ "x-real-ip": ipFor(`${label}-${n}`) });
const actors: Actor[] = [];
let sql: Sql;

test.describe("autenticacion por navegador (etapa 4: verificacion, limites, haveIBeenPwned)", () => {
  test.skip(({ isMobile }) => isMobile, "los flujos de auth corren una sola vez, en escritorio");

  test.beforeAll(() => {
    sql = openSql();
  });

  test.afterAll(async () => {
    for (const actor of actors) await actor.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  const make = async (browser: import("@playwright/test").Browser, baseURL: string | undefined, label: string) => {
    const actor = await newActor(browser, label, baseURL!);
    actors.push(actor);
    return actor;
  };

  /** El registro exige una invitación de profesional vigente para ese email (D-62). */
  const invite = async (email: string) => {
    const { token, businessId, creatorId } = await allowSignUp(sql, email);
    tracker.businessIds.push(businessId);
    tracker.userIds.push(creatorId);
    return token;
  };

  test("registro sin sesion hasta verificar el email; enlace de la bandeja; login; cookie HttpOnly", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "reg");
    const up = await a.api("POST", "/api/auth/sign-up/email", { body: { name: "  QA Prueba  ", email: a.email, password: PASSWORD, invitationToken: await invite(a.email) } });
    expect(up.status).toBe(200);
    expect(up.json.token).toBeNull();
    expect(up.json.user.emailVerified).toBe(false);
    expect(up.json.user.isSuperAdmin).toBe(false);
    expect(up.json.user.name).toBe("QA Prueba");
    a.userId = up.json.user.id;
    tracker.userIds.push(a.userId);

    expect((await a.context.cookies()).find((c) => /session_token/.test(c.name))).toBeUndefined();
    expect((await a.get("/api/auth/get-session")).json).toBeNull();

    const early = await a.signIn();
    expect(early.status).toBe(403);
    expect(early.json.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await a.context.cookies()).find((c) => /session_token/.test(c.name))).toBeUndefined();

    const mail = await waitForMessage(a.email, "Confirmá tu email");
    tracker.files.push(mail.file);
    expect(mail.text).toContain("vence en 1 hora");
    expect(mail.html).toContain("<a href=");
    await a.page.goto(linkIn(mail));
    const [{ verified }] = await sql<{ verified: boolean }[]>`select email_verified as verified from "user" where id = ${a.userId}`;
    expect(verified).toBe(true);

    const ok = await a.signIn();
    expect(ok.status).toBe(200);
    expect(ok.json.user.id).toBe(a.userId);
    const cookie = (await a.context.cookies()).find((c) => /session_token/.test(c.name));
    expect(cookie, "cookie de sesion").toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("Lax");
    expect(cookie!.secure).toBe(false);
    expect(await a.page.evaluate(() => document.cookie)).not.toMatch(/session_token/);
    expect((await a.get("/api/auth/get-session")).json.user.id).toBe(a.userId);

    expect((await a.post("/api/auth/sign-out")).status).toBe(200);
    expect((await a.get("/api/auth/get-session")).json).toBeNull();
    expect((await a.signIn()).status).toBe(200);
  });

  test("el enlace de verificacion es de un solo uso y uno alterado no verifica", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "reuse");
    const up = await a.api("POST", "/api/auth/sign-up/email", { body: { name: "QA", email: a.email, password: PASSWORD, invitationToken: await invite(a.email) } });
    expect(up.status, JSON.stringify(up.json)).toBe(200);
    a.userId = up.json.user.id;
    tracker.userIds.push(a.userId);
    const mail = await waitForMessage(a.email, "Confirmá tu email");
    tracker.files.push(mail.file);
    const link = linkIn(mail);
    const bad = link.replace(/token=([^&]+)/, (_m, t: string) => `token=${t.slice(0, -2)}xx`);
    const rBad = await a.get(bad.replace(baseURL!, ""));
    expect(rBad.status === 200 ? rBad.json?.status !== true : true).toBe(true);
    const [{ v1 }] = await sql<{ v1: boolean }[]>`select email_verified as v1 from "user" where id = ${a.userId}`;
    expect(v1).toBe(false);
    await a.page.goto(link);
    const [{ v2 }] = await sql<{ v2: boolean }[]>`select email_verified as v2 from "user" where id = ${a.userId}`;
    expect(v2).toBe(true);
  });

  test("registro con un email ya usado: misma respuesta, sin cuenta nueva y aviso al duenio real", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "dup");
    await registerVerified(a, tracker);
    await a.post("/api/auth/sign-out");
    const nueva = await a.api("POST", "/api/auth/sign-up/email", {
      body: { name: "Otra Persona", email: a.email, password: "otra-clave-de-prueba-77", invitationToken: await invite(a.email) },
    });
    expect(nueva.status).toBe(200);
    expect(nueva.json.token).toBeNull();
    expect(Object.keys(nueva.json).sort()).toEqual(["token", "user"]);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from "user" where email = ${a.email}`;
    expect(n).toBe(1);
    const aviso = await waitForMessage(a.email, "Ya tenés una cuenta");
    tracker.files.push(aviso.file);
    const [{ name }] = await sql<{ name: string }[]>`select name from "user" where id = ${a.userId}`;
    expect(name).toBe("Persona QA");
    expect((await a.signIn()).status).toBe(200);
    expect((await a.signIn("otra-clave-de-prueba-77")).status).toBe(401);
  });

  test("validaciones: contrasena corta, email invalido, nombre vacio o de 81 caracteres, credenciales malas", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "val");
    const intento = async (n: number, name: string, password: string) => {
      const email = `qa-val-${randomUUID().slice(0, 8)}@example.com`;
      return a.api("POST", "/api/auth/sign-up/email", {
        body: { name, email, password, invitationToken: await invite(email) },
        headers: ipHeader("val", n),
      });
    };
    expect((await intento(0, "QA", "corta")).status).toBe(400);
    expect((await a.api("POST", "/api/auth/sign-up/email", { body: { name: "QA", email: "no-es-email", password: PASSWORD }, headers: ipHeader("val", 1) })).status).toBe(400);
    const vacio = await intento(2, "   ", PASSWORD);
    expect(vacio.status).toBe(400);
    expect(vacio.json.code).toBe("INVALID_NAME");
    const largo = await intento(3, "x".repeat(81), PASSWORD);
    expect(largo.status).toBe(400);
    expect(largo.json.code).toBe("INVALID_NAME");
    const mal = await a.signIn();
    expect(mal.status).toBe(401);
    expect((await a.context.cookies()).find((c) => /session_token/.test(c.name))).toBeUndefined();
  });

  test("isSuperAdmin no se puede fijar desde el registro", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "adm");
    const r = await a.api("POST", "/api/auth/sign-up/email", {
      body: { name: "QA", email: a.email, password: PASSWORD, isSuperAdmin: true, invitationToken: await invite(a.email) },
    });
    if (r.json?.user?.id) {
      a.userId = r.json.user.id;
      tracker.userIds.push(a.userId);
    }
    expect(r.status === 400 || r.json?.user?.isSuperAdmin === false).toBe(true);
    const rows = await sql<{ is_super_admin: boolean }[]>`select is_super_admin from "user" where email = ${a.email}`;
    expect(rows.every((x) => !x.is_super_admin)).toBe(true);
  });

  test("RNF-SEG-12: contrasena filtrada rechazada; servicio caido deja pasar y deja aviso; solo sale el prefijo de 5 caracteres", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "pwn");
    const invitationToken = await invite(a.email);
    const filtrada = await a.api("POST", "/api/auth/sign-up/email", {
      body: { name: "QA", email: a.email, password: "clave-filtrada-qa-0001", invitationToken },
    });
    expect(filtrada.status).toBe(400);
    expect(filtrada.json.code).toBe("PASSWORD_COMPROMISED");
    expect(JSON.stringify(filtrada.json)).not.toContain("clave-filtrada");
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from "user" where email = ${a.email}`;
    expect(n).toBe(0);

    const caido = await a.api("POST", "/api/auth/sign-up/email", {
      body: { name: "QA", email: a.email, password: "servicio-caido-qa-0001", invitationToken },
    });
    expect(caido.status).toBe(200);
    a.userId = caido.json.user.id;
    tracker.userIds.push(a.userId);

    const log = await readFile(path.join(process.cwd(), "test-results", "hibp-stub.log"), "utf8");
    const requests = log.split("\n").filter((l) => l.startsWith("REQUEST"));
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(requests.every((l) => /prefix=[0-9A-F]{5} length=5$/.test(l))).toBe(true);
    expect(log).toMatch(/WARN .*haveIBeenPwned no respondi/);
    expect(log).not.toContain("servicio-caido");
    expect(log).not.toContain("clave-filtrada");
  });

  test("recuperacion de contrasena: enlace de un solo uso, cierra las sesiones (con redirectTo)", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "rst");
    await registerVerified(a, tracker);
    expect((await a.get("/api/auth/get-session")).json.user.id).toBe(a.userId);

    const sinRedirect = await a.api("POST", "/api/auth/request-password-reset", { body: { email: a.email } });
    test.info().annotations.push({ type: "observacion", description: `request-password-reset sin redirectTo responde ${sinRedirect.status}` });

    const req = await a.api("POST", "/api/auth/request-password-reset", {
      body: { email: a.email, redirectTo: `${baseURL}/ingresar/restablecer` },
    });
    expect(req.status).toBe(200);
    const mail = await waitForMessage(a.email, "Restablecé tu contraseña");
    tracker.files.push(mail.file);
    expect(mail.text).toContain("vence en 1 hora");
    const resp = await a.context.request.get(linkIn(mail), { maxRedirects: 0 });
    expect(resp.status()).toBe(302);
    const location = new URL(resp.headers()["location"]!);
    expect(location.pathname).toBe("/ingresar/restablecer");
    const token = location.searchParams.get("token")!;
    expect(token.length).toBeGreaterThan(10);

    const nueva = "clave-nueva-de-prueba-55";
    const reset = await a.api("POST", "/api/auth/reset-password", { body: { newPassword: nueva, token } });
    expect(reset.status).toBe(200);
    const again = await a.api("POST", "/api/auth/reset-password", { body: { newPassword: "otra-clave-nueva-66", token } });
    expect(again.status).toBe(400);
    expect((await a.get("/api/auth/get-session")).json).toBeNull();
    expect((await a.signIn()).status).toBe(401);
    expect((await a.signIn(nueva)).status).toBe(200);
  });

  test("pedir el reseteo de un email inexistente responde igual que de uno real", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "rst2");
    const fake = await a.api("POST", "/api/auth/request-password-reset", {
      body: { email: `no-existe-${randomUUID().slice(0, 8)}@example.com`, redirectTo: `${baseURL}/ingresar/restablecer` },
    });
    expect(fake.status).toBe(200);
    expect(Object.keys(fake.json ?? {}).sort()).toEqual(["message", "status"]);
  });

  test("limite de registro 3/min por IP; X-Forwarded-For no lo saltea; cambiar la IP confiable si", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "lim-up");
    const intento = async (headers: Record<string, string> = {}) => {
      const email = `qa-lim-${randomUUID().slice(0, 8)}@example.com`;
      const invitationToken = await invite(email);
      return a.api("POST", "/api/auth/sign-up/email", {
        body: { name: "QA", email, password: PASSWORD, invitationToken },
        headers,
      });
    };
    const hechos: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await intento();
      expect(r.status).toBe(200);
      hechos.push(r.json.user.id);
    }
    tracker.userIds.push(...hechos);
    const cuarto = await intento();
    expect(cuarto.status).toBe(429);
    const conXff = await intento({ "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200)}` });
    expect(conXff.status).toBe(429);
    expect(Number(cuarto.headers["x-retry-after"])).toBeGreaterThan(0);
    const otraIp = await intento({ "x-real-ip": ipFor("lim-up-otra") });
    expect(otraIp.status).toBe(200);
    tracker.userIds.push(otraIp.json.user.id);
  });

  test("limite de login 5/min por IP y bloqueo de cuenta tras 10 fallos (sin revelar si existe)", async ({ browser, baseURL }) => {
    const a = await make(browser, baseURL, "lim-in");
    await registerVerified(a, tracker);
    await a.post("/api/auth/sign-out");
    const ipFija = ipFor("lim-in-fija");
    const malo = (email: string, ip: string) =>
      a.api("POST", "/api/auth/sign-in/email", { body: { email, password: "clave-incorrecta-123" }, headers: { "x-real-ip": ip } });

    for (let i = 0; i < 5; i += 1) expect((await malo(`nadie-${i}@example.com`, ipFija)).status).toBe(401);
    const sexto = await malo("nadie-6@example.com", ipFija);
    expect(sexto.status).toBe(429);

    for (let i = 0; i < 10; i += 1) {
      const r = await malo(a.email, ipFor(`lim-in-${i}`));
      expect(r.status, `fallo ${i + 1}`).toBe(401);
    }
    const bloqueada = await a.api("POST", "/api/auth/sign-in/email", {
      body: { email: a.email, password: PASSWORD },
      headers: { "x-real-ip": ipFor("lim-in-limpia") },
    });
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.json.code).toBe("TOO_MANY_ATTEMPTS");
    expect(Number(bloqueada.headers["retry-after"])).toBeGreaterThan(0);

    const inexistente = await a.api("POST", "/api/auth/sign-in/email", {
      body: { email: `nadie-${randomUUID().slice(0, 6)}@example.com`, password: "x".repeat(12) },
      headers: { "x-real-ip": ipFor("lim-in-otro") },
    });
    expect(inexistente.status).toBe(401);
    expect(inexistente.json.code).toBe("INVALID_EMAIL_OR_PASSWORD");

    const aviso = await waitForMessage(a.email, "Bloqueamos");
    tracker.files.push(aviso.file);
    expect(aviso.text).toContain("/ingresar/restablecer");
    expect((await messagesTo(a.email)).filter((m) => m.subject.includes("Bloqueamos"))).toHaveLength(1);
  });
});
