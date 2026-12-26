import { rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as business from "@/app/api/v1/panel/business/route";
import * as brand from "@/app/api/v1/panel/business/brand/route";
import * as preview from "@/app/api/v1/panel/business/brand/preview/route";
import * as images from "@/app/api/v1/panel/business/images/[kind]/route";
import * as slugCheck from "@/app/api/v1/panel/business/slug-check/route";
import * as me from "@/app/api/v1/panel/me/route";
import { GET as media } from "@/app/media/[...key]/route";
import { openSql, type Sql } from "../db/helpers";
import { createOwner, newSlug } from "./fixtures";
import { call, createSessionUser, ensurePlan, resetLimits } from "./helpers";

let sql: Sql;
let owner: Awaited<ReturnType<typeof createOwner>>;
const createdBusinesses: string[] = [];

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  owner = await createOwner(sql, "Dueña Principal");
  createdBusinesses.push(owner.businessId);
});
afterAll(async () => {
  for (const id of createdBusinesses) {
    await rm(path.join(process.cwd(), ".data", "uploads", id), { recursive: true, force: true });
  }
  await sql.end();
});
beforeEach(() => resetLimits(sql));

const create = (cookie: string, body: Record<string, unknown>) =>
  call(business.POST, { method: "POST", cookie, body: { category: "unas", phone: "11 5555-0000", ...body } });
const patch = (body: unknown) => call(business.PATCH, { method: "PATCH", cookie: owner.cookie, body });

