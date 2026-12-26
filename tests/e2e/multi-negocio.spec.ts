import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { realPng } from "./support/images";

const tracker = new Tracker();
const RUN = Date.now().toString(36);
let sql: Sql;
let multi: Actor;
let otro: Actor;
const ids = { a: "", b: "", c: "", o: "", aProf: "", bProf: "", aService: "", bService: "", oProf: "", oService: "", oTimeOff: "", oOwnerProf: "" };

const businessBody = (name: string, slug: string) => ({ name, slug, category: "unas", phone: "11 4444-0000" });

async function snapshot(actor: Actor) {
  const [services, professionals, timeOff, business] = await Promise.all([
    actor.get("/api/v1/panel/services"),
    actor.get("/api/v1/panel/professionals"),
    actor.get("/api/v1/panel/time-off?from=2027-01-01&to=2027-12-31"),
    actor.get("/api/v1/panel/business"),
  ]);
  const schedules = await Promise.all(
    professionals.json.map((p: { id: string }) => actor.get(`/api/v1/panel/professionals/${p.id}/schedule`)),
  );
  return JSON.stringify({ services: services.json, professionals: professionals.json, timeOff: timeOff.json, business: business.json, schedules: schedules.map((s) => s.json) });
}

test.describe.configure({ mode: "serial" });

