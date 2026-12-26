import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { linkIn, waitForMessage } from "./support/outbox";

const tracker = new Tracker();
const RUN = Date.now().toString(36);
let sql: Sql;
let owner: Actor;
let businessId = "";

test.describe.configure({ mode: "serial" });

test.describe("pasada exploratoria: entradas raras, doble envio, XSS, telefonos", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    owner = await newActor(browser, "explora", baseURL!);
    await registerVerified(owner, tracker, "Persona Exploradora");
    const nombre = `<img src=x onerror=alert(1)> & "Cía" '${RUN}'`;
    const r = await owner.post("/api/v1/panel/business", { name: nombre, slug: `qa-${RUN}-ex`, category: "otro", phone: "11 2222-0000", description: "<b>negrita</b>" });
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

  test("RNF-SEG-06: el texto con HTML se guarda tal cual en JSON y se escapa en el email de invitacion", async () => {
    const dto = (await owner.get("/api/v1/panel/business")).json;
    expect(dto.name).toContain("<img src=x onerror=alert(1)>");
    expect(dto.description).toBe("<b>negrita</b>");
    const prof = await owner.post("/api/v1/panel/professionals", { displayName: "Pro <script>alert(1)</script>" });
    expect(prof.status).toBe(201);
    const email = `qa-xss-${randomUUID().slice(0, 8)}@example.com`;
    expect((await owner.post(`/api/v1/panel/professionals/${prof.json.id}/invite`, { email })).status).toBe(201);
    const mail = await waitForMessage(email, "Te invitaron");
    tracker.files.push(mail.file);
    expect(mail.html).not.toContain("<img src=x");
    expect(mail.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(mail.html).toContain("&quot;Cía&quot;");
    expect(linkIn(mail)).toMatch(/\/invitacion\/[A-Za-z0-9_-]+$/);
    expect(mail.text.length).toBeGreaterThan(20);
  });

  test("entradas raras: JSON invalido, arreglo, null, tipo de contenido erroneo, cuerpo de mas de 64 KB, campos de tipo equivocado", async () => {
    const crudo = (body: string, contentType = "application/json") =>
      owner.api("POST", "/api/v1/panel/services", { body, headers: { "content-type": contentType } });
    const sinTipo = await owner.page.evaluate(async () => {
      const r = await fetch("/api/v1/panel/services", { method: "POST", body: JSON.stringify({ name: "Sin tipo", durationMin: 30, priceCents: 1 }), headers: { "content-type": "text/plain" } });
      return { status: r.status };
    });
    const resultados: Record<string, number> = { "text/plain con JSON valido": sinTipo.status };
    for (const [nombre, body] of [["JSON roto", "{ no es json"], ["arreglo", "[]"], ["null", "null"], ["cadena", '"hola"'], ["vacio", ""]] as const) {
      const r = await crudo(body);
      resultados[nombre] = r.status;
      expect(r.status, nombre).toBe(400);
      expect(r.json?.error?.code, nombre).toBe("VALIDATION_ERROR");
    }
    const grande = await crudo(JSON.stringify({ name: "x".repeat(70_000), durationMin: 30, priceCents: 1 }));
    resultados["cuerpo de 70 KB"] = grande.status;
    expect([400, 413]).toContain(grande.status);
    const tipos = await owner.post("/api/v1/panel/services", { name: 123, durationMin: "30", priceCents: "100" });
    expect(tipos.status).toBe(400);
    expect(Object.keys(tipos.json.error.fields).sort()).toEqual(["durationMin", "name", "priceCents"]);
    const nan = await crudo('{"name":"Nan","durationMin":1e999,"priceCents":1}');
    expect(nan.status).toBe(400);
    const proto = await crudo('{"name":"Proto","durationMin":30,"priceCents":1,"__proto__":{"admin":true}}');
    expect([400, 201]).toContain(proto.status);
    resultados["__proto__ en el cuerpo"] = proto.status;
    test.info().annotations.push({ type: "observacion", description: `estados: ${JSON.stringify(resultados)}` });
    expect((await owner.api("DELETE", "/api/v1/panel/me")).status).toBe(405);
    expect((await owner.api("PUT", "/api/v1/panel/business/slug-check")).status).toBe(405);
  });

  test("texto con emoji, acentos, caracteres de control y comillas SQL se guarda sin error", async () => {
    for (const nombre of ["Corte 💈 con ñandú", "Robert'); DROP TABLE service;--", "  espacios  ", "日本語のサービス"]) {
      const r = await owner.post("/api/v1/panel/services", { name: nombre, durationMin: 15, priceCents: 100 });
      expect(r.status, JSON.stringify(nombre)).toBeLessThan(500);
      if (r.status === 201) expect(r.json.name).toBe(nombre.trim());
    }
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_name = 'service'`;
    expect(n).toBe(1);
  });

  test("doble clic: dos altas concurrentes del mismo servicio no rompen (ambas se guardan, sin 500) y dos PATCH concurrentes terminan consistentes", async () => {
    const body = { name: "Doble clic", durationMin: 30, priceCents: 777 };
    const [a, b] = await Promise.all([owner.post("/api/v1/panel/services", body), owner.post("/api/v1/panel/services", body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const [x, y] = await Promise.all([
      owner.patch(`/api/v1/panel/services/${a.json.id}`, { priceCents: 1 }),
      owner.patch(`/api/v1/panel/services/${a.json.id}`, { priceCents: 2 }),
    ]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const final = (await owner.get("/api/v1/panel/services")).json.find((s: { id: string }) => s.id === a.json.id);
    expect([1, 2]).toContain(final.priceCents);
    const [d1, d2] = await Promise.all([owner.del(`/api/v1/panel/services/${b.json.id}`), owner.del(`/api/v1/panel/services/${b.json.id}`)]);
    expect([d1.status, d2.status].sort()).toEqual([204, 404]);
    const [s1, s2] = await Promise.all([
      owner.put(`/api/v1/panel/professionals/${(await owner.get("/api/v1/panel/professionals")).json[0].id}/schedule`, { weekly: [{ weekday: 1, start: "09:00", end: "13:00" }] }),
      owner.put(`/api/v1/panel/professionals/${(await owner.get("/api/v1/panel/professionals")).json[0].id}/schedule`, { weekly: [{ weekday: 1, start: "10:00", end: "14:00" }, { weekday: 2, start: "10:00", end: "14:00" }] }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 200]);
    const horario = (await owner.get(`/api/v1/panel/professionals/${(await owner.get("/api/v1/panel/professionals")).json[0].id}/schedule`)).json.weekly;
    expect([1, 2]).toContain(horario.length);
    expect(horario.filter((t: { weekday: number }) => t.weekday === 1)).toHaveLength(1);
  });

  test("HU-NEG-03: telefonos argentinos en varios formatos se normalizan a E.164 o se rechazan", async () => {
    const casos: [string, string | null][] = [
      ["11 5555-0000", "+5491155550000"],
      ["+54 9 11 5555 0000", "+5491155550000"],
      ["011 15 5555-0000", "+5491155550000"],
      ["+5491155550000", "+5491155550000"],
      ["5491155550000", "+5491155550000"],
      ["(011) 15-5555-0000", "+5491155550000"],
      ["abc", null],
      ["123", null],
      ["+54 9 11 5555", null],
    ];
    const observados: Record<string, string | number> = {};
    for (const [entrada, esperado] of casos) {
      const r = await owner.patch("/api/v1/panel/business", { phone: entrada });
      observados[entrada] = r.status === 200 ? r.json.phone : r.status;
      if (esperado) expect(r.json.phone, entrada).toBe(esperado);
      else expect(r.status, entrada).toBe(400);
    }
    for (const entrada of ["0221 15 555-1234", "0351 4555-1234", "+1 415 555 2671", "4555-1234", "+54 11 4555-1234"]) {
      const r = await owner.patch("/api/v1/panel/business", { phone: entrada });
      observados[entrada] = r.status === 200 ? r.json.phone : r.status;
    }
    test.info().annotations.push({ type: "observacion", description: `telefonos: ${JSON.stringify(observados)}` });
    const [{ phone }] = await sql<{ phone: string | null }[]>`select phone from business where id = ${businessId}`;
    expect(phone === null || /^\+[1-9][0-9]{6,14}$/.test(phone)).toBe(true);
  });
});
