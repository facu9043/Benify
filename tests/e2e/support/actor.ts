import { createHash, randomUUID } from "node:crypto";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { linkIn, waitForMessage } from "./outbox";
import { openSql, type Tracker } from "./db";
import { registerOwner } from "./owners";

export const PASSWORD = "contrasena-de-prueba-91";
const RUN = Date.now().toString(36);

/** Una IP distinta por actor: los límites por IP de auth (sign-up 3/min, sign-in 5/min) no se pisan entre pruebas. */
export function ipFor(label: string): string {
  const h = createHash("sha256").update(`${RUN}:${label}`).digest();
  return `10.${h[0]}.${h[1]}.${(h[2]! % 253) + 1}`;
}

export interface ApiResult {
  status: number;
  json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Record<string, string>;
}

export interface ApiOptions {
  body?: unknown;
  form?: { field: string; bytes: Buffer; type: string; filename?: string };
  origin?: boolean;
  headers?: Record<string, string>;
}

export class Actor {
  userId = "";
  ip = "";
  constructor(
    readonly label: string,
    readonly email: string,
    readonly context: BrowserContext,
    readonly page: Page,
  ) {}

  /** fetch desde la página: el navegador pone solo Origin y las cookies. */
  async api(method: string, path: string, options: ApiOptions = {}): Promise<ApiResult> {
    const form = options.form
      ? { ...options.form, base64: options.form.bytes.toString("base64") }
      : undefined;
    return this.page.evaluate(
      async ({ method, path, body, form, headers }) => {
        const init: RequestInit = { method, credentials: "include", headers: { ...headers } };
        if (form) {
          const bytes = Uint8Array.from(atob(form.base64), (c) => c.charCodeAt(0));
          const data = new FormData();
          data.append(form.field, new Blob([bytes], { type: form.type }), form.filename ?? "archivo");
          init.body = data;
        } else if (body !== undefined) {
          (init.headers as Record<string, string>)["content-type"] = "application/json";
          init.body = typeof body === "string" ? body : JSON.stringify(body);
        }
        const res = await fetch(path, init);
        const text = await res.text();
        let json: unknown = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = text;
        }
        const headers_: Record<string, string> = {};
        res.headers.forEach((v, k) => (headers_[k] = v));
        return { status: res.status, json, headers: headers_ };
      },
      { method, path, body: options.body, form, headers: options.headers ?? {} },
    ) as Promise<ApiResult>;
  }

  get = (path: string) => this.api("GET", path);
  post = (path: string, body?: unknown) => this.api("POST", path, { body: body ?? {} });
  put = (path: string, body?: unknown) => this.api("PUT", path, { body });
  patch = (path: string, body?: unknown) => this.api("PATCH", path, { body });
  del = (path: string) => this.api("DELETE", path);

  async signIn(password = PASSWORD): Promise<ApiResult> {
    return this.api("POST", "/api/auth/sign-in/email", { body: { email: this.email, password } });
  }
}

export async function newActor(browser: Browser, label: string, baseURL: string): Promise<Actor> {
  const email = `qa-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const actor = new Actor(label, email, context, page);
  actor.ip = ipFor(label);
  await context.route("**/api/**", (route) => {
    const headers = route.request().headers();
    if (!headers["x-real-ip"]) headers["x-real-ip"] = actor.ip;
    return route.continue({ headers });
  });
  await page.goto("/");
  return actor;
}

/**
 * Cuenta de dueño habilitada, verificada y con sesión. El registro está cerrado (D-61): se crea
 * directo en la base con `registerOwner`.
 */
export async function registerVerified(actor: Actor, tracker: Tracker, name = "Persona QA"): Promise<void> {
  const sql = openSql();
  try {
    await registerOwner(sql, actor, tracker, name);
  } finally {
    await sql.end();
  }
}

/**
 * Registro real de un profesional invitado: sign-up con el token de su invitación, verificación por
 * el enlace de la bandeja local e inicio de sesión (CA-13.1 y 13.3).
 */
export async function signUpInvited(actor: Actor, tracker: Tracker, invitationToken: string, name = "Persona QA"): Promise<void> {
  const up = await actor.api("POST", "/api/auth/sign-up/email", {
    body: { name, email: actor.email, password: PASSWORD, invitationToken },
  });
  expect(up.status, JSON.stringify(up.json)).toBe(200);
  actor.userId = up.json.user.id;
  tracker.userIds.push(actor.userId);
  const message = await waitForMessage(actor.email, "Confirmá tu email");
  tracker.files.push(message.file);
  await actor.page.goto(linkIn(message));
  const signIn = await actor.signIn();
  expect(signIn.status, JSON.stringify(signIn.json)).toBe(200);
}