test.describe("multi-negocio y aislamiento (HU-MT-01, decision 14)", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    multi = await newActor(browser, "multi", baseURL!);
    otro = await newActor(browser, "otro-negocio", baseURL!);
  });

  test.afterAll(async () => {
    await multi?.context.close();
    await otro?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("dos negocios con datos parecidos (mismo nombre de servicio y de profesional) y un tercero de otro duenio", async () => {
    await registerVerified(multi, tracker, "Persona Multi");
    await registerVerified(otro, tracker, "Persona Otro");
    for (const [key, name, slug] of [["a", "Uñas Norte", `qa-${RUN}-ma`], ["b", "Uñas Sur", `qa-${RUN}-mb`]] as const) {
      const r = await multi.post("/api/v1/panel/business", businessBody(name, slug));
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      ids[key] = r.json.id;
      tracker.businessIds.push(r.json.id);
      expect((await multi.get("/api/v1/panel/me")).json.activeBusinessId, "el ultimo alta queda activo").toBe(r.json.id);
      const prof = await multi.post("/api/v1/panel/professionals", { displayName: "Sofía" });
      const svc = await multi.post("/api/v1/panel/services", { name: "Esmaltado", durationMin: 60, priceCents: 1_000_000, professionalIds: [prof.json.id] });
      expect(svc.status).toBe(201);
      if (key === "a") [ids.aProf, ids.aService] = [prof.json.id, svc.json.id];
      else [ids.bProf, ids.bService] = [prof.json.id, svc.json.id];
      await multi.put(`/api/v1/panel/professionals/${prof.json.id}/schedule`, { weekly: [{ weekday: 2, start: "09:00", end: "12:00" }] });
      await multi.post("/api/v1/panel/time-off", { professionalId: prof.json.id, allDay: true, date: "2027-06-15", kind: "bloqueo" });
    }
    const o = await otro.post("/api/v1/panel/business", businessBody("Estética Ajena", `qa-${RUN}-oo`));
    expect(o.status).toBe(201);
    ids.o = o.json.id;
    tracker.businessIds.push(ids.o);
    ids.oOwnerProf = (await otro.get("/api/v1/panel/professionals")).json[0].id;
    const oProf = await otro.post("/api/v1/panel/professionals", { displayName: "Sofía" });
    ids.oProf = oProf.json.id;
    const oSvc = await otro.post("/api/v1/panel/services", { name: "Esmaltado", durationMin: 60, priceCents: 1_000_000, professionalIds: [ids.oProf] });
    ids.oService = oSvc.json.id;
    await otro.put(`/api/v1/panel/professionals/${ids.oProf}/schedule`, { weekly: [{ weekday: 2, start: "09:00", end: "12:00" }] });
    ids.oTimeOff = (await otro.post("/api/v1/panel/time-off", { professionalId: ids.oProf, allDay: true, date: "2027-06-15", kind: "bloqueo" })).json.id;
    expect(new Set([ids.aService, ids.bService, ids.oService]).size).toBe(3);
  });

  test("cambiar el negocio activo: cada contexto ve solo lo suyo y el cambio es explicito", async () => {
    const me = (await multi.get("/api/v1/panel/me")).json;
    expect(me.memberships.map((m: { businessId: string }) => m.businessId).sort()).toEqual([ids.a, ids.b].sort());
    expect(me.activeBusinessId).toBe(ids.b);
    const enB = (await multi.get("/api/v1/panel/services")).json;
    expect(enB.map((s: { id: string }) => s.id)).toEqual([ids.bService]);
    expect((await multi.get("/api/v1/panel/business")).json.id).toBe(ids.b);

    const cambio = await multi.put("/api/v1/panel/active-business", { businessId: ids.a });
    expect(cambio.status).toBe(200);
    expect(cambio.json).toEqual({ activeBusinessId: ids.a });
    expect((await multi.get("/api/v1/panel/services")).json.map((s: { id: string }) => s.id)).toEqual([ids.aService]);
    expect((await multi.get("/api/v1/panel/professionals")).json.map((p: { id: string }) => p.id)).toContain(ids.aProf);
    expect((await multi.get("/api/v1/panel/professionals")).json.map((p: { id: string }) => p.id)).not.toContain(ids.bProf);
    expect((await multi.get("/api/v1/panel/business")).json.name).toBe("Uñas Norte");

    const ajeno = await multi.put("/api/v1/panel/active-business", { businessId: ids.o });
    expect(ajeno.status).toBe(404);
    const inexistente = await multi.put("/api/v1/panel/active-business", { businessId: randomUUID() });
    expect(inexistente.status).toBe(404);
    expect(ajeno.json).toEqual(inexistente.json);
    expect((await multi.put("/api/v1/panel/active-business", { businessId: "no-uuid" })).status).toBe(400);
    expect((await multi.get("/api/v1/panel/me")).json.activeBusinessId).toBe(ids.a);

    expect((await multi.post("/api/v1/panel/services", { name: "Solo en A", durationMin: 15, priceCents: 5 })).status).toBe(201);
    await multi.put("/api/v1/panel/active-business", { businessId: ids.b });
    expect((await multi.get("/api/v1/panel/services")).json.map((s: { name: string }) => s.name)).toEqual(["Esmaltado"]);
  });

  test("una sesion nueva no tiene negocio activo: 409 hasta elegir", async () => {
    await multi.post("/api/auth/sign-out");
    expect((await multi.signIn()).status).toBe(200);
    const me = (await multi.get("/api/v1/panel/me")).json;
    expect(me.activeBusinessId).toBeNull();
    expect(me.memberships).toHaveLength(2);
    const sin = await multi.get("/api/v1/panel/services");
    expect(sin.status).toBe(409);
    expect(sin.json.error.code).toBe("NO_ACTIVE_BUSINESS");
    expect((await multi.post("/api/v1/panel/services", { name: "X1", durationMin: 15, priceCents: 5 })).status).toBe(409);
    expect((await multi.put("/api/v1/panel/active-business", { businessId: ids.a })).status).toBe(200);
    expect((await multi.get("/api/v1/panel/services")).status).toBe(200);
  });

  test("IDs cruzados: con A activo, cada ruta con ids de otro negocio responde 404 igual que un id inexistente y no cambia nada", async () => {
    await multi.put("/api/v1/panel/active-business", { businessId: ids.a });
    expect((await multi.patch(`/api/v1/panel/services/${ids.aService}`, { priceCents: 1_000_000 })).status, "control positivo: lo propio si responde").toBe(200);
    expect((await multi.put(`/api/v1/panel/professionals/${ids.aProf}/services`, { serviceIds: [ids.aService] })).status).toBe(200);
    const antes = await snapshot(otro);
    const antesB = await snapshot(multi);
    const fake = randomUUID();
    const baseBody = { weekly: [{ weekday: 1, start: "08:00", end: "09:00" }] };
    const casos: [string, string, string, unknown][] = [
      ["PATCH service ajeno", "PATCH", `/api/v1/panel/services/${ids.oService}`, { name: "Hackeado", priceCents: 1 }],
      ["DELETE service ajeno", "DELETE", `/api/v1/panel/services/${ids.oService}`, undefined],
      ["PUT service/professionals ajeno", "PUT", `/api/v1/panel/services/${ids.oService}/professionals`, { professionalIds: [] }],
      ["PUT service propio con prof ajeno", "PUT", `/api/v1/panel/services/${ids.aService}/professionals`, { professionalIds: [ids.oProf] }],
      ["POST service con prof ajeno", "POST", "/api/v1/panel/services", { name: "Con ajeno", durationMin: 30, priceCents: 1, professionalIds: [ids.oProf] }],
      ["PATCH professional ajeno", "PATCH", `/api/v1/panel/professionals/${ids.oProf}`, { displayName: "Hackeada" }],
      ["PUT professional/services ajeno", "PUT", `/api/v1/panel/professionals/${ids.oProf}/services`, { serviceIds: [] }],
      ["PUT professional propio con servicio ajeno", "PUT", `/api/v1/panel/professionals/${ids.aProf}/services`, { serviceIds: [ids.oService] }],
      ["GET schedule ajeno", "GET", `/api/v1/panel/professionals/${ids.oProf}/schedule`, undefined],
      ["PUT schedule ajeno", "PUT", `/api/v1/panel/professionals/${ids.oProf}/schedule`, baseBody],
      ["DELETE photo ajena", "DELETE", `/api/v1/panel/professionals/${ids.oProf}/photo`, undefined],
      ["POST invite ajeno", "POST", `/api/v1/panel/professionals/${ids.oProf}/invite`, { email: "x@example.com" }],
      ["POST time-off con prof ajeno", "POST", "/api/v1/panel/time-off", { professionalId: ids.oProf, allDay: true, date: "2027-07-01", kind: "bloqueo" }],
      ["DELETE time-off ajeno", "DELETE", `/api/v1/panel/time-off/${ids.oTimeOff}`, undefined],
    ];
    const respuestaFalsa: Record<string, unknown> = {};
    for (const [nombre, method, path, body] of casos) {
      const real = await multi.api(method, path, { body });
      const reemplazo = path.replaceAll(ids.oProf, fake).replaceAll(ids.oService, fake).replaceAll(ids.oTimeOff, fake);
      const bodyFalso = JSON.parse(JSON.stringify(body ?? null)?.replaceAll(ids.oProf, fake).replaceAll(ids.oService, fake) ?? "null");
      const falso = await multi.api(method, reemplazo, { body: bodyFalso ?? undefined });
      expect(real.status, nombre).toBe(404);
      expect(falso.status, `${nombre} (id inexistente)`).toBe(404);
      expect(real.json, `${nombre}: misma respuesta que un id inexistente`).toEqual(falso.json);
      respuestaFalsa[nombre] = real.json;
    }
    expect(await snapshot(otro)).toBe(antes);
    expect(await snapshot(multi)).toBe(antesB);
    const listas = JSON.stringify([
      (await multi.get("/api/v1/panel/services")).json,
      (await multi.get("/api/v1/panel/professionals")).json,
      (await multi.get("/api/v1/panel/time-off?from=2027-01-01&to=2027-12-31")).json,
    ]);
    for (const ajeno of [ids.oService, ids.oProf, ids.oTimeOff, ids.o]) expect(listas).not.toContain(ajeno);
    const imagen = await multi.api("PUT", `/api/v1/panel/professionals/${ids.oProf}/photo`, { form: { field: "file", bytes: await realPng(), type: "image/png" } });
    expect(imagen.status).toBe(404);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from professional where id = ${ids.oProf} and photo_url is not null`;
    expect(n).toBe(0);
  });

  test("HU-NEG-02: dos altas simultaneas con el mismo slug, solo una tiene exito", async ({ browser, baseURL }) => {
    const r1 = await newActor(browser, "carrera-1", baseURL!);
    const r2 = await newActor(browser, "carrera-2", baseURL!);
    try {
      await registerVerified(r1, tracker, "Carrera Uno");
      await registerVerified(r2, tracker, "Carrera Dos");
      const slug = `qa-${RUN}-carrera`;
      const [x, y] = await Promise.all([
        r1.post("/api/v1/panel/business", businessBody("Negocio Uno", slug)),
        r2.post("/api/v1/panel/business", businessBody("Negocio Dos", slug)),
      ]);
      for (const r of [x, y]) if (r.status === 201) tracker.businessIds.push(r.json.id);
      expect([x.status, y.status].sort()).toEqual([201, 409]);
      const perdedor = x.status === 409 ? x : y;
      expect(perdedor.json.error.code).toBe("SLUG_TAKEN");
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from business where lower(slug) = ${slug}`;
      expect(n).toBe(1);
      const quien = x.status === 201 ? r2 : r1;
      expect((await quien.get("/api/v1/panel/me")).json.memberships).toEqual([]);
    } finally {
      await r1.context.close();
      await r2.context.close();
    }
  });

  test("D-35: tercer negocio permitido y el cuarto en 24 horas da 429 con Retry-After", async () => {
    const tercero = await multi.post("/api/v1/panel/business", businessBody("Uñas Este", `qa-${RUN}-mc`));
    expect(tercero.status).toBe(201);
    ids.c = tercero.json.id;
    tracker.businessIds.push(ids.c);
    const cuarto = await multi.post("/api/v1/panel/business", businessBody("Uñas Oeste", `qa-${RUN}-md`));
    expect(cuarto.status).toBe(429);
    expect(cuarto.json.error.code).toBe("RATE_LIMITED");
    expect(Number(cuarto.headers["retry-after"])).toBeGreaterThan(0);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from business where slug = ${`qa-${RUN}-md`}`;
    expect(n).toBe(0);
    expect((await multi.get("/api/v1/panel/me")).json.memberships).toHaveLength(3);
  });
});
