import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { authHandler } from "@/server/auth-handler";
import { emailSender, MemoryEmailSender } from "@/server/email";
import { openSql, type Sql } from "../db/helpers";
import { allowSignUp, createAccount } from "../e2e/support/owners";

export const ORIGIN = "http://localhost:3100";
export const PASSWORD = "una-clave-larga-de-prueba-91";

export const outbox = () => (emailSender() as MemoryEmailSender).sent;

export interface CallOptions {
  method?: string;
  path?: string;
  cookie?: string;
  origin?: string | null;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  params?: Record<string, string | string[]>;
}

// Los manejadores de ruta tienen contextos distintos; acá solo se les pasa `params`.
type Handler = (request: Request, context: never) => Promise<Response>;

export async function call(handler: Handler, options: CallOptions = {}) {
  const method = options.method ?? "GET";
  const headers = new Headers(options.headers);
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin) headers.set("origin", origin);
  if (options.cookie) headers.set("cookie", options.cookie);
  let body: BodyInit | undefined = options.form;
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
    body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  const request = new Request(`${ORIGIN}${options.path ?? "/api/v1/test"}`, { method, headers, body });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  const text = await response.clone().text();
  let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (text && response.headers.get("content-type")?.includes("json")) json = JSON.parse(text);
  return { status: response.status, json, headers: response.headers, response };
}

export async function authCall(path: string, body?: unknown, options: Omit<CallOptions, "body" | "path"> = {}) {
  return call(authHandler as unknown as Handler, {
    ...options,
    method: options.method ?? "POST",
    path: `/api/auth${path}`,
    body,
  });
}

export const resetLimits = async (sql: Sql) => {
  await sql`delete from rate_limit`;
  await sql`delete from app_rate_limit`;
  await sql`delete from login_attempt`;
};

export const newEmail = () => `be-${randomUUID()}@example.com`;

export function sessionCookie(response: Response): string {
  const cookie = response.headers.getSetCookie().find((c) => c.includes("session_token="));
  expect(cookie, "se esperaba una cookie de sesión").toBeDefined();
  return cookie!.split(";")[0]!;
}

let inviter: { sql: Sql; id: string } | undefined;

/** El registro solo acepta invitados: deja vigente una invitación de profesional para ese email y devuelve su token. */
export async function invited(email: string): Promise<string> {
  inviter ??= await (async () => {
    const sql = openSql(1);
    return { sql, id: await createAccount(sql, { email: newEmail(), password: PASSWORD }) };
  })();
  return (await allowSignUp(inviter.sql, email, inviter.id)).token;
}

export async function signUp(email: string, name = "Persona de Prueba", password = PASSWORD) {
  const invitationToken = await invited(email);
  return authCall("/sign-up/email", { name, email, password, invitationToken });
}

export async function signIn(email: string, password = PASSWORD) {
  return authCall("/sign-in/email", { email, password });
}

/** Usuario con email verificado y sesión iniciada, creado por el servidor y habilitado como dueño. */
export async function createSessionUser(sql: Sql, name = "Persona de Prueba", canOwnBusiness = true) {
  await resetLimits(sql);
  const email = newEmail();
  const id = await createAccount(sql, { email, name, password: PASSWORD, canOwnBusiness });
  const login = await signIn(email);
  expect(login.status).toBe(200);
  return { id, email, cookie: sessionCookie(login.response) };
}

export async function ensurePlan(sql: Sql) {
  const rows = await sql`select 1 from plan where active`;
  if (rows.length === 0) await sql`insert into plan (name) values ('BENi')`;
}
