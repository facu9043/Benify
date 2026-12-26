import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as accept from "@/app/api/v1/invitations/[token]/accept/route";
import * as images from "@/app/api/v1/panel/business/images/[kind]/route";
import * as photo from "@/app/api/v1/panel/professionals/[id]/photo/route";
import * as services from "@/app/api/v1/panel/services/route";
import * as service from "@/app/api/v1/panel/services/[id]/route";
import { openSql, type Sql } from "../db/helpers";
import { createPopulated, snapshot } from "./fixtures";
import { ensurePlan, ORIGIN, resetLimits } from "./helpers";

let sql: Sql;
let a: Awaited<ReturnType<typeof createPopulated>>;

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  a = await createPopulated(sql);
});
afterAll(async () => {
  await sql.end();
});
beforeEach(() => resetLimits(sql));

type Handler = (request: Request, context: never) => Promise<Response>;

/** Pedido armado a mano: `call` pone el Content-Type solo y acá hace falta elegirlo. */
async function send(
  handler: Handler,
  method: string,
  options: { contentType?: string; body?: BodyInit; params?: Record<string, string> } = {},
) {
  const headers = new Headers({ origin: ORIGIN, cookie: a.cookie });
  if (options.contentType) headers.set("content-type", options.contentType);
  // Con bytes, Request no inventa un Content-Type.
  const body = typeof options.body === "string" ? new TextEncoder().encode(options.body) : options.body;
  const request = new Request(`${ORIGIN}/api/v1/x`, { method, headers, body });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  const text = await response.text();
  return { status: response.status, code: text ? (JSON.parse(text).error?.code as string | undefined) : undefined };
}

const json = JSON.stringify({ name: "Por tipo", durationMin: 30, priceCents: 1 });
const unsupported = { status: 415, code: "UNSUPPORTED_MEDIA_TYPE" };

describe("D-40: Content-Type de las mutaciones", () => {
  it.each([
    undefined,
    "text/plain",
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
    "application/jsonp",
    "text/plain; application/json",
  ])("JSON con Content-Type %j da 415 y no guarda nada", async (contentType) => {
    const before = await snapshot(sql, a.businessId);
    expect(await send(services.POST, "POST", { contentType, body: json })).toEqual(unsupported);
    expect(await snapshot(sql, a.businessId)).toEqual(before);
  });

  it.each(["application/json", "Application/JSON; charset=utf-8"])("acepta %s", async (contentType) => {
    expect((await send(services.POST, "POST", { contentType, body: json })).status).toBe(201);
  });

  it.each([
    ["logo", images.PUT as Handler, () => ({ kind: "logo" })],
    ["foto", photo.PUT as Handler, () => ({ id: a.professionalId })],
  ])("la subida de %s exige multipart/form-data", async (_label, handler, params) => {
    for (const contentType of [undefined, "application/json", "image/png", "multipart/mixed; boundary=x"]) {
      expect(await send(handler, "PUT", { contentType, body: "x", params: params() })).toEqual(unsupported);
    }
  });

  it("DELETE y aceptar invitación van sin cuerpo ni Content-Type", async () => {
    expect((await send(service.DELETE, "DELETE", { params: { id: a.serviceId } })).status).toBe(204);
    expect((await send(accept.POST, "POST", { params: { token: "x" } })).status).toBe(404);
  });
});
