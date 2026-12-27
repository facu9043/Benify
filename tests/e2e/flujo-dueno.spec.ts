import { wcagContrast } from "culori";
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Actor, newActor, registerVerified, signUpInvited } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { dimensions, fakeJpeg, jpegMagicOversized, jpegMagicThenGarbage, noisyPng, realJpeg, realPng, realWebp, svgFile } from "./support/images";
import { linkIn, waitForMessage } from "./support/outbox";

const tracker = new Tracker();
const RUN = Date.now().toString(36);
const SLUG = `qa-${RUN}-flujo`;
let sql: Sql;
let owner: Actor;
let invitee: Actor;
let baseUrl = "";
const state = {
  businessId: "",
  ownerProfessionalId: "",
  serviceId: "",
  secondServiceId: "",
  professionalId: "",
  logoUrl: "",
  timeOffId: "",
  invitationToken: "",
};

const ARG = "-03:00";

test.describe.configure({ mode: "serial" });

test.describe("flujo completo del duenio por HTTP en el navegador (etapas 4 y 5)", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    baseUrl = baseURL!;
    owner = await newActor(browser, "dueno", baseURL!);
    invitee = await newActor(browser, "invitado", baseURL!);
  });

  test.afterAll(async () => {
    await owner?.context.close();
    await invitee?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("HU-NEG-01: cuenta de duenio habilitada, login y /me", async () => {
    await registerVerified(owner, tracker, "Dueña de Prueba");
    const me = await owner.get("/api/v1/panel/me");
    expect(me.status).toBe(200);
    expect(me.json).toEqual({
      user: { id: owner.userId, name: "Dueña de Prueba", email: owner.email, emailVerified: true, isSuperAdmin: false, twoFactorEnabled: false },
      memberships: [],
      activeBusinessId: null,
      canCreateBusiness: true,
      createBlockedReason: null,
      ownerInvitationPrefill: null,
    });
    expect(me.headers["cache-control"]).toBe("no-store");
    expect((await owner.get("/api/v1/panel/business")).json.error.code).toBe("NO_ACTIVE_BUSINESS");
    expect((await owner.get("/api/v1/panel/business")).status).toBe(409);
  });

  test("RNF-SEG-08: una mutacion sin Origin o con Origin ajeno da 403 y no crea nada", async () => {
    const url = `${baseUrl}/api/v1/panel/business`;
    const data = { name: "Negocio CSRF", slug: `qa-${RUN}-csrf`, category: "otro", phone: "11 5555-0000" };
    const sinOrigin = await owner.context.request.post(url, { data });
    expect(sinOrigin.status()).toBe(403);
    const ajeno = await owner.context.request.post(url, { data, headers: { origin: "https://evil.example" } });
    expect(ajeno.status()).toBe(403);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from business where slug = ${`qa-${RUN}-csrf`}`;
    expect(n).toBe(0);
    const get = await owner.context.request.get(`${baseUrl}/api/v1/panel/me`);
    expect(get.status()).toBe(200);
  });

  test("HU-NEG-02: slug-check (libre, tomado, reservado, invalido) con la misma forma de respuesta", async () => {
    const check = async (slug: string) => (await owner.get(`/api/v1/panel/business/slug-check?slug=${encodeURIComponent(slug)}`)).json;
    expect(await check(SLUG)).toEqual({ slug: SLUG, available: true, reason: null });
    expect((await check("admin")).reason).toBe("reserved");
    for (const reservado of ["media", "invitacion", "super-admin", "cancelar", "beni", "ADMIN"]) {
      expect((await check(reservado)).available, reservado).toBe(false);
    }
    for (const malo of ["ab", "-ab", "a--b", "Barberia_Pulgar", "con espacio", "a".repeat(41)]) {
      const r = await check(malo);
      expect(r.available, malo).toBe(false);
      expect(r.reason, malo).toBe("invalid");
    }
    expect(await check("barberia-pulgar-".padEnd(40, "x"))).toMatchObject({ available: true });
    expect((await owner.get("/api/v1/panel/business/slug-check")).status).toBe(400);
  });

  test("HU-NEG-02/03: alta con validaciones, telefono normalizado, slug normalizado y 409 si esta tomado", async () => {
    const base = { name: "Barbería QA", category: "barberia", phone: "11 5555-0000" };
    const sinTel = await owner.post("/api/v1/panel/business", { name: "Barbería QA", slug: SLUG, category: "barberia" });
    expect(sinTel.status).toBe(400);
    expect(sinTel.json.error.fields.phone).toBeTruthy();
    const nombreCorto = await owner.post("/api/v1/panel/business", { ...base, name: "A", slug: SLUG });
    expect(nombreCorto.status).toBe(400);
    expect(nombreCorto.json.error.fields.name).toBeTruthy();
    const telMalo = await owner.post("/api/v1/panel/business", { ...base, phone: "123", slug: SLUG });
    expect(telMalo.status).toBe(400);
    const rubroMalo = await owner.post("/api/v1/panel/business", { ...base, category: "taller", slug: SLUG });
    expect(rubroMalo.status).toBe(400);
    const extra = await owner.post("/api/v1/panel/business", { ...base, slug: SLUG, isSuperAdmin: true });
    expect(extra.status).toBe(400);
    const slugMalo = await owner.post("/api/v1/panel/business", { ...base, slug: "a--b" });
    expect(slugMalo.status).toBe(400);
    expect(slugMalo.json.error.fields.slug).toBeTruthy();
    const reservado = await owner.post("/api/v1/panel/business", { ...base, slug: "Admin" });
    expect(reservado.status).toBe(409);
    expect(reservado.json.error.code).toBe("SLUG_TAKEN");
    const [{ antes }] = await sql<{ antes: number }[]>`select count(*)::int as antes from membership where user_id = ${owner.userId}`;
    expect(antes).toBe(0);

    const ok = await owner.post("/api/v1/panel/business", {
      ...base,
      slug: `  ${SLUG.toUpperCase()}  `,
      description: "Cortes de pelo",
      instagram: "@barberia.qa",
    });
    expect(ok.status, JSON.stringify(ok.json)).toBe(201);
    const dto = ok.json;
    state.businessId = dto.id;
    tracker.businessIds.push(dto.id);
    expect(dto.slug).toBe(SLUG);
    expect(dto.phone).toBe("+5491155550000");
    expect(dto.instagram).toBe("barberia.qa");
    expect(dto.role).toBe("dueno");
    expect(dto.publishedAt).not.toBeNull();
    expect(dto.brand).toMatchObject({ brandColor: "#0a0a0a", brandForeground: "#ffffff", brandStrong: "#0a0a0a" });
    expect(dto.settings).toMatchObject({ slotIntervalMin: 30, bufferMin: 0, minAdvanceMin: 120, maxAdvanceDays: 30, cancelLimitHours: 12, maxFuturePerPhone: 3 });

    const [plan] = await sql<{ trial_days: number }[]>`select trial_days from plan where active limit 1`;
    const dias = (new Date(dto.trialEndsAt).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(dias)).toBe(plan!.trial_days);
    const [sub] = await sql<{ status: string }[]>`select status from subscription where business_id = ${dto.id}`;
    expect(sub!.status).toBe("prueba");

    const dup = await owner.post("/api/v1/panel/business", { ...base, slug: SLUG.toUpperCase() });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("SLUG_TAKEN");
    expect((await owner.get(`/api/v1/panel/business/slug-check?slug=${SLUG}`)).json).toEqual({ slug: SLUG, available: false, reason: "taken" });

    const me = (await owner.get("/api/v1/panel/me")).json;
    expect(me.activeBusinessId).toBe(dto.id);
    expect(me.memberships).toEqual([{ businessId: dto.id, businessName: "Barbería QA", slug: SLUG, role: "dueno", suspended: false }]);
    expect(JSON.stringify(me)).not.toMatch(/subscription|plan|trial|price/i);

    const pros = (await owner.get("/api/v1/panel/professionals")).json;
    expect(pros).toHaveLength(1);
    expect(pros[0]).toMatchObject({ displayName: "Dueña de Prueba", active: true, hasLogin: true });
    state.ownerProfessionalId = pros[0].id;
  });

  test("HU-NEG-03: PATCH de datos y configuracion con rangos; el slug no se cambia; no se borran los dos telefonos", async () => {
    const ok = await owner.patch("/api/v1/panel/business", {
      name: "Barbería Pulgar QA",
      whatsapp: "+54 9 11 5555 0001",
      slotIntervalMin: 15,
      bufferMin: 10,
      address: "Calle Falsa 123",
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ name: "Barbería Pulgar QA", whatsapp: "+5491155550001", address: "Calle Falsa 123", slug: SLUG });
    expect(ok.json.settings).toMatchObject({ slotIntervalMin: 15, bufferMin: 10 });
    for (const [campo, valor] of [["slotIntervalMin", 25], ["bufferMin", 121], ["maxAdvanceDays", 0], ["cancelLimitHours", 73], ["maxFuturePerPhone", 21], ["reminderHoursBefore", 0]] as const) {
      const r = await owner.patch("/api/v1/panel/business", { [campo]: valor });
      expect(r.status, `${campo}=${valor}`).toBe(400);
      expect(r.json.error.fields[campo], campo).toBeTruthy();
    }
    expect((await owner.patch("/api/v1/panel/business", { slug: "otro-slug" })).status).toBe(400);
    expect((await owner.patch("/api/v1/panel/business", { brandColor: "#ff0000" })).status).toBe(400);
    expect((await owner.patch("/api/v1/panel/business", { phone: null })).status).toBe(200);
    const ambos = await owner.patch("/api/v1/panel/business", { whatsapp: null });
    expect(ambos.status).toBe(400);
    expect((await owner.get("/api/v1/panel/business")).json).toMatchObject({ phone: null, whatsapp: "+5491155550001" });
    expect((await owner.patch("/api/v1/panel/business", { phone: "011 15 5555-0000" })).json.phone).toBe("+5491155550000");
    const guion = await owner.patch("/api/v1/panel/business", { name: "<script>alert(1)</script>" });
    expect(guion.status).toBe(200);
    expect(guion.json.name).toBe("<script>alert(1)</script>");
    await owner.patch("/api/v1/panel/business", { name: "Barbería Pulgar QA" });
  });

  const COLORES = [
    { hex: "#e7000b", fg: "#ffffff", ajustado: false },
    { hex: "#f5e642", fg: "#0a0a0a", ajustado: true },
    { hex: "#1d4ed8", fg: "#ffffff", ajustado: false },
    { hex: "#ffffff", fg: "#0a0a0a", ajustado: true },
    { hex: "#000000", fg: "#ffffff", ajustado: false },
    { hex: "#777777", fg: "#000000", ajustado: false },
  ];

  test("HU-COL-01/02 (D-29, D-30): los 5 colores de QA + #777777 se calculan en el servidor y cumplen los umbrales", async () => {
    for (const { hex, fg, ajustado } of COLORES) {
      const preview = await owner.post("/api/v1/panel/business/brand/preview", { brandColor: hex.toUpperCase() });
      expect(preview.status, hex).toBe(200);
      const b = preview.json;
      expect(b.brandColor, hex).toBe(hex);
      expect(b.brandForeground, `fg de ${hex}`).toBe(fg);
      expect(b.adjusted, `adjusted de ${hex}`).toBe(ajustado);
      expect(wcagContrast(b.brandForeground, b.brandColor), `fg/brand ${hex}`).toBeGreaterThanOrEqual(4.5);
      expect(wcagContrast(b.brandStrong, "#ffffff"), `strong/blanco ${hex}`).toBeGreaterThanOrEqual(3);
      expect(wcagContrast(b.brandStrong, "#f5f5f5"), `strong/canvas ${hex}`).toBeGreaterThanOrEqual(3);
      if (!ajustado) expect(b.brandStrong).toBe(hex);
      expect(b.contrast.foregroundOnBrand).toBeCloseTo(wcagContrast(b.brandForeground, b.brandColor), 1);
      expect(b.contrast.brandOnWhite).toBeCloseTo(wcagContrast(hex, "#ffffff"), 1);
      expect(b.contrast.strongOnWhite).toBeCloseTo(wcagContrast(b.brandStrong, "#ffffff"), 1);
      expect(b.contrast.strongOnCanvas).toBeCloseTo(wcagContrast(b.brandStrong, "#f5f5f5"), 1);
    }
    const anterior = (await owner.get("/api/v1/panel/business")).json.brand;
    expect(anterior.brandColor).toBe("#0a0a0a");
  });

  test("HU-COL-02: la vista previa no guarda; PUT guarda los tres colores y el contraste; el cliente no puede mandar los calculados", async () => {
    const pendiente = (await owner.get("/api/v1/panel/business")).json.brand;
    await owner.post("/api/v1/panel/business/brand/preview", { brandColor: "#f5e642" });
    expect((await owner.get("/api/v1/panel/business")).json.brand).toEqual(pendiente);

    const amarillo = await owner.put("/api/v1/panel/business/brand", { brandColor: "#F5E642" });
    expect(amarillo.status).toBe(200);
    const guardado = (await owner.get("/api/v1/panel/business")).json.brand;
    expect(guardado).toMatchObject({ brandColor: "#f5e642", brandForeground: "#0a0a0a", brandStrong: amarillo.json.brandStrong });
    expect(guardado.brandContrast).toBeCloseTo(amarillo.json.contrast.foregroundOnBrand, 1);
    const [row] = await sql<{ brand_color: string; brand_strong: string; brand_contrast: string }[]>`
      select brand_color, brand_strong, brand_contrast from business where id = ${state.businessId}`;
    expect(row!.brand_color).toBe("#f5e642");
    expect(row!.brand_strong).toBe(amarillo.json.brandStrong);

    for (const body of [{ brandColor: "#12345" }, { brandColor: "red" }, { brandColor: "#12345g" }, { brandColor: "1d4ed8" }, {}, { brandColor: 7 }]) {
      const r = await owner.put("/api/v1/panel/business/brand", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    const forzado = await owner.put("/api/v1/panel/business/brand", { brandColor: "#1d4ed8", brandStrong: "#ffffff", brandForeground: "#ffffff" });
    expect(forzado.status).toBe(400);
    expect((await owner.get("/api/v1/panel/business")).json.brand.brandColor).toBe("#f5e642");
    expect((await owner.put("/api/v1/panel/business/brand", { brandColor: "#1d4ed8" })).status).toBe(200);
  });

  test("HU-NEG-04 / RNF-SEG-07: logo y portada reales se reprocesan a WebP sin EXIF; los falsos dan 415; los de mas de 2 MB dan 413", async () => {
    const logo = await owner.api("PUT", "/api/v1/panel/business/images/logo", {
      form: { field: "file", bytes: await realJpeg(1600, 1200), type: "image/jpeg", filename: "logo.jpg" },
    });
    expect(logo.status, JSON.stringify(logo.json)).toBe(200);
    state.logoUrl = logo.json.url;
    expect(state.logoUrl).toMatch(new RegExp(`^(${baseUrl})?/media/${state.businessId}/[0-9a-f-]{36}\\.webp$`));
    const media = await owner.context.request.get(new URL(state.logoUrl, baseUrl).href);
    expect(media.status()).toBe(200);
    expect(media.headers()["content-type"]).toBe("image/webp");
    expect(media.headers()["x-content-type-options"]).toBe("nosniff");
    const dim = await dimensions(await media.body());
    expect(dim.format).toBe("webp");
    expect(Math.max(dim.width, dim.height)).toBeLessThanOrEqual(512);
    expect(dim.exif).toBeUndefined();
    expect((await media.body()).toString("latin1")).not.toContain("QA-EXIF-SECRETO");

    const png = await owner.api("PUT", "/api/v1/panel/business/images/logo", {
      form: { field: "file", bytes: await realPng(), type: "image/png", filename: "logo.png" },
    });
    expect(png.status).toBe(200);
    expect(png.json.url).not.toBe(state.logoUrl);
    expect((await owner.context.request.get(new URL(state.logoUrl, baseUrl).href)).status()).toBe(404);
    expect((await owner.context.request.get(new URL(png.json.url, baseUrl).href)).status()).toBe(200);
    expect((await owner.get("/api/v1/panel/business")).json.logoUrl).toBe(png.json.url);

    const webp = await owner.api("PUT", "/api/v1/panel/business/images/logo", {
      form: { field: "file", bytes: await realWebp(), type: "image/webp" },
    });
    expect(webp.status).toBe(200);
    state.logoUrl = webp.json.url;

    const portada = await owner.api("PUT", "/api/v1/panel/business/images/cover", {
      form: { field: "file", bytes: await realJpeg(3000, 2000), type: "image/jpeg" },
    });
    expect(portada.status).toBe(200);
    const cdim = await dimensions(await (await owner.context.request.get(new URL(portada.json.url, baseUrl).href)).body());
    expect(cdim.width).toBeLessThanOrEqual(1600);
    expect(cdim.height).toBeLessThanOrEqual(900);

    const falsos = [
      { nombre: "texto como jpg", bytes: fakeJpeg(), type: "image/jpeg", filename: "logo.jpg", status: 415 },
      { nombre: "svg", bytes: svgFile(), type: "image/svg+xml", filename: "logo.svg", status: 415 },
      { nombre: "svg disfrazado de png", bytes: svgFile(), type: "image/png", filename: "logo.png", status: 415 },
      { nombre: "jpeg real con extension .exe", bytes: await realJpeg(), type: "application/octet-stream", filename: "logo.exe", status: 200 },
    ];
    for (const f of falsos) {
      const r = await owner.api("PUT", "/api/v1/panel/business/images/logo", { form: { field: "file", bytes: f.bytes, type: f.type, filename: f.filename } });
      expect(r.status, f.nombre).toBe(f.status);
      if (f.status === 415) expect(r.json.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
      if (f.status === 200) state.logoUrl = r.json.url;
    }
    const grande = await owner.api("PUT", "/api/v1/panel/business/images/logo", {
      form: { field: "file", bytes: await noisyPng(), type: "image/png", filename: "grande.png" },
    });
    expect(grande.status).toBe(413);
    expect(grande.json.error.code).toBe("FILE_TOO_LARGE");
    const grandeFalso = await owner.api("PUT", "/api/v1/panel/business/images/cover", {
      form: { field: "file", bytes: jpegMagicOversized(), type: "image/jpeg" },
    });
    expect(grandeFalso.status).toBe(413);
    const corrupta = await owner.api("PUT", "/api/v1/panel/business/images/logo", {
      form: { field: "file", bytes: jpegMagicThenGarbage(), type: "image/jpeg" },
    });
    test.info().annotations.push({ type: "observacion", description: `JPEG con firma valida y cuerpo corrupto -> ${corrupta.status}` });
    expect(corrupta.status).toBeGreaterThanOrEqual(400);
    expect(corrupta.status).toBeLessThan(500);
    const sinCampo = await owner.api("PUT", "/api/v1/panel/business/images/logo", { form: { field: "otro", bytes: await realPng(), type: "image/png" } });
    expect(sinCampo.status).toBe(400);
    expect((await owner.api("PUT", "/api/v1/panel/business/images/logo", { body: { file: "x" } })).status).toBeGreaterThanOrEqual(400);
    expect((await owner.api("PUT", "/api/v1/panel/business/images/banner", { form: { field: "file", bytes: await realPng(), type: "image/png" } })).status).toBe(404);
    expect((await owner.get("/api/v1/panel/business")).json.logoUrl).toBe(state.logoUrl);

    expect((await owner.del("/api/v1/panel/business/images/logo")).status).toBe(204);
    expect((await owner.get("/api/v1/panel/business")).json.logoUrl).toBeNull();
    expect((await owner.context.request.get(new URL(state.logoUrl, baseUrl).href)).status()).toBe(404);
  });

  test("RNF-SEG-07: /media solo sirve .webp propios y rechaza recorridos de directorio", async () => {
    for (const ruta of [
      "/media/..%2f..%2fpackage.json",
      "/media/%2e%2e/%2e%2e/package.json",
      `/media/${state.businessId}/..%2f..%2f..%2fpackage.json`,
      `/media/${state.businessId}/inexistente.webp`,
      `/media/${state.businessId}/x.png`,
      "/media/",
    ]) {
      const r = await owner.context.request.get(`${baseUrl}${ruta}`);
      expect(r.status(), ruta).toBe(404);
      expect(await r.text(), ruta).not.toContain('"name": "beni"');
    }
  });

  test("HU-PRO-01: alta de profesional, validaciones, orden, inactivo y foto", async () => {
    expect((await owner.post("/api/v1/panel/professionals", { displayName: "" })).status).toBe(400);
    expect((await owner.post("/api/v1/panel/professionals", { displayName: "x".repeat(61) })).status).toBe(400);
    expect((await owner.post("/api/v1/panel/professionals", { displayName: "Ok", businessId: randomUUID() })).status).toBe(400);
    const nuevo = await owner.post("/api/v1/panel/professionals", { displayName: "Marcos Barbero", sortOrder: 5 });
    expect(nuevo.status).toBe(201);
    expect(nuevo.json).toMatchObject({ displayName: "Marcos Barbero", active: true, sortOrder: 5, serviceIds: [], hasLogin: false, photoUrl: null });
    state.professionalId = nuevo.json.id;
    const foto = await owner.api("PUT", `/api/v1/panel/professionals/${state.professionalId}/photo`, {
      form: { field: "file", bytes: await realJpeg(1200, 1200), type: "image/jpeg" },
    });
    expect(foto.status).toBe(200);
    const fdim = await dimensions(await (await owner.context.request.get(new URL(foto.json.url, baseUrl).href)).body());
    expect(Math.max(fdim.width, fdim.height)).toBeLessThanOrEqual(512);
    expect((await owner.api("PUT", `/api/v1/panel/professionals/${state.professionalId}/photo`, { form: { field: "file", bytes: fakeJpeg(), type: "image/jpeg" } })).status).toBe(415);
    const patch = await owner.patch(`/api/v1/panel/professionals/${state.professionalId}`, { displayName: "Marcos B.", active: false });
    expect(patch.json).toMatchObject({ displayName: "Marcos B.", active: false, photoUrl: foto.json.url });
    expect((await owner.patch(`/api/v1/panel/professionals/${state.professionalId}`, { active: true })).json.active).toBe(true);
    expect((await owner.del(`/api/v1/panel/professionals/${state.professionalId}/photo`)).status).toBe(204);
    expect((await owner.get("/api/v1/panel/professionals")).json.map((p: { id: string }) => p.id)).toContain(state.professionalId);
  });

  test("HU-SRV-01/02/03: servicios (validaciones, precio 0, profesionales, orden, desactivar y borrar con historial)", async () => {
    const valido = { name: "Corte clásico", durationMin: 30, priceCents: 1_250_000 };
    const malos: [string, Record<string, unknown>, string][] = [
      ["nombre de 1 caracter", { ...valido, name: "A" }, "name"],
      ["duracion 4", { ...valido, durationMin: 4 }, "durationMin"],
      ["duracion 7 (no multiplo de 5)", { ...valido, durationMin: 7 }, "durationMin"],
      ["duracion 485", { ...valido, durationMin: 485 }, "durationMin"],
      ["duracion decimal", { ...valido, durationMin: 30.5 }, "durationMin"],
      ["precio negativo", { ...valido, priceCents: -1 }, "priceCents"],
      ["precio decimal", { ...valido, priceCents: 10.5 }, "priceCents"],
      ["descripcion de 301", { ...valido, description: "x".repeat(301) }, "description"],
      ["sin duracion", { name: "Sin duración", priceCents: 100 }, "durationMin"],
    ];
    for (const [nombre, body, campo] of malos) {
      const r = await owner.post("/api/v1/panel/services", body);
      expect(r.status, nombre).toBe(400);
      expect(r.json.error.fields[campo], nombre).toBeTruthy();
    }
    const a = await owner.post("/api/v1/panel/services", { ...valido, professionalIds: [state.ownerProfessionalId, state.professionalId], sortOrder: 2 });
    expect(a.status, JSON.stringify(a.json)).toBe(201);
    state.serviceId = a.json.id;
    expect(a.json).toMatchObject({ name: "Corte clásico", durationMin: 30, priceCents: 1_250_000, active: true });
    expect([...a.json.professionalIds].sort()).toEqual([state.ownerProfessionalId, state.professionalId].sort());
    const b = await owner.post("/api/v1/panel/services", { name: "Consulta", durationMin: 5, priceCents: 0, sortOrder: 1 });
    expect(b.status).toBe(201);
    state.secondServiceId = b.json.id;
    expect(b.json.priceCents).toBe(0);
    expect(b.json.professionalIds).toEqual([]);
    const lim = await owner.post("/api/v1/panel/services", { name: "Largo", durationMin: 480, priceCents: 2_147_483_647 });
    expect(lim.status).toBe(201);
    expect((await owner.del(`/api/v1/panel/services/${lim.json.id}`)).status).toBe(204);

    const lista = (await owner.get("/api/v1/panel/services")).json;
    expect(lista.map((s: { name: string }) => s.name)).toEqual(["Consulta", "Corte clásico"]);
    expect((await owner.patch(`/api/v1/panel/services/${state.serviceId}`, { priceCents: 1_500_000, durationMin: 45, name: "Corte y perfilado" })).json)
      .toMatchObject({ priceCents: 1_500_000, durationMin: 45, name: "Corte y perfilado" });
    expect((await owner.patch(`/api/v1/panel/services/${state.serviceId}`, { durationMin: 12 })).status).toBe(400);
    expect((await owner.patch(`/api/v1/panel/services/${state.serviceId}`, { businessId: randomUUID() })).status).toBe(400);

    const asignar = await owner.put(`/api/v1/panel/services/${state.secondServiceId}/professionals`, { professionalIds: [state.professionalId, state.professionalId] });
    expect(asignar.status).toBe(200);
    expect(asignar.json.professionalIds).toEqual([state.professionalId]);
    const prof = await owner.put(`/api/v1/panel/professionals/${state.professionalId}/services`, { serviceIds: [state.serviceId] });
    expect(prof.status).toBe(200);
    expect(prof.json.serviceIds).toEqual([state.serviceId]);
    expect((await owner.get("/api/v1/panel/services")).json.find((s: { id: string }) => s.id === state.secondServiceId).professionalIds).toEqual([]);

    expect((await owner.patch(`/api/v1/panel/services/${state.secondServiceId}`, { active: false })).json.active).toBe(false);
    expect((await owner.get("/api/v1/panel/services")).json.some((s: { id: string }) => s.id === state.secondServiceId)).toBe(true);

    const [cliente] = await sql<{ id: string }[]>`
      insert into client (business_id, name, phone_e164) values (${state.businessId}, 'Cliente QA', '+5491100000001') returning id`;
    await sql`
      insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, source)
      values (${state.businessId}, ${cliente!.id}, 'Cliente QA', ${state.professionalId}, ${state.serviceId}, '2030-01-07T13:00:00Z', '2030-01-07T13:45:00Z', '2030-01-07T13:45:00Z', 45, 1500000, 'manual')`;
    const conHistorial = await owner.del(`/api/v1/panel/services/${state.serviceId}`);
    expect(conHistorial.status).toBe(200);
    expect(conHistorial.json).toEqual({ deactivated: true });
    expect((await owner.get("/api/v1/panel/services")).json.find((s: { id: string }) => s.id === state.serviceId)).toMatchObject({ active: false, priceCents: 1_500_000 });
    const [turno] = await sql<{ price_cents: number; duration_min: number }[]>`select price_cents, duration_min from appointment where service_id = ${state.serviceId}`;
    expect(turno).toEqual({ price_cents: 1_500_000, duration_min: 45 });
    await owner.patch(`/api/v1/panel/services/${state.serviceId}`, { priceCents: 999 });
    const [turno2] = await sql<{ price_cents: number }[]>`select price_cents from appointment where service_id = ${state.serviceId}`;
    expect(turno2!.price_cents).toBe(1_500_000);
    await owner.patch(`/api/v1/panel/services/${state.serviceId}`, { active: true, priceCents: 1_500_000 });
    expect((await owner.del(`/api/v1/panel/services/${state.secondServiceId}`)).status).toBe(204);
    expect((await owner.del(`/api/v1/panel/services/${state.secondServiceId}`)).status).toBe(404);
  });

  test("HU-PRO-02: horario semanal con varios tramos, rechazos y reemplazo atomico", async () => {
    const url = `/api/v1/panel/professionals/${state.professionalId}/schedule`;
    expect((await owner.get(url)).json).toEqual({ weekly: [] });
    const dosTramos = { weekly: [{ weekday: 1, start: "09:00", end: "13:00" }, { weekday: 1, start: "15:00", end: "20:00" }, { weekday: 3, start: "10:00", end: "18:00" }] };
    const ok = await owner.put(url, dosTramos);
    expect(ok.status).toBe(200);
    expect((await owner.get(url)).json.weekly).toEqual(dosTramos.weekly);
    const solapados = await owner.put(url, { weekly: [{ weekday: 2, start: "09:00", end: "13:00" }, { weekday: 2, start: "12:00", end: "16:00" }] });
    expect(solapados.status).toBe(400);
    expect(Object.keys(solapados.json.error.fields).some((k) => k.startsWith("weekly."))).toBe(true);
    const casos: [string, unknown][] = [
      ["fin igual al inicio", [{ weekday: 1, start: "10:00", end: "10:00" }]],
      ["fin menor al inicio", [{ weekday: 1, start: "12:00", end: "10:00" }]],
      ["cruza medianoche", [{ weekday: 5, start: "22:00", end: "02:00" }]],
      ["24:00", [{ weekday: 1, start: "09:00", end: "24:00" }]],
      ["dia 7", [{ weekday: 7, start: "09:00", end: "10:00" }]],
      ["dia -1", [{ weekday: -1, start: "09:00", end: "10:00" }]],
      ["hora mal formada", [{ weekday: 1, start: "9", end: "10:00" }]],
      ["minutos 60", [{ weekday: 1, start: "09:60", end: "10:00" }]],
    ];
    for (const [nombre, weekly] of casos) expect((await owner.put(url, { weekly })).status, nombre).toBe(400);
    expect((await owner.get(url)).json.weekly, "un PUT fallido no toca lo anterior").toEqual(dosTramos.weekly);
    const contiguos = { weekly: [{ weekday: 4, start: "09:00", end: "13:00" }, { weekday: 4, start: "13:00", end: "18:00" }, { weekday: 4, start: "18:00", end: "23:59" }] };
    expect((await owner.put(url, contiguos)).status).toBe(200);
    expect((await owner.get(url)).json.weekly).toEqual(contiguos.weekly);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from weekly_schedule where professional_id = ${state.professionalId}`;
    expect(n).toBe(3);
    expect((await owner.put(url, { weekly: [] })).status).toBe(200);
    expect((await owner.get(url)).json).toEqual({ weekly: [] });
    expect((await owner.put(url, dosTramos)).status).toBe(200);
  });

  test("HU-PRO-03/04/05: bloqueos (dia completo en zona argentina, rango, vacaciones, feriado) y baja", async () => {
    const dia = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, allDay: true, date: "2027-01-04", kind: "bloqueo", reason: "Trámite" });
    expect(dia.status, JSON.stringify(dia.json)).toBe(201);
    expect(new Date(dia.json.startsAt).getTime()).toBe(Date.parse(`2027-01-04T00:00:00${ARG}`));
    expect(new Date(dia.json.endsAt).getTime()).toBe(Date.parse(`2027-01-05T00:00:00${ARG}`));
    expect(dia.json).toMatchObject({ professionalId: state.professionalId, kind: "bloqueo", reason: "Trámite" });
    state.timeOffId = dia.json.id;

    const rango = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, startsAt: `2027-01-06T10:00:00${ARG}`, endsAt: `2027-01-06T12:30:00${ARG}`, kind: "bloqueo" });
    expect(rango.status).toBe(201);
    const vacas = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, startsAt: `2027-02-01T00:00:00${ARG}`, endsAt: `2027-02-15T00:00:00${ARG}`, kind: "vacaciones" });
    expect(vacas.status).toBe(201);
    const feriado = await owner.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-05-25", kind: "feriado", reason: "Día de la Patria" });
    expect(feriado.status).toBe(201);
    expect(feriado.json.professionalId).toBeNull();
    const feriadoDeUno = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, allDay: true, date: "2027-05-26", kind: "feriado" });
    expect(feriadoDeUno.status).toBe(400);
    const invertido = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, startsAt: `2027-01-06T12:00:00${ARG}`, endsAt: `2027-01-06T10:00:00${ARG}`, kind: "bloqueo" });
    expect(invertido.status).toBe(400);
    const malos: [string, unknown][] = [
      ["fecha imposible", { professionalId: null, allDay: true, date: "2027-02-30", kind: "bloqueo" }],
      ["sin offset", { professionalId: null, startsAt: "2027-01-06T10:00:00", endsAt: "2027-01-06T11:00:00", kind: "bloqueo" }],
      ["tipo invalido", { professionalId: null, allDay: true, date: "2027-01-06", kind: "otro" }],
      ["motivo de 121", { professionalId: null, allDay: true, date: "2027-01-06", kind: "bloqueo", reason: "x".repeat(121) }],
      ["campo extra", { professionalId: null, allDay: true, date: "2027-01-06", kind: "bloqueo", businessId: randomUUID() }],
    ];
    for (const [nombre, body] of malos) expect((await owner.post("/api/v1/panel/time-off", body)).status, nombre).toBe(400);

    const lista = await owner.get("/api/v1/panel/time-off?from=2027-01-01&to=2027-01-31");
    expect(lista.status).toBe(200);
    const ids = lista.json.map((t: { id: string }) => t.id);
    expect(ids).toContain(state.timeOffId);
    expect(ids).toContain(rango.json.id);
    expect(ids).not.toContain(vacas.json.id);
    expect((await owner.get("/api/v1/panel/time-off?from=2027-01-31&to=2027-01-01")).status).toBe(400);
    expect((await owner.get("/api/v1/panel/time-off?from=2027-01-01&to=2028-01-02")).status).toBe(400);
    expect((await owner.get("/api/v1/panel/time-off?from=2027-01-01&to=2028-01-01")).status).toBe(200);
    expect((await owner.get("/api/v1/panel/time-off")).status).toBe(400);

    expect((await owner.del(`/api/v1/panel/time-off/${state.timeOffId}`)).status).toBe(204);
    expect((await owner.get("/api/v1/panel/time-off?from=2027-01-01&to=2027-01-31")).json.map((t: { id: string }) => t.id)).not.toContain(state.timeOffId);
    expect((await owner.del(`/api/v1/panel/time-off/${state.timeOffId}`)).status).toBe(404);
    expect((await owner.del(`/api/v1/panel/time-off/no-es-uuid`)).status).toBe(404);
    const dia2 = await owner.post("/api/v1/panel/time-off", { professionalId: state.professionalId, allDay: true, date: "2027-01-04", kind: "bloqueo" });
    state.timeOffId = dia2.json.id;
  });

  test("HU-PRO-03 / matriz 2.1: invitacion por email, aceptacion por otro usuario y reglas de la invitacion", async () => {
    const url = `/api/v1/panel/professionals/${state.professionalId}/invite`;
    expect((await owner.post(url, { email: "no-es-email" })).status).toBe(400);
    expect((await owner.post(`/api/v1/panel/professionals/${randomUUID()}/invite`, { email: invitee.email })).status).toBe(404);
    const inv = await owner.post(url, { email: invitee.email.toUpperCase() });
    expect(inv.status, JSON.stringify(inv.json)).toBe(201);
    expect(inv.json.email).toBe(invitee.email);
    const dias = (new Date(inv.json.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(dias)).toBe(7);
    const mail = await waitForMessage(invitee.email, "Te invitaron");
    tracker.files.push(mail.file);
    expect(mail.text).toContain("vence en 7 días");
    expect(mail.subject).toContain("Barbería Pulgar QA");
    const link = linkIn(mail);
    expect(link).toMatch(new RegExp(`^${baseUrl}/invitacion/[A-Za-z0-9_-]{20,}$`));
    state.invitationToken = link.split("/").at(-1)!;
    const [{ guardado }] = await sql<{ guardado: string }[]>`select token_hash::text as guardado from invitation where business_id = ${state.businessId} and email = ${invitee.email}`;
    expect(guardado).not.toBe(state.invitationToken);
    expect(guardado).not.toContain(state.invitationToken);
    expect(guardado.length).toBeGreaterThanOrEqual(43);

    await signUpInvited(invitee, tracker, state.invitationToken, "Marcos Invitado");
    const accept = `/api/v1/invitations/${state.invitationToken}/accept`;
    expect((await owner.post(accept)).status, "otro email").toBe(403);
    expect((await invitee.post(`/api/v1/invitations/${state.invitationToken.slice(0, -3)}abc/accept`)).status).toBe(404);
    expect((await invitee.post("/api/v1/invitations/basura/accept")).status).toBe(404);
    const noSesion = await owner.context.request.post(`${baseUrl}${accept}`, { headers: { origin: baseUrl, cookie: "" } });
    expect([401, 403]).toContain(noSesion.status());

    const ok = await invitee.post(accept);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect(ok.json).toEqual({ businessId: state.businessId, role: "profesional", professionalId: state.professionalId });
    expect((await invitee.post(accept)).status, "un solo uso").toBeGreaterThanOrEqual(400);
    const me = (await invitee.get("/api/v1/panel/me")).json;
    expect(me.memberships).toEqual([{ businessId: state.businessId, businessName: "Barbería Pulgar QA", slug: SLUG, role: "profesional", suspended: false }]);
    test.info().annotations.push({ type: "observacion", description: `activeBusinessId del invitado tras aceptar: ${me.activeBusinessId}` });
    expect((await invitee.put("/api/v1/panel/active-business", { businessId: state.businessId })).status).toBe(200);
    expect((await owner.get("/api/v1/panel/professionals")).json.find((p: { id: string }) => p.id === state.professionalId).hasLogin).toBe(true);
    expect((await owner.post(url, { email: `otro-${randomUUID().slice(0, 6)}@example.com` })).status, "el profesional ya tiene login").toBe(400);
  });

  test("invitaciones: una invitacion vencida da 410 TOKEN_EXPIRED y no crea la membresia", async ({ browser, baseURL }) => {
    const otro = await owner.post("/api/v1/panel/professionals", { displayName: "Lucía Estilista" });
    expect(otro.status).toBe(201);
    const venc = await newActor(browser, "vencida", baseURL!);
    try {
      expect((await owner.post(`/api/v1/panel/professionals/${otro.json.id}/invite`, { email: venc.email })).status).toBe(201);
      const mail = await waitForMessage(venc.email, "Te invitaron");
      tracker.files.push(mail.file);
      const token = linkIn(mail).split("/").at(-1)!;
      await signUpInvited(venc, tracker, token, "Persona Tardía");
      await sql`update invitation set expires_at = now() - interval '1 minute' where business_id = ${state.businessId} and email = ${venc.email}`;
      const vencida = await venc.post(`/api/v1/invitations/${token}/accept`);
      expect(vencida.status).toBe(410);
      expect(vencida.json.error.code).toBe("TOKEN_EXPIRED");
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from membership where user_id = ${venc.userId}`;
      expect(n).toBe(0);
    } finally {
      await venc.context.close();
    }
  });

  test("HU-PRF-02 / HU-PRO-03: el profesional invitado solo ve y bloquea lo propio y no entra a rutas de duenio", async () => {
    const tiene = (j: { id: string }[], id: string) => j.map((x) => x.id).includes(id);
    expect((await invitee.get("/api/v1/panel/business")).status).toBe(403);
    expect((await invitee.patch("/api/v1/panel/business", { name: "Hackeado" })).status).toBe(403);
    expect((await invitee.put("/api/v1/panel/business/brand", { brandColor: "#ff0000" })).status).toBe(403);
    expect((await invitee.post("/api/v1/panel/business/brand/preview", { brandColor: "#ff0000" })).status).toBe(403);
    expect((await invitee.api("PUT", "/api/v1/panel/business/images/logo", { form: { field: "file", bytes: await realPng(), type: "image/png" } })).status).toBe(403);
    expect((await invitee.del("/api/v1/panel/business/images/logo")).status).toBe(403);
    expect((await invitee.post("/api/v1/panel/services", { name: "Servicio colado", durationMin: 30, priceCents: 1 })).status).toBe(403);
    expect((await invitee.patch(`/api/v1/panel/services/${state.serviceId}`, { priceCents: 1 })).status).toBe(403);
    expect((await invitee.del(`/api/v1/panel/services/${state.serviceId}`)).status).toBe(403);
    expect((await invitee.put(`/api/v1/panel/services/${state.serviceId}/professionals`, { professionalIds: [] })).status).toBe(403);
    expect((await invitee.post("/api/v1/panel/professionals", { displayName: "Colado" })).status).toBe(403);
    expect((await invitee.patch(`/api/v1/panel/professionals/${state.professionalId}`, { displayName: "Otro" })).status).toBe(403);
    expect((await invitee.put(`/api/v1/panel/professionals/${state.professionalId}/services`, { serviceIds: [] })).status).toBe(403);
    // D-41: edita SU horario (y se restaura); el de otro profesional sigue dando 403 y no cambia.
    const mio = `/api/v1/panel/professionals/${state.professionalId}/schedule`;
    const ajeno = `/api/v1/panel/professionals/${state.ownerProfessionalId}/schedule`;
    const original = (await owner.get(mio)).json.weekly;
    const nuevo = [{ weekday: 6, start: "10:00", end: "12:00" }];
    const editado = await invitee.put(mio, { weekly: nuevo });
    expect(editado.status, JSON.stringify(editado.json)).toBe(200);
    expect((await owner.get(mio)).json.weekly).toEqual(nuevo);
    expect((await invitee.put(mio, { weekly: original })).status).toBe(200);
    const antes = (await owner.get(ajeno)).json.weekly;
    expect((await invitee.put(ajeno, { weekly: nuevo })).status).toBe(403);
    expect((await owner.get(ajeno)).json.weekly).toEqual(antes);
    expect((await invitee.post(`/api/v1/panel/professionals/${state.professionalId}/invite`, { email: "x@example.com" })).status).toBe(403);
    expect((await owner.get("/api/v1/panel/business")).json.name).toBe("Barbería Pulgar QA");

    const servicios = await invitee.get("/api/v1/panel/services");
    expect(servicios.status).toBe(200);
    expect(servicios.json.every((s: { active: boolean }) => s.active)).toBe(true);
    const profs = await invitee.get("/api/v1/panel/professionals");
    expect(profs.json.map((p: { id: string }) => p.id)).toEqual([state.professionalId]);
    expect((await invitee.get(`/api/v1/panel/professionals/${state.professionalId}/schedule`)).json.weekly).toHaveLength(3);
    expect((await invitee.get(`/api/v1/panel/professionals/${state.ownerProfessionalId}/schedule`)).status).toBe(403);

    const propio = await invitee.post("/api/v1/panel/time-off", { professionalId: state.professionalId, allDay: true, date: "2027-03-01", kind: "bloqueo", reason: "Médico" });
    expect(propio.status, JSON.stringify(propio.json)).toBe(201);
    expect((await invitee.post("/api/v1/panel/time-off", { professionalId: state.ownerProfessionalId, allDay: true, date: "2027-03-01", kind: "bloqueo" })).status).toBe(403);
    expect((await invitee.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-03-02", kind: "bloqueo" })).status).toBe(403);
    expect((await invitee.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-03-02", kind: "feriado" })).status).toBe(403);
    const otroDelDueno = await owner.post("/api/v1/panel/time-off", { professionalId: state.ownerProfessionalId, allDay: true, date: "2027-03-03", kind: "bloqueo" });
    const delNegocio = await owner.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-03-04", kind: "feriado" });
    const lista = (await invitee.get("/api/v1/panel/time-off?from=2027-03-01&to=2027-03-31")).json;
    expect(tiene(lista, propio.json.id)).toBe(true);
    expect(tiene(lista, delNegocio.json.id)).toBe(true);
    expect(tiene(lista, otroDelDueno.json.id)).toBe(false);
    expect((await invitee.del(`/api/v1/panel/time-off/${delNegocio.json.id}`)).status).toBe(403);
    expect((await invitee.del(`/api/v1/panel/time-off/${otroDelDueno.json.id}`)).status).toBe(403);
    expect((await invitee.del(`/api/v1/panel/time-off/${propio.json.id}`)).status).toBe(204);
    expect(tiene((await owner.get("/api/v1/panel/time-off?from=2027-03-01&to=2027-03-31")).json, otroDelDueno.json.id)).toBe(true);
  });
});