describe("alta del negocio", () => {
  it("crea negocio, membresía, profesional, prueba y negocio activo", async () => {
    const { json } = await call(business.GET, { cookie: owner.cookie });
    expect(json).toMatchObject({
      id: owner.businessId,
      slug: owner.slug,
      phone: "+5491155550000",
      brand: { brandColor: "#0a0a0a", brandForeground: "#ffffff", brandStrong: "#0a0a0a", brandContrast: 19.8 },
      settings: { slotIntervalMin: 30, bufferMin: 0, showPrices: true, onlineBookingEnabled: true },
      role: "dueno",
    });
    expect(json.trialEndsAt).toMatch(/-03:00$/);
    // D-33: se publica en el alta.
    expect(json.publishedAt).toMatch(/-03:00$/);
    expect(Math.abs(Date.now() - Date.parse(json.publishedAt))).toBeLessThan(60_000);
    const [row] = await sql<{ dias: number; status: string; display_name: string; role: string }[]>`
      select round(extract(epoch from (s.trial_ends_at - now())) / 86400)::int as dias, s.status, p.display_name, m.role
      from subscription s
      join membership m on m.business_id = s.business_id
      join professional p on p.id = m.professional_id
      where s.business_id = ${owner.businessId}`;
    expect(row).toEqual({ dias: 30, status: "prueba", display_name: "Dueña Principal", role: "dueno" });
    const mine = (await call(me.GET, { cookie: owner.cookie })).json;
    expect(mine.activeBusinessId).toBe(owner.businessId);
    expect(mine.memberships).toHaveLength(1);
    expect(mine.user).toEqual({ isSuperAdmin: false, twoFactorEnabled: false, id: owner.id, name: "Dueña Principal", email: owner.email, emailVerified: true });
  });

  it("slug tomado o reservado da 409; con formato inválido 400", async () => {
    const user = await createSessionUser(sql);
    for (const slug of [owner.slug.toUpperCase(), "admin", "media", "invitacion"]) {
      const response = await create(user.cookie, { name: "Otro", slug });
      expect([response.status, response.json.error.code], slug).toEqual([409, "SLUG_TAKEN"]);
    }
    const bad = await create(user.cookie, { name: "Otro", slug: "a--b" });
    expect([bad.status, Object.keys(bad.json.error.fields)]).toEqual([400, ["slug"]]);
    expect(await sql`select 1 from membership where user_id = ${user.id}`).toHaveLength(0);
  });

  it("dos altas simultáneas con el mismo slug: una sola gana", async () => {
    const [one, two] = [await createSessionUser(sql), await createSessionUser(sql)];
    const slug = newSlug();
    const results = await Promise.all([one, two].map((u) => create(u.cookie, { name: "Carrera", slug })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    createdBusinesses.push(results.find((r) => r.status === 201)!.json.id);
  });

  it("limita a 3 altas por usuario cada 24 h, sin contar las fallidas (D-35)", async () => {
    const user = await createSessionUser(sql);
    const attempt = async (slug = newSlug()) => {
      const response = await create(user.cookie, { name: "Cupo", slug });
      if (response.status === 201) createdBusinesses.push(response.json.id);
      return response;
    };
    expect((await attempt(owner.slug)).status).toBe(409);
    for (let i = 0; i < 3; i += 1) expect((await attempt()).status).toBe(201);
    const fourth = await attempt();
    expect([fourth.status, fourth.json.error.code]).toEqual([429, "RATE_LIMITED"]);
    const retryAfter = Number(fourth.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(23 * 3600);
    expect(retryAfter).toBeLessThanOrEqual(24 * 3600);
    expect(await sql`select 1 from membership where user_id = ${user.id}`).toHaveLength(3);

    await sql`update membership set created_at = created_at - interval '25 hours' where user_id = ${user.id}`;
    expect((await attempt()).status).toBe(201);
  });

  it("altas en paralelo no superan el límite", async () => {
    const user = await createSessionUser(sql);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => create(user.cookie, { name: "Paralelo", slug: newSlug() })),
    );
    for (const r of results) if (r.status === 201) createdBusinesses.push(r.json.id);
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 429, 429, 429]);
  });

  it("valida teléfono, obligatorios, campos extra y JSON roto", async () => {
    const user = await createSessionUser(sql);
    const phone = await create(user.cookie, { name: "Ok", slug: newSlug(), phone: "1234" });
    expect(phone.json.error.fields.phone).toContain("código de área");
    const none = await create(user.cookie, { name: "Ok", slug: newSlug(), phone: null });
    expect(Object.keys(none.json.error.fields)).toEqual(["phone"]);
    const extra = await create(user.cookie, { name: "Ok", slug: newSlug(), businessId: owner.businessId });
    expect(extra.json.error.fields).toEqual({ businessId: "Campo no permitido" });
    const broken = await call(business.POST, { method: "POST", cookie: user.cookie, body: "{no" });
    expect([broken.status, broken.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
  });

  it("un usuario sin negocio recibe NO_ACTIVE_BUSINESS y uno sin verificar no puede crear", async () => {
    const user = await createSessionUser(sql);
    const panel = await call(business.GET, { cookie: user.cookie });
    expect([panel.status, panel.json.error.code]).toEqual([409, "NO_ACTIVE_BUSINESS"]);
    await sql`update "user" set email_verified = false where id = ${user.id}`;
    expect((await create(user.cookie, { name: "Ok", slug: newSlug() })).status).toBe(403);
  });
});

describe("PATCH del negocio", () => {
  it("actualiza datos y parámetros, normalizando", async () => {
    const response = await patch({
      name: "  Nombre Nuevo ",
      instagram: "@beni.demo",
      whatsapp: "011 15 4444-3333",
      address: "",
      slotIntervalMin: 15,
      maxFuturePerPhone: 5,
      showPrices: false,
    });
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    expect(response.json).toMatchObject({
      name: "Nombre Nuevo",
      instagram: "beni.demo",
      whatsapp: "+5491144443333",
      address: null,
      settings: { slotIntervalMin: 15, maxFuturePerPhone: 5, showPrices: false },
    });
  });

  it.each([
    { slug: "otro-slug" },
    { slotIntervalMin: 25 },
    { bufferMin: 121 },
    { minAdvanceMin: -1 },
    { maxAdvanceDays: 0 },
    { cancelLimitHours: 73 },
    { reminderHoursBefore: 0 },
    { maxFuturePerPhone: 21 },
    { name: "a" },
    { brandColor: "#000000" },
    { publishedAt: "2027-01-01T00:00:00Z" },
    { phone: null, whatsapp: null },
  ])("rechaza %j", async (body) => {
    const response = await patch(body);
    expect([response.status, response.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
  });
});

describe("slug-check", () => {
  const check = (slug: string) =>
    call(slugCheck.GET, { cookie: owner.cookie, path: `/api/v1/panel/business/slug-check?slug=${slug}` });

  it("informa libre, tomado, reservado e inválido", async () => {
    const free = newSlug();
    expect((await check(free)).json).toEqual({ slug: free, available: true, reason: null });
    expect((await check(owner.slug)).json.reason).toBe("taken");
    expect((await check("panel")).json.reason).toBe("reserved");
    expect((await check("ab")).json.reason).toBe("invalid");
  });

  it("limita a 30 por minuto por usuario", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) statuses.push((await check("libre-x")).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("color de marca", () => {
  it("la vista previa no guarda y el PUT guarda lo calculado por el servidor", async () => {
    const shown = await call(preview.POST, { method: "POST", cookie: owner.cookie, body: { brandColor: "#F5E642" } });
    expect(shown.json).toMatchObject({ brandColor: "#f5e642", brandForeground: "#0a0a0a", adjusted: true });
    expect(shown.json.contrast.strongOnCanvas).toBeGreaterThanOrEqual(3);
    const untouched = await call(business.GET, { cookie: owner.cookie });
    expect(untouched.json.brand.brandColor).toBe("#0a0a0a");

    const forged = await call(brand.PUT, {
      method: "PUT",
      cookie: owner.cookie,
      body: { brandColor: "#f5e642", brandForeground: "#ffffff" },
    });
    expect(forged.status).toBe(400);

    const saved = await call(brand.PUT, { method: "PUT", cookie: owner.cookie, body: { brandColor: "#F5E642" } });
    expect(saved.json).toEqual(shown.json);
    const after = (await call(business.GET, { cookie: owner.cookie })).json.brand;
    expect(after).toEqual({
      brandColor: "#f5e642",
      brandForeground: "#0a0a0a",
      brandStrong: saved.json.brandStrong,
      brandContrast: saved.json.contrast.foregroundOnBrand,
    });
  });
});

describe("imágenes", () => {
  const form = (bytes: Uint8Array, name = "foto.jpg", type = "image/jpeg") => {
    const data = new FormData();
    data.set("file", new Blob([new Uint8Array(bytes)], { type }), name);
    return data;
  };
  const upload = (kind: string, data: FormData) =>
    call(images.PUT, { method: "PUT", cookie: owner.cookie, params: { kind }, form: data });
  const fetchMedia = (url: string) =>
    call(media, { path: url, params: { key: url.replace("/media/", "").split("/") } });
  const picture = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "#1d4ed8" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "dato privado" } })
      .toBuffer();

  it("reprocesa a WebP sin EXIF, limita el tamaño, sirve y borra la anterior", async () => {
    const original = await picture(2400, 1200);
    expect((await sharp(original).metadata()).exif).toBeDefined();

    const first = await upload("logo", form(original));
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json.url).toMatch(new RegExp(`^/media/${owner.businessId}/[0-9a-f-]{36}\\.webp$`));
    const served = await fetchMedia(first.json.url);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    const meta = await sharp(Buffer.from(await served.response.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["webp", 512, 256, undefined]);

    const second = await upload("logo", form(await picture(100, 100)));
    expect(second.json.url).not.toBe(first.json.url);
    expect((await fetchMedia(first.json.url)).status).toBe(404);

    const cover = await upload("cover", form(await picture(3200, 3200)));
    const coverMeta = await sharp(
      Buffer.from(await (await fetchMedia(cover.json.url)).response.arrayBuffer()),
    ).metadata();
    expect([coverMeta.width, coverMeta.height]).toEqual([900, 900]);

    const removed = await call(images.DELETE, { method: "DELETE", cookie: owner.cookie, params: { kind: "logo" } });
    expect(removed.status).toBe(204);
    expect((await fetchMedia(second.json.url)).status).toBe(404);
    expect((await call(business.GET, { cookie: owner.cookie })).json.logoUrl).toBeNull();
  });

  it("decide el tipo por los bytes, no por el nombre ni el Content-Type", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>');
    const gif = new TextEncoder().encode("GIF89a0000000000");
    const truncated = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);
    for (const bytes of [svg, gif, truncated]) {
      const response = await upload("logo", form(bytes, "x.png", "image/png"));
      expect([response.status, response.json.error.code]).toEqual([415, "UNSUPPORTED_MEDIA_TYPE"]);
    }
  });

  it("rechaza más de 2 MB con 413", async () => {
    for (const size of [2 * 1024 * 1024 + 1, 3 * 1024 * 1024]) {
      const response = await upload("cover", form(new Uint8Array(size)));
      expect([response.status, response.json.error.code]).toEqual([413, "FILE_TOO_LARGE"]);
    }
  });

  it("pide el campo file, un formulario y un tipo de imagen conocido", async () => {
    expect((await upload("logo", new FormData())).status).toBe(400);
    const json = await call(images.PUT, { method: "PUT", cookie: owner.cookie, params: { kind: "logo" }, body: {} });
    expect([json.status, json.json.error.code]).toEqual([415, "UNSUPPORTED_MEDIA_TYPE"]); // D-40
    expect((await upload("banner", form(new Uint8Array(4)))).status).toBe(404);
  });

  it.each([
    ["..", "..", "package.json"],
    ["..%2F..%2Fpackage.json"],
    [".env.local"],
    ["a", "b.webp"],
    ["00000000-0000-0000-0000-000000000000", "..\\..\\x.webp"],
  ])("/media no sale de la carpeta: %s", async (...key) => {
    expect((await call(media, { params: { key } })).status).toBe(404);
  });
});

describe("teléfonos del negocio (D-38)", () => {
  it("CA-TEL-09/11: WhatsApp rechaza un fijo y phone lo acepta", async () => {
    const user = await createSessionUser(sql);
    const fijo = "+54 11 4555-1234";
    const message = "WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000";

    const rejected = await create(user.cookie, { name: "Con fijo", slug: newSlug(), whatsapp: fijo });
    expect([rejected.status, rejected.json.error.fields]).toEqual([400, { whatsapp: message }]);

    const created = await create(user.cookie, { name: "Con fijo", slug: newSlug(), phone: fijo });
    expect([created.status, created.json.phone]).toEqual([201, "+541145551234"]);

    const patch = (body: unknown) => call(business.PATCH, { method: "PATCH", cookie: user.cookie, body });
    const patched = await patch({ whatsapp: fijo });
    expect([patched.status, patched.json.error.fields]).toEqual([400, { whatsapp: message }]);
    expect((await patch({ whatsapp: "11 5555-0000" })).json).toMatchObject({
      whatsapp: "+5491155550000",
      phone: "+541145551234",
    });
  });
});
