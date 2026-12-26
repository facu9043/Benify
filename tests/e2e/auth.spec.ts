import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";

const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://beni:beni_dev_only@localhost:5433/beni_qa";

const PASSWORD = "contrasena-de-prueba-1234";
const createdUserIds: string[] = [];

test.afterAll(async () => {
  if (createdUserIds.length === 0) return;
  const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    await sql`delete from session where user_id in ${sql(createdUserIds)}`;
    await sql`delete from account where user_id in ${sql(createdUserIds)}`;
    await sql`delete from "user" where id in ${sql(createdUserIds)}`;
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from "user" where id in ${sql(createdUserIds)}`;
    expect(n).toBe(0);
  } finally {
    await sql.end();
  }
});

async function post(page: import("@playwright/test").Page, path: string, body: unknown) {
  for (let intento = 0; intento < 4; intento += 1) {
    const r = await page.evaluate(
      async ({ path, body }) => {
        const res = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          credentials: "include",
        });
        return {
          status: res.status,
          json: await res.json().catch(() => null),
          retryAfter: Number(res.headers.get("x-retry-after") ?? "0"),
        };
      },
      { path, body },
    );
    if (r.status !== 429) return r;
    await page.waitForTimeout((r.retryAfter || 10) * 1000 + 250);
  }
  throw new Error("rate limit 429 persistente en " + path);
}

test.describe("autenticacion por navegador", () => {
  test.skip(({ isMobile }) => isMobile, "el rate limit de auth (3 por 10 s, contador compartido) obliga a correr auth una sola vez");

  test("registro, sesion con cookie HttpOnly, cierre e inicio de sesion", async ({ page, context }) => {
    const email = `qa-${randomUUID()}@example.com`;
    await page.goto("/");

    const signUp = await post(page, "/api/auth/sign-up/email", { name: "QA Prueba", email, password: PASSWORD });
    expect(signUp.status).toBe(200);
    expect(signUp.json.user.email).toBe(email);
    expect(signUp.json.user.isSuperAdmin).toBe(false);
    createdUserIds.push(signUp.json.user.id);

    const cookies = await context.cookies();
    const sesion = cookies.find((c) => /session_token/.test(c.name));
    expect(sesion, `cookies: ${cookies.map((c) => c.name).join(", ")}`).toBeDefined();
    expect(sesion!.httpOnly).toBe(true);
    expect(sesion!.sameSite).toBe("Lax");
    const leible = await page.evaluate(() => document.cookie);
    expect(leible).not.toMatch(/session_token/);

    const get = await page.evaluate(async () => {
      const r = await fetch("/api/auth/get-session", { credentials: "include" });
      return { status: r.status, json: await r.json() };
    });
    expect(get.json.user.id).toBe(signUp.json.user.id);

    const signOut = await post(page, "/api/auth/sign-out", {});
    expect(signOut.status).toBe(200);
    expect((await context.cookies()).find((c) => /session_token/.test(c.name))?.value ?? "").toBe("");

    const signIn = await post(page, "/api/auth/sign-in/email", { email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(signIn.json.user.id).toBe(signUp.json.user.id);
    const nueva = (await context.cookies()).find((c) => /session_token/.test(c.name));
    expect(nueva?.httpOnly).toBe(true);
  });

  test("errores: contrasena corta, email invalido y credenciales incorrectas", async ({ page }) => {
    await page.goto("/");
    const corta = await post(page, "/api/auth/sign-up/email", {
      name: "QA",
      email: `qa-${randomUUID()}@example.com`,
      password: "corta",
    });
    expect(corta.status).toBe(400);

    const invalido = await post(page, "/api/auth/sign-up/email", { name: "QA", email: "no-es-email", password: PASSWORD });
    expect(invalido.status).toBe(400);

    const mal = await post(page, "/api/auth/sign-in/email", { email: `qa-${randomUUID()}@example.com`, password: PASSWORD });
    expect(mal.status).toBe(401);
  });

  test("contrasena incorrecta de un usuario existente da 401 y no crea sesion", async ({ page, context }) => {
    const email = `qa-${randomUUID()}@example.com`;
    await page.goto("/");
    const up = await post(page, "/api/auth/sign-up/email", { name: "QA", email, password: PASSWORD });
    expect(up.status).toBe(200);
    createdUserIds.push(up.json.user.id);
    await context.clearCookies();
    const mal = await post(page, "/api/auth/sign-in/email", { email, password: "otra-contrasena-1234" });
    expect(mal.status).toBe(401);
    expect((await context.cookies()).find((c) => /session_token/.test(c.name))).toBeUndefined();
  });

  test("is_super_admin no se puede fijar desde el registro (input: false)", async ({ page }) => {
    const email = `qa-${randomUUID()}@example.com`;
    await page.goto("/");
    const r = await post(page, "/api/auth/sign-up/email", { name: "QA", email, password: PASSWORD, isSuperAdmin: true });
    if (r.json?.user?.id) createdUserIds.push(r.json.user.id);
    expect(r.status === 400 || r.json?.user?.isSuperAdmin === false).toBe(true);
    const sql = postgres(DATABASE_URL, { max: 1 });
    try {
      const rows = await sql<{ is_super_admin: boolean }[]>`select is_super_admin from "user" where email = ${email}`;
      expect(rows.every((x) => x.is_super_admin === false)).toBe(true);
    } finally {
      await sql.end();
    }
  });
});
