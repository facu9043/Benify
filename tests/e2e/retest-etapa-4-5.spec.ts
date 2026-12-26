import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, ipFor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { realPng } from "./support/images";
import { linkIn, messagesTo, waitForMessage } from "./support/outbox";

/** Re-test de QA-E45-01/02 y OBS-1/3/4 más D-42 (correcciones 158fd41..47af789). */

const tracker = new Tracker();
const RUN = Date.now().toString(36);
const WHATSAPP_MSG = "WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000";
let sql: Sql;
let owner: Actor;
let pro: Actor;
let other: Actor;
const ids = { business: "", otherBusiness: "", ownerProf: "", prof: "", otherProf: "", service: "" };

async function snapshot() {
  const [counts] = await sql<Record<string, number>[]>`
    select (select count(*) from service where business_id = ${ids.business})::int as services,
           (select count(*) from professional where business_id = ${ids.business})::int as professionals,
           (select count(*) from time_off where business_id = ${ids.business})::int as time_off,
           (select count(*) from invitation where business_id = ${ids.business})::int as invitations,
           (select count(*) from weekly_schedule where business_id = ${ids.business})::int as schedule`;
  const [row] = await sql`select name, description, address, phone, whatsapp, instagram, contact_email, brand_color, logo_url from business where id = ${ids.business}`;
  return JSON.stringify({ ...counts, ...row });
}

const raw = (actor: Actor, method: string, path: string, body: string | undefined, contentType: string | null) =>
  actor.page.evaluate(
    async ({ method, path, body, contentType }) => {
      // Con un cuerpo binario el navegador no agrega Content-Type por su cuenta.
      const init: RequestInit = { method, body: body === undefined ? undefined : new TextEncoder().encode(body) };
      if (contentType !== null) init.headers = { "content-type": contentType };
      const res = await fetch(path, init);
      const text = await res.text();
      return { status: res.status, code: text ? (JSON.parse(text).error?.code ?? null) : null };
    },
    { method, path, body, contentType },
  );

test.describe.configure({ mode: "serial" });

