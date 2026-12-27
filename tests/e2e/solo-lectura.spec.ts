import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { realPng } from "./support/images";
import { linkIn, waitForMessage } from "./support/outbox";

const tracker = new Tracker();
const RUN = Date.now().toString(36);
let sql: Sql;
let owner: Actor;
let pro: Actor;
const ids = { business: "", ownerProf: "", prof: "", service: "", timeOff: "", timeOffPro: "" };

const setStatus = async (status: string, trialEndsAt?: string) => {
  const rows = trialEndsAt
    ? await sql`update subscription set status = ${status}::subscription_status, trial_ends_at = ${trialEndsAt} where business_id = ${ids.business} returning id`
    : await sql`update subscription set status = ${status}::subscription_status where business_id = ${ids.business} returning id`;
  expect(rows).toHaveLength(1);
};

async function counts() {
  const [row] = await sql<Record<string, number>[]>`
    select (select count(*) from service where business_id = ${ids.business})::int as services,
           (select count(*) from professional where business_id = ${ids.business})::int as professionals,
           (select count(*) from time_off where business_id = ${ids.business})::int as time_off,
           (select count(*) from weekly_schedule where business_id = ${ids.business})::int as schedule,
           (select count(*) from invitation where business_id = ${ids.business})::int as invitations`;
  const [b] = await sql<{ name: string; brand_color: string; logo_url: string | null }[]>`select name, brand_color, logo_url from business where id = ${ids.business}`;
  return JSON.stringify({ ...row, ...b });
}

test.describe.configure({ mode: "serial" });

