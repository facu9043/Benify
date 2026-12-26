import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, ipFor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { linkIn, waitForMessage } from "./support/outbox";

const tracker = new Tracker();
const RUN = Date.now().toString(36);
let sql: Sql;
let owner: Actor;
let businessId = "";

test.describe("defectos encontrados en la etapa 4-5 (estas pruebas fallan hasta que se corrijan)", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    owner = await newActor(browser, "defectos", baseURL!);
    await registerVerified(owner, tracker, "Persona Defectos");
    const r = await owner.post("/api/v1/panel/business", { name: "Negocio Defectos", slug: `qa-${RUN}-df`, category: "otro", phone: "11 2222-0001" });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    businessId = r.json.id;
    tracker.businessIds.push(businessId);
  });

  test.afterAll(async () => {
    await owner?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("QA-E45-01: un caracter NUL en un texto debe dar 400 y no 500 (servicio, profesional, negocio, bloqueo, registro)", async () => {
    const nul = "a\u0000b";
    const intentos: [string, () => Promise<{ status: number }>][] = [
      ["POST service name", () => owner.post("/api/v1/panel/services", { name: nul, durationMin: 15, priceCents: 1 })],
      ["POST service description", () => owner.post("/api/v1/panel/services", { name: "Con NUL", description: nul, durationMin: 15, priceCents: 1 })],
      ["POST professional displayName", () => owner.post("/api/v1/panel/professionals", { displayName: nul })],
      ["PATCH business name", () => owner.patch("/api/v1/panel/business", { name: nul })],
      ["PATCH business description", () => owner.patch("/api/v1/panel/business", { description: nul })],
      ["PATCH business address", () => owner.patch("/api/v1/panel/business", { address: nul })],
      ["POST sign-up name", () => owner.api("POST", "/api/auth/sign-up/email", { body: { name: nul, email: `qa-nul-${randomUUID().slice(0, 8)}@example.com`, password: "contrasena-de-prueba-91" }, headers: { "x-real-ip": ipFor("nul-signup") } })],
      ["POST time-off reason", () => owner.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-08-01", kind: "bloqueo", reason: nul })],
    ];
    const resultado: Record<string, number> = {};
    for (const [nombre, intento] of intentos) resultado[nombre] = (await intento()).status;
    test.info().annotations.push({ type: "observacion", description: `NUL -> ${JSON.stringify(resultado)}` });
    const { ["POST sign-up name"]: registro, ...resto } = resultado;
    expect(registro, "el registro no debe dar 500").toBeLessThan(500);
    expect(resto).toEqual(Object.fromEntries(Object.keys(resto).map((n) => [n, 400])));
  });

  test("QA-E45-02: pedir el reseteo sin redirectTo debe rechazarse (contrato) o dar un enlace que funcione", async ({ baseURL }) => {
    await owner.post("/api/auth/sign-out");
    const req = await owner.api("POST", "/api/auth/request-password-reset", { body: { email: owner.email } });
    if (req.status >= 400) return;
    const mail = await waitForMessage(owner.email, "Restablecé tu contraseña");
    tracker.files.push(mail.file);
    const link = linkIn(mail);
    const r = await owner.context.request.get(link, { maxRedirects: 0 });
    const location = r.headers()["location"] ?? "";
    test.info().annotations.push({
      type: "observacion",
      description: `request-password-reset sin redirectTo: ${req.status}; enlace ${link.replace(/reset-password\/[^?]+/, "reset-password/...").replace(baseURL!, "")} -> ${r.status()} ${location}`,
    });
    expect(location, "el enlace del email lleva a un error en vez de a la pantalla de reseteo").not.toContain("error=INVALID_TOKEN");
  });
});
