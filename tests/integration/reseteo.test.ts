import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHandler } from "@/server/auth-handler";
import { openSql, type Sql } from "../db/helpers";
import { authCall, call, createSessionUser, ORIGIN, outbox, resetLimits } from "./helpers";

let sql: Sql;
let email: string;

beforeAll(async () => {
  sql = openSql(2);
  email = (await createSessionUser(sql)).email;
});
afterAll(async () => {
  await sql.end();
});
beforeEach(() => resetLimits(sql));

const request = (redirectTo?: unknown) => authCall("/request-password-reset", { email, redirectTo });
const mails = () => outbox().filter((m) => m.to === email && m.subject.startsWith("Restablecé tu contraseña"));

describe("D-44: destino del enlace de reseteo", () => {
  it.each([undefined, ""])("con redirectTo %j el enlace lleva a /ingresar/restablecer con el token", async (redirectTo) => {
    expect((await request(redirectTo)).status).toBe(200);
    const link = new URL(mails().at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    const opened = await call(authHandler as never, { path: `${link.pathname}${link.search}` });
    expect(opened.status).toBe(302);
    const target = new URL(opened.headers.get("location")!);
    expect([target.origin, target.pathname]).toEqual([ORIGIN, "/ingresar/restablecer"]);
    expect(target.searchParams.get("token")).toBeTruthy();
  });

  it.each([
    "https://evil.example/robar",
    "//evil.example/robar",
    "http://localhost:3101/ingresar/restablecer",
    "http://localhost:3100.evil.example/",
    "javascript:alert(1)",
    "/\\evil.example",
  ])("rechaza %s y no manda ningún email", async (redirectTo) => {
    const before = mails().length;
    const response = await request(redirectTo);
    expect([response.status, response.json.code]).toEqual([403, "INVALID_REDIRECT_URL"]);
    expect(mails()).toHaveLength(before);
  });

  it("acepta una ruta propia", async () => {
    expect((await request(`${ORIGIN}/ingresar/restablecer`)).status).toBe(200);
  });
});