test.describe("decision K: negocio suspendido = panel en solo lectura; la prueba vencida no bloquea", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    owner = await newActor(browser, "k-dueno", baseURL!);
    pro = await newActor(browser, "k-pro", baseURL!);
    await registerVerified(owner, tracker, "Dueña Suspendida");
    await registerVerified(pro, tracker, "Pro Suspendido");
    const b = await owner.post("/api/v1/panel/business", { name: "Negocio K", slug: `qa-${RUN}-k`, category: "barberia", phone: "11 3333-0000" });
    expect(b.status).toBe(201);
    ids.business = b.json.id;
    tracker.businessIds.push(ids.business);
    ids.ownerProf = (await owner.get("/api/v1/panel/professionals")).json[0].id;
    ids.prof = (await owner.post("/api/v1/panel/professionals", { displayName: "Pro K" })).json.id;
    ids.service = (await owner.post("/api/v1/panel/services", { name: "Corte K", durationMin: 30, priceCents: 100, professionalIds: [ids.prof] })).json.id;
    ids.timeOff = (await owner.post("/api/v1/panel/time-off", { professionalId: ids.prof, allDay: true, date: "2027-04-05", kind: "bloqueo" })).json.id;
    expect((await owner.post(`/api/v1/panel/professionals/${ids.prof}/invite`, { email: pro.email })).status).toBe(201);
    const mail = await waitForMessage(pro.email, "Te invitaron");
    tracker.files.push(mail.file);
    expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
    await pro.put("/api/v1/panel/active-business", { businessId: ids.business });
    ids.timeOffPro = (await pro.post("/api/v1/panel/time-off", { professionalId: ids.prof, allDay: true, date: "2027-04-06", kind: "bloqueo" })).json.id;
  });

  test.afterAll(async () => {
    await owner?.context.close();
    await pro?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("suspendida: toda mutacion del panel da 403 READ_ONLY (tambien con cuerpo invalido) y no cambia nada", async () => {
    await setStatus("suspendida");
    const antes = await counts();
    const png = await realPng();
    const mutaciones: [string, string, string, unknown?, boolean?][] = [
      ["PATCH business", "PATCH", "/api/v1/panel/business", { name: "Cambiado" }],
      ["PATCH business con cuerpo invalido", "PATCH", "/api/v1/panel/business", { slotIntervalMin: 99 }],
      ["PUT brand", "PUT", "/api/v1/panel/business/brand", { brandColor: "#ff0000" }],
      ["PUT brand invalido", "PUT", "/api/v1/panel/business/brand", { brandColor: "nada" }],
      ["PUT logo", "PUT", "/api/v1/panel/business/images/logo", undefined, true],
      ["DELETE logo", "DELETE", "/api/v1/panel/business/images/logo"],
      ["POST service", "POST", "/api/v1/panel/services", { name: "Nuevo", durationMin: 30, priceCents: 1 }],
      ["POST service invalido", "POST", "/api/v1/panel/services", {}],
      ["PATCH service", "PATCH", `/api/v1/panel/services/${ids.service}`, { priceCents: 5 }],
      ["DELETE service", "DELETE", `/api/v1/panel/services/${ids.service}`],
      ["PUT service/professionals", "PUT", `/api/v1/panel/services/${ids.service}/professionals`, { professionalIds: [] }],
      ["POST professional", "POST", "/api/v1/panel/professionals", { displayName: "Nuevo" }],
      ["PATCH professional", "PATCH", `/api/v1/panel/professionals/${ids.prof}`, { active: false }],
      ["PUT professional photo", "PUT", `/api/v1/panel/professionals/${ids.prof}/photo`, undefined, true],
      ["DELETE professional photo", "DELETE", `/api/v1/panel/professionals/${ids.prof}/photo`],
      ["PUT professional/services", "PUT", `/api/v1/panel/professionals/${ids.prof}/services`, { serviceIds: [] }],
      ["PUT schedule", "PUT", `/api/v1/panel/professionals/${ids.prof}/schedule`, { weekly: [{ weekday: 1, start: "09:00", end: "10:00" }] }],
      ["POST invite", "POST", `/api/v1/panel/professionals/${ids.ownerProf}/invite`, { email: `x-${randomUUID().slice(0, 6)}@example.com` }],
      ["POST time-off", "POST", "/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-04-10", kind: "feriado" }],
      ["DELETE time-off", "DELETE", `/api/v1/panel/time-off/${ids.timeOff}`],
    ];
    for (const [nombre, method, path, body, imagen] of mutaciones) {
      const r = await owner.api(method, path, imagen ? { form: { field: "file", bytes: png, type: "image/png" } } : { body });
      expect(r.status, nombre).toBe(403);
      expect(r.json.error.code, nombre).toBe("READ_ONLY");
    }
    const delPro = await pro.post("/api/v1/panel/time-off", { professionalId: ids.prof, allDay: true, date: "2027-04-12", kind: "bloqueo" });
    expect(delPro.status, "el profesional tampoco muta").toBe(403);
    expect(delPro.json.error.code).toBe("READ_ONLY");
    expect((await pro.del(`/api/v1/panel/time-off/${ids.timeOffPro}`)).json.error.code).toBe("READ_ONLY");
    expect(await counts()).toBe(antes);
  });

  test("suspendida: las lecturas y la vista previa de color siguen; crear otro negocio responde 403 OWNER_SUSPENDED (DIR-01)", async () => {
    for (const path of [
      "/api/v1/panel/business",
      "/api/v1/panel/services",
      "/api/v1/panel/professionals",
      `/api/v1/panel/professionals/${ids.prof}/schedule`,
      "/api/v1/panel/time-off?from=2027-04-01&to=2027-04-30",
      "/api/v1/panel/me",
      "/api/v1/panel/business/slug-check?slug=libre-" + RUN,
    ]) {
      const r = await owner.get(path);
      expect(r.status, path).toBe(200);
    }
    expect((await pro.get("/api/v1/panel/time-off?from=2027-04-01&to=2027-04-30")).status).toBe(200);
    expect((await owner.get("/api/v1/panel/business")).json.name).toBe("Negocio K");
    const preview = await owner.post("/api/v1/panel/business/brand/preview", { brandColor: "#1d4ed8" });
    expect(preview.status).toBe(200);
    expect(preview.json.brandStrong).toBe("#1d4ed8");
    const [{ color }] = await sql<{ color: string }[]>`select brand_color as color from business where id = ${ids.business}`;
    expect(color).toBe("#0a0a0a");

    // DIR-01 (cambia el comportamiento aprobado antes): un dueño con un negocio suspendido no puede crear otro.
    expect((await owner.get("/api/v1/panel/me")).json.canCreateBusiness).toBe(false);
    const otro = await owner.post("/api/v1/panel/business", { name: "Negocio K2", slug: `qa-${RUN}-k2`, category: "otro", whatsapp: "11 3333-0001" });
    expect(otro.status, JSON.stringify(otro.json)).toBe(403);
    expect(otro.json.error.code).toBe("OWNER_SUSPENDED");
    expect(otro.json.error.message).toBe("Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.");
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from business where slug = ${`qa-${RUN}-k2`}`;
    expect(n, "no se crea nada").toBe(0);
    const aun = await owner.patch("/api/v1/panel/business", { name: "Sigue bloqueado" });
    expect(aun.status).toBe(403);
    expect(aun.json.error.code).toBe("READ_ONLY");
  });

  test("reactivar libera las mutaciones; la prueba vencida o con fecha pasada NO bloquea; cancelada se observa", async () => {
    const puedeMutar = async (nombre: string) => {
      const r = await owner.patch("/api/v1/panel/business", { description: `estado ${nombre}` });
      return r.status;
    };
    await setStatus("activa");
    expect(await puedeMutar("activa")).toBe(200);
    await setStatus("prueba", "2020-01-01T00:00:00Z");
    expect(await puedeMutar("prueba con fecha pasada"), "prueba vencida por fecha").toBe(200);
    expect((await owner.post("/api/v1/panel/services", { name: "En prueba vencida", durationMin: 15, priceCents: 1 })).status).toBe(201);
    await setStatus("vencida");
    expect(await puedeMutar("vencida"), "estado vencida").toBe(200);
    expect((await owner.get("/api/v1/panel/business")).status).toBe(200);
    await setStatus("cancelada");
    const cancelada = await puedeMutar("cancelada");
    test.info().annotations.push({ type: "observacion", description: `mutar con suscripcion "cancelada" -> ${cancelada}` });
    await setStatus("suspendida");
    expect(await puedeMutar("suspendida")).toBe(403);
    await setStatus("prueba", new Date(Date.now() + 30 * 86_400_000).toISOString());
    expect(await puedeMutar("prueba restaurada")).toBe(200);
    expect((await owner.get("/api/v1/panel/me")).json.canCreateBusiness, "al levantar la suspensión vuelve a poder crear").toBe(true);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from subscription where business_id = ${ids.business} and status = 'prueba'`;
    expect(n).toBe(1);
  });
});