test.describe("re-test de las correcciones de QA de las etapas 4-5", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    owner = await newActor(browser, "rt-dueno", baseURL!);
    pro = await newActor(browser, "rt-pro", baseURL!);
    other = await newActor(browser, "rt-otro", baseURL!);
    await registerVerified(owner, tracker, "Dueña Retest");
    await registerVerified(pro, tracker, "Pro Retest");
    await registerVerified(other, tracker, "Otro Retest");

    const b = await owner.post("/api/v1/panel/business", { name: "Negocio Retest", slug: `qa-${RUN}-rt`, category: "barberia", phone: "11 3333-0000" });
    expect(b.status, JSON.stringify(b.json)).toBe(201);
    ids.business = b.json.id;
    tracker.businessIds.push(ids.business);
    const o = await other.post("/api/v1/panel/business", { name: "Negocio Ajeno", slug: `qa-${RUN}-aj`, category: "otro", phone: "11 4444-0000" });
    expect(o.status, JSON.stringify(o.json)).toBe(201);
    ids.otherBusiness = o.json.id;
    tracker.businessIds.push(ids.otherBusiness);

    ids.ownerProf = (await owner.get("/api/v1/panel/professionals")).json[0].id;
    ids.otherProf = (await other.get("/api/v1/panel/professionals")).json[0].id;
    ids.prof = (await owner.post("/api/v1/panel/professionals", { displayName: "Pro Invitado" })).json.id;
    ids.service = (await owner.post("/api/v1/panel/services", { name: "Corte RT", durationMin: 30, priceCents: 100 })).json.id;

    expect((await owner.post(`/api/v1/panel/professionals/${ids.prof}/invite`, { email: pro.email })).status).toBe(201);
    const mail = await waitForMessage(pro.email, "Te invitaron");
    tracker.files.push(mail.file);
    expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
    expect((await pro.put("/api/v1/panel/active-business", { businessId: ids.business })).status).toBe(200);
  });

  test.afterAll(async () => {
    await owner?.context.close();
    await pro?.context.close();
    await other?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("QA-E45-01: NUL y otros controles dan 400 en todos los campos de texto y no guardan nada", async () => {
    const antes = await snapshot();
    const controles = { NUL: "\u0000", SOH: "\u0001", DEL: "\u007f", NEL: "\u0085", ESC: "\u001b" };
    const casos: [string, (v: string) => Promise<{ status: number; json: unknown }>][] = [
      ["service.name", (v) => owner.post("/api/v1/panel/services", { name: v, durationMin: 15, priceCents: 1 })],
      ["service.description", (v) => owner.post("/api/v1/panel/services", { name: "Desc", description: v, durationMin: 15, priceCents: 1 })],
      ["service PATCH name", (v) => owner.patch(`/api/v1/panel/services/${ids.service}`, { name: v })],
      ["professional.displayName", (v) => owner.post("/api/v1/panel/professionals", { displayName: v })],
      ["professional PATCH displayName", (v) => owner.patch(`/api/v1/panel/professionals/${ids.prof}`, { displayName: v })],
      ...(["name", "description", "address", "phone", "whatsapp", "instagram", "contactEmail"] as const).map(
        (f) => [`business.${f}`, (v: string) => owner.patch("/api/v1/panel/business", { [f]: v })] as [string, (v: string) => Promise<{ status: number; json: unknown }>],
      ),
      ["business alta name", (v) => owner.post("/api/v1/panel/business", { name: v, slug: `qa-${RUN}-nul`, category: "otro", phone: "11 1111-0000" })],
      ["business alta slug", (v) => owner.post("/api/v1/panel/business", { name: "Alta", slug: v, category: "otro", phone: "11 1111-0000" })],
      ["brandColor", (v) => owner.put("/api/v1/panel/business/brand", { brandColor: v })],
      ["time-off.reason", (v) => owner.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-08-01", kind: "bloqueo", reason: v })],
      ["invite.email", (v) => owner.post(`/api/v1/panel/professionals/${ids.ownerProf}/invite`, { email: v })],
      ["slug-check?slug", (v) => owner.get(`/api/v1/panel/business/slug-check?slug=${encodeURIComponent(v)}`)],
      ["time-off?from", (v) => owner.get(`/api/v1/panel/time-off?from=${encodeURIComponent(v)}&to=2027-12-31`)],
      ["auth sign-up name", (v) => owner.api("POST", "/api/auth/sign-up/email", { body: { name: v, email: `qa-rt-${randomUUID().slice(0, 8)}@example.com`, password: "contrasena-de-prueba-91" }, headers: { "x-real-ip": ipFor(`rt-up-${randomUUID()}`) } })],
      ["auth sign-in email", (v) => owner.api("POST", "/api/auth/sign-in/email", { body: { email: v, password: "contrasena-de-prueba-91" }, headers: { "x-real-ip": ipFor(`rt-in-${randomUUID()}`) } })],
      ["auth reset email", (v) => owner.api("POST", "/api/auth/request-password-reset", { body: { email: v }, headers: { "x-real-ip": ipFor(`rt-re-${randomUUID()}`) } })],
      ["auth update-user name", (v) => owner.api("POST", "/api/auth/update-user", { body: { name: v } })],
    ];
    const fallas: string[] = [];
    let total = 0;
    for (const [campo, pedir] of casos) {
      // slug-check tiene límite de 30/min: con NUL y SOH alcanza.
      for (const [nombre, c] of Object.entries(controles)) {
        const r = await pedir(`ab${c}cd`);
        total += 1;
        if (r.status !== 400) fallas.push(`${campo} ${nombre} -> ${r.status}`);
      }
    }
    // Salto de línea en campos de una sola línea.
    for (const [campo, pedir] of casos.filter(([c]) => ["service.name", "business.name", "business.address", "professional.displayName", "time-off.reason"].includes(c))) {
      const r = await pedir("ab\ncd");
      total += 1;
      if (r.status !== 400) fallas.push(`${campo} LF -> ${r.status}`);
    }
    test.info().annotations.push({ type: "observacion", description: `controles: ${total} pedidos, ${fallas.length} distintos de 400` });
    expect(fallas).toEqual([]);
    expect(await snapshot()).toBe(antes);
  });

  test("QA-E45-01: ids, rutas y parametros con %00 o sustitutos sueltos nunca dan 500", async () => {
    const rutas: [string, string][] = [
      ["GET", "/api/v1/panel/professionals/%00/schedule"],
      ["DELETE", "/api/v1/panel/services/%00"],
      ["DELETE", "/api/v1/panel/time-off/%00"],
      ["GET", "/media/%00.webp"],
      ["GET", "/api/auth/reset-password/%00?callbackURL=/ingresar/restablecer"],
      ["GET", "/api/auth/verify-email?token=%00"],
    ];
    const estados: Record<string, number> = {};
    for (const [method, path] of rutas) estados[`${method} ${path}`] = (await owner.api(method, path)).status;
    estados["invitacion %00"] = (await owner.post("/api/v1/invitations/%00/accept")).status;
    estados["sustituto suelto"] = (await owner.post("/api/v1/panel/professionals", { displayName: "x\ud800y", active: false })).status;
    test.info().annotations.push({ type: "observacion", description: JSON.stringify(estados) });
    expect(Object.entries(estados).filter(([, s]) => s >= 500)).toEqual([]);
  });

  test("D-43: saltos de linea y tabulacion se aceptan en las descripciones", async () => {
    const texto = "Primera línea\nSegunda\tcon tab\r\nTercera";
    const negocio = await owner.patch("/api/v1/panel/business", { description: texto });
    expect(negocio.status, JSON.stringify(negocio.json)).toBe(200);
    expect(negocio.json.description).toBe(texto);
    const servicio = await owner.post("/api/v1/panel/services", { name: "Con saltos", description: texto, durationMin: 15, priceCents: 1 });
    expect(servicio.status, JSON.stringify(servicio.json)).toBe(201);
    expect(servicio.json.description).toBe(texto);
    const patch = await owner.patch(`/api/v1/panel/services/${ids.service}`, { description: texto });
    expect(patch.status).toBe(200);
    expect(patch.json.description).toBe(texto);
  });

  test("QA-E45-02: reseteo sin redirectTo apunta a /ingresar/restablecer y el enlace sirve de punta a punta", async ({ browser, baseURL }) => {
    const user = await newActor(browser, "rt-reset", baseURL!);
    try {
      await registerVerified(user, tracker, "Persona Reseteo");
      for (const [i, body] of [{}, { redirectTo: "" }].entries()) {
        const vistos = (await messagesTo(user.email)).length;
        const req = await user.api("POST", "/api/auth/request-password-reset", { body: { email: user.email, ...body }, headers: { "x-real-ip": ipFor(`rt-def-${i}`) } });
        expect(req.status, JSON.stringify(req.json)).toBe(200);
        await expect.poll(async () => (await messagesTo(user.email)).length).toBe(vistos + 1);
        const mail = (await messagesTo(user.email)).at(-1)!;
        tracker.files.push(mail.file);
        const link = new URL(linkIn(mail));
        expect(link.searchParams.get("callbackURL")).toBe("/ingresar/restablecer");
        const resp = await user.context.request.get(link.href, { maxRedirects: 0 });
        expect(resp.status()).toBe(302);
        const location = new URL(resp.headers()["location"]!, baseURL);
        expect(location.origin).toBe(new URL(baseURL!).origin);
        expect(location.pathname).toBe("/ingresar/restablecer");
        const token = location.searchParams.get("token")!;
        expect(token.length).toBeGreaterThan(10);
        if (i === 1) {
          const nueva = "otra-contrasena-de-prueba-47";
          const reset = await user.api("POST", "/api/auth/reset-password", { body: { token, newPassword: nueva } });
          expect(reset.status, JSON.stringify(reset.json)).toBe(200);
          expect((await user.signIn(nueva)).status).toBe(200);
        }
      }
    } finally {
      await user.context.close();
    }
  });

  test("QA-E45-02: un redirectTo ajeno da 403 y no manda email", async ({ baseURL }) => {
    const ajenos = [
      "https://evil.example/robar",
      "//evil.example/robar",
      "http://127.0.0.1.evil.example/x",
      "http://127.0.0.1:9999/ingresar/restablecer",
      `${baseURL}@evil.example/`,
      "/\\evil.example",
      "javascript:alert(1)",
    ];
    const antes = (await messagesTo(other.email)).length;
    const estados: Record<string, number> = {};
    for (const [i, redirectTo] of ajenos.entries()) {
      const r = await owner.api("POST", "/api/auth/request-password-reset", { body: { email: other.email, redirectTo }, headers: { "x-real-ip": ipFor(`rt-ajeno-${i}`) } });
      estados[redirectTo] = r.status;
    }
    test.info().annotations.push({ type: "observacion", description: JSON.stringify(estados) });
    expect(Object.values(estados)).toEqual(ajenos.map(() => 403));
    await owner.page.waitForTimeout(1500);
    expect((await messagesTo(other.email)).length).toBe(antes);
  });

  test("OBS-1 / D-41: el profesional lee y edita su horario; el de otro 403; otro negocio 404", async () => {
    const url = (id: string) => `/api/v1/panel/professionals/${id}/schedule`;
    const weekly = [{ weekday: 1, start: "09:00", end: "13:00" }, { weekday: 1, start: "16:00", end: "20:00" }];
    expect((await owner.put(url(ids.ownerProf), { weekly: [weekly[0]] })).status).toBe(200);
    expect((await other.put(url(ids.otherProf), { weekly: [weekly[1]] })).status).toBe(200);

    expect((await pro.get(url(ids.prof))).status).toBe(200);
    const put = await pro.put(url(ids.prof), { weekly });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    expect((await pro.get(url(ids.prof))).json.weekly).toHaveLength(2);
    expect((await owner.get(url(ids.prof))).json.weekly).toEqual(put.json.weekly);
    expect((await pro.put(url(ids.prof), { weekly: [{ weekday: 1, start: "10:00", end: "09:00" }] })).status).toBe(400);

    expect((await pro.get(url(ids.ownerProf))).status).toBe(403);
    expect((await pro.put(url(ids.ownerProf), { weekly: [] })).status).toBe(403);
    expect((await pro.get(url(ids.otherProf))).status).toBe(404);
    expect((await pro.put(url(ids.otherProf), { weekly: [] })).status).toBe(404);
    expect((await pro.get(url(randomUUID()))).status).toBe(404);
    expect((await pro.put(url(randomUUID()), { weekly: [] })).status).toBe(404);
    expect((await owner.get(url(ids.ownerProf))).json.weekly).toHaveLength(1);
    expect((await other.get(url(ids.otherProf))).json.weekly).toHaveLength(1);
    // El resto de las rutas del profesional siguen siendo del dueño.
    expect((await pro.patch(`/api/v1/panel/professionals/${ids.prof}`, { displayName: "Yo" })).status).toBe(403);
    expect((await pro.put(`/api/v1/panel/professionals/${ids.prof}/services`, { serviceIds: [] })).status).toBe(403);
  });

  test("OBS-4 / D-38: CA-TEL-01..06 en phone y whatsapp por la API del negocio", async () => {
    const celulares: [string, string, string][] = [
      ["CA-TEL-01", "+54 9 11 5555 0000", "+5491155550000"],
      ["CA-TEL-03 CABA", "011 15 5555-0000", "+5491155550000"],
      ["CA-TEL-03 Cordoba", "0351 15 555-0000", "+5493515550000"],
      ["CA-TEL-03 Bariloche", "02944 15 55-0000", "+5492944550000"],
      ["CA-TEL-04 sin 0", "11 5555-0000", "+5491155550000"],
      ["CA-TEL-04 con 0", "011 5555-0000", "+5491155550000"],
      ["CA-TEL-06 parentesis", "+54 9 (11) 5555-0000", "+5491155550000"],
      ["CA-TEL-06 sin +", "54 9 11 5555 0000", "+5491155550000"],
      ["CA-TEL-06 0054", "0054 9 11 5555 0000", "+5491155550000"],
    ];
    for (const [ca, entrada, esperado] of celulares) {
      for (const campo of ["phone", "whatsapp"] as const) {
        const r = await owner.patch("/api/v1/panel/business", { [campo]: entrada });
        expect(r.status, `${ca} ${campo} ${entrada} ${JSON.stringify(r.json)}`).toBe(200);
        expect(r.json[campo], `${ca} ${campo} ${entrada}`).toBe(esperado);
      }
    }
    for (const entrada of ["+54 11 4555-1234", "0054 11 4555-1234", "54 11 4555-1234"]) {
      const r = await owner.patch("/api/v1/panel/business", { phone: entrada });
      expect(r.status, `CA-TEL-02 ${entrada}`).toBe(200);
      expect(r.json.phone, `CA-TEL-02 ${entrada}: fijo, sin 9`).toBe("+541145551234");
    }
    const antes = await snapshot();
    for (const entrada of ["5555-0000", "15 5555-0000", "123", "abc"]) {
      for (const campo of ["phone", "whatsapp"] as const) {
        const r = await owner.patch("/api/v1/panel/business", { [campo]: entrada });
        expect(r.status, `CA-TEL-05 ${campo} ${entrada}`).toBe(400);
        expect(r.json.error.fields[campo], `CA-TEL-05 ${campo} ${entrada}`).toContain("código de área");
      }
    }
    expect(await snapshot()).toBe(antes);
  });

  test("OBS-4 / D-38: CA-TEL-09/11, whatsapp rechaza un fijo con el mensaje exacto y phone lo acepta", async () => {
    const antes = await snapshot();
    for (const fijo of ["+54 11 4555-1234", "0054 351 455-1234", "54 11 4555-1234"]) {
      const patch = await owner.patch("/api/v1/panel/business", { whatsapp: fijo });
      expect(patch.status, fijo).toBe(400);
      expect(patch.json.error.fields.whatsapp).toBe(WHATSAPP_MSG);
      const alta = await owner.post("/api/v1/panel/business", { name: "Con fijo", slug: `qa-${RUN}-wa`, category: "otro", whatsapp: fijo });
      expect(alta.status, fijo).toBe(400);
      expect(alta.json.error.fields.whatsapp).toBe(WHATSAPP_MSG);
    }
    expect(await snapshot()).toBe(antes);
    const alta = await owner.post("/api/v1/panel/business", { name: "Solo fijo", slug: `qa-${RUN}-fj`, category: "otro", phone: "+54 11 4555-1234" });
    expect(alta.status, JSON.stringify(alta.json)).toBe(201);
    tracker.businessIds.push(alta.json.id);
    expect(alta.json.phone).toBe("+541145551234");
    expect(alta.json.whatsapp).toBeNull();
    expect((await owner.put("/api/v1/panel/active-business", { businessId: ids.business })).status).toBe(200);
  });

  test("OBS-3 / D-40: text/plain, sin tipo y formulario dan 415 y no cambian nada; multipart en subidas", async () => {
    const antes = await snapshot();
    const rutas: [string, string, unknown][] = [
      ["PATCH", "/api/v1/panel/business", { name: "Colado" }],
      ["PUT", "/api/v1/panel/business/brand", { brandColor: "#ff0000" }],
      ["POST", "/api/v1/panel/business/brand/preview", { brandColor: "#ff0000" }],
      ["POST", "/api/v1/panel/business", { name: "Colado", slug: `qa-${RUN}-ct`, category: "otro", phone: "11 1111-0000" }],
      ["PUT", "/api/v1/panel/active-business", { businessId: ids.business }],
      ["POST", "/api/v1/panel/services", { name: "Colado", durationMin: 15, priceCents: 1 }],
      ["PATCH", `/api/v1/panel/services/${ids.service}`, { name: "Colado" }],
      ["PUT", `/api/v1/panel/services/${ids.service}/professionals`, { professionalIds: [] }],
      ["POST", "/api/v1/panel/professionals", { displayName: "Colado" }],
      ["PATCH", `/api/v1/panel/professionals/${ids.prof}`, { displayName: "Colado" }],
      ["PUT", `/api/v1/panel/professionals/${ids.prof}/services`, { serviceIds: [] }],
      ["PUT", `/api/v1/panel/professionals/${ids.prof}/schedule`, { weekly: [] }],
      ["POST", `/api/v1/panel/professionals/${ids.ownerProf}/invite`, { email: "colado@example.com" }],
      ["POST", "/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-09-01", kind: "bloqueo" }],
    ];
    const fallas: string[] = [];
    for (const [method, path, body] of rutas) {
      for (const tipo of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", null]) {
        const r = await raw(owner, method, path, JSON.stringify(body), tipo);
        if (r.status !== 415 || r.code !== "UNSUPPORTED_MEDIA_TYPE") fallas.push(`${method} ${path} ${tipo} -> ${r.status} ${r.code}`);
      }
    }
    for (const path of ["/api/v1/panel/business/images/logo", "/api/v1/panel/business/images/cover", `/api/v1/panel/professionals/${ids.prof}/photo`]) {
      for (const tipo of ["text/plain", "application/json", "image/png", null]) {
        const r = await raw(owner, "PUT", path, "x", tipo);
        if (r.status !== 415) fallas.push(`PUT ${path} ${tipo} -> ${r.status} ${r.code}`);
      }
    }
    expect(fallas).toEqual([]);
    expect(await snapshot()).toBe(antes);

    const conCharset = await raw(owner, "PATCH", "/api/v1/panel/business", JSON.stringify({ address: "Con charset 1" }), "Application/JSON; charset=utf-8");
    expect(conCharset.status).toBe(200);
    const png = { field: "file", bytes: await realPng(), type: "image/png" };
    expect((await owner.api("PUT", "/api/v1/panel/business/images/logo", { form: png })).status).toBe(200);
    expect((await owner.api("PUT", `/api/v1/panel/professionals/${ids.prof}/photo`, { form: png })).status).toBe(200);
    expect((await owner.del("/api/v1/panel/business/images/logo")).status).toBeLessThan(300);
  });

  test("D-42: suspended en me y en BusinessDto, para el duenio y el profesional", async () => {
    const leer = async () => ({
      business: (await owner.get("/api/v1/panel/business")).json.suspended,
      duenio: (await owner.get("/api/v1/panel/me")).json.memberships.find((m: { businessId: string }) => m.businessId === ids.business).suspended,
      profesional: (await pro.get("/api/v1/panel/me")).json.memberships[0].suspended,
      ajeno: (await other.get("/api/v1/panel/me")).json.memberships[0].suspended,
    });
    const setStatus = async (status: string) => {
      const rows = await sql`update subscription set status = ${status}::subscription_status where business_id = ${ids.business} returning id`;
      expect(rows).toHaveLength(1);
    };
    expect(await leer()).toEqual({ business: false, duenio: false, profesional: false, ajeno: false });
    await setStatus("suspendida");
    expect(await leer()).toEqual({ business: true, duenio: true, profesional: true, ajeno: false });
    const bloqueado = await pro.put(`/api/v1/panel/professionals/${ids.prof}/schedule`, { weekly: [] });
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.json.error.code).toBe("READ_ONLY");
    expect((await pro.get(`/api/v1/panel/professionals/${ids.prof}/schedule`)).status).toBe(200);
    for (const status of ["vencida", "prueba"]) {
      await setStatus(status);
      expect(await leer(), status).toEqual({ business: false, duenio: false, profesional: false, ajeno: false });
    }
  });
});
