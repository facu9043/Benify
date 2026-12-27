import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { campos16, nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Recorre cada pantalla de las etapas 4-5 con un negocio cargado: axe sin violaciones serias,
 * sin desborde horizontal, navegación según el ancho y, en el celular, objetivos de 44px y campos de 16px.
 * Con CAPTURAS=1 además guarda las capturas en docs/design/capturas-app/ (PNG con paleta).
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");

const tracker = new Tracker();
let sql: Sql;
const actores: Actor[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  sql = openSql();
  if (CAPTURAS) await mkdir(DIR, { recursive: true });
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

async function capturar(page: Page, nombre: string, ancho: number) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  // Captura de página completa: las barras fijas van a su lugar en el documento, no a mitad de la imagen.
  const estilo = await page.addStyleTag({
    content: ".app-tabs,.app-cabecera{position:static!important}.app-lateral__interior{position:static!important}nextjs-portal{display:none!important}",
  });
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${ancho}.png`));
  await estilo.evaluate((el) => (el as HTMLElement).remove());
}

async function revisar(page: Page, nombre: string, movil: boolean, ancho: number, opciones: { panel?: boolean } = {}) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[role=status] .esqueleto")).toHaveCount(0);
  await expect(page.locator("main h1").first()).toBeVisible();
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (opciones.panel) {
    if (movil) {
      await expect(page.locator(".app-tabs"), `${nombre}: barra inferior`).toBeVisible();
      await expect(page.locator(".app-lateral"), `${nombre}: menú lateral`).toBeHidden();
    } else {
      await expect(page.locator(".app-lateral"), `${nombre}: menú lateral`).toBeVisible();
      await expect(page.locator(".app-tabs"), `${nombre}: barra inferior`).toBeHidden();
    }
  }
  if (movil) {
    await objetivos44(page, nombre);
    await campos16(page, nombre);
  }
  await capturar(page, nombre, ancho);
}

test("cada pantalla: axe, responsive, 44px y 16px en celular", async ({ browser, baseURL }, testInfo) => {
  const movil = testInfo.project.name.startsWith("movil");
  const ancho = testInfo.project.use.viewport?.width ?? 0;
  const s = movil ? "m" : "d";

  const dueno = await nuevaPersona(browser, baseURL!, `rec-dueno-${s}`, testInfo);
  const pro = await nuevaPersona(browser, baseURL!, `rec-pro-${s}`, testInfo);
  const anonimo = await nuevaPersona(browser, baseURL!, `rec-anon-${s}`, testInfo);
  actores.push(dueno, pro, anonimo);

  const ids = { business: "", owner: "", lucho: "", fede: "", corte: "" };
  await test.step("datos de ejemplo por la API", async () => {
    await dueno.page.goto("/");
    await registerOwner(sql, dueno, tracker, "Tomás Ríos");
    const b = await dueno.post("/api/v1/panel/business", {
      name: "Barbería Ombú",
      slug: `fe-rec-${RUN}-${s}`,
      category: "barberia",
      whatsapp: "11 5555-0000",
      address: "Av. Corrientes 1234, Almagro",
    });
    expect(b.status).toBe(201);
    ids.business = b.json.id;
    tracker.businessIds.push(ids.business);
    expect((await dueno.put("/api/v1/panel/business/brand", { brandColor: "#1d4ed8" })).status).toBe(200);
    ids.owner = (await dueno.get("/api/v1/panel/professionals")).json[0].id;
    expect((await dueno.patch(`/api/v1/panel/professionals/${ids.owner}`, { displayName: "Tomás" })).status).toBe(200);
    ids.lucho = (await dueno.post("/api/v1/panel/professionals", { displayName: "Lucho" })).json.id;
    ids.fede = (await dueno.post("/api/v1/panel/professionals", { displayName: "Fede", active: false })).json.id;
    const servicios = [
      { name: "Corte", durationMin: 30, priceCents: 900000, professionalIds: [ids.owner, ids.lucho] },
      { name: "Corte y barba", durationMin: 45, priceCents: 1350000, professionalIds: [ids.owner, ids.lucho] },
      { name: "Perfilado de barba", durationMin: 20, priceCents: 550000, professionalIds: [ids.lucho] },
      { name: "Color", durationMin: 90, priceCents: 0, description: "Precio según el largo.", professionalIds: [] },
      { name: "Corte infantil", durationMin: 30, priceCents: 750000, active: false, professionalIds: [ids.owner] },
    ];
    for (const servicio of servicios) {
      const r = await dueno.post("/api/v1/panel/services", servicio);
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      if (servicio.name === "Corte y barba") ids.corte = r.json.id;
    }
    const semana = [1, 2, 3, 4, 5].flatMap((weekday) => [
      { weekday, start: "10:00", end: "13:00" },
      { weekday, start: "15:00", end: "20:00" },
    ]);
    semana.push({ weekday: 6, start: "10:00", end: "15:00" });
    expect((await dueno.put(`/api/v1/panel/professionals/${ids.owner}/schedule`, { weekly: semana })).status).toBe(200);
    expect((await dueno.post("/api/v1/panel/time-off", { professionalId: null, allDay: true, date: "2027-02-16", kind: "feriado", reason: "Carnaval" })).status).toBe(201);
    expect(
      (await dueno.post("/api/v1/panel/time-off", { professionalId: ids.lucho, startsAt: "2027-01-11T00:00:00-03:00", endsAt: "2027-01-19T00:00:00-03:00", kind: "vacaciones" })).status,
    ).toBe(201);
    expect(
      (await dueno.post("/api/v1/panel/time-off", { professionalId: ids.owner, startsAt: "2027-01-07T13:00:00-03:00", endsAt: "2027-01-07T14:30:00-03:00", kind: "bloqueo", reason: "Turno médico" })).status,
    ).toBe(201);

    await pro.page.goto("/");
    await registerOwner(sql, pro, tracker, "Luciano Paz", { canOwnBusiness: false });
    expect((await dueno.post(`/api/v1/panel/professionals/${ids.lucho}/invite`, { email: pro.email })).status).toBe(201);
    const mail = await waitForMessage(pro.email, "Te invitaron");
    tracker.files.push(mail.file);
    const token = linkIn(mail).split("/").at(-1)!;
    expect((await pro.post(`/api/v1/invitations/${token}/accept`)).status).toBe(200);
    expect((await pro.put("/api/v1/panel/active-business", { businessId: ids.business })).status).toBe(200);
  });

  const page = dueno.page;
  await test.step("pantallas del dueño", async () => {
    const pantallas: [string, string][] = [
      ["panel-agenda", "/panel/agenda"],
      ["panel-servicios", "/panel/servicios"],
      ["panel-servicio-nuevo", "/panel/servicios/nuevo"],
      ["panel-servicio-editar", `/panel/servicios/${ids.corte}`],
      ["panel-horarios", `/panel/horarios?p=${ids.owner}`],
      ["panel-bloqueos", "/panel/bloqueos"],
      ["panel-equipo", "/panel/equipo"],
      ["panel-profesional", `/panel/equipo/${ids.lucho}`],
      ["panel-pagina", "/panel/pagina"],
      ["panel-configuracion", "/panel/configuracion"],
    ];
    if (movil) pantallas.push(["panel-mas", "/panel/mas"]);
    for (const [nombre, url] of pantallas) {
      await page.goto(url);
      await revisar(page, nombre, movil, ancho, { panel: true });
    }
  });

  await test.step("estados: error por tramo y color ajustado", async () => {
    await page.goto(`/panel/horarios?p=${ids.owner}`);
    await page.getByRole("button", { name: "Agregar tramo el lunes" }).click();
    await page.getByLabel("Lunes, tramo 3: desde").selectOption("12:00");
    await page.getByLabel("Lunes, tramo 3: hasta").selectOption("16:00");
    await page.getByRole("button", { name: /Guardar horario de/ }).click();
    await expect(page.getByText("Se superpone con el tramo de 10:00 a 13:00.")).toBeVisible();
    await revisar(page, "panel-horarios-error", movil, ancho, { panel: true });

    await page.goto("/panel/configuracion");
    const recordatorio = page.getByRole("checkbox", { name: "Mandar recordatorio por email" });
    if (!(await recordatorio.isChecked())) await recordatorio.check();
    await page.getByLabel("¿Cuánto antes?").fill("0");
    await page.getByRole("button", { name: "Guardar ajustes" }).click();
    await expect(page.getByText("Entre 1 y 72 horas.")).toBeVisible();
    await page.getByLabel("¿Cuánto antes?").scrollIntoViewIfNeeded();
    await revisar(page, "panel-configuracion-error", movil, ancho, { panel: true });

    await page.goto("/panel/pagina");
    await page.getByLabel("Color", { exact: true }).fill("#f5e642");
    await expect(page.getByText("Ajustamos tu color para que se lea bien")).toBeVisible();
    await page.locator(".vista-previa").scrollIntoViewIfNeeded();
    await revisar(page, "panel-pagina-ajustado", movil, ancho, { panel: true });
  });

  await test.step("negocio suspendido: solo lectura (decisión K)", async () => {
    await sql`update subscription set status = 'suspendida'::subscription_status where business_id = ${ids.business}`;
    try {
      await page.goto("/panel/servicios");
      await expect(page.getByText("Tu negocio está suspendido")).toBeVisible();
      await expect(page.getByRole("link", { name: "Nuevo servicio" })).toHaveCount(0);
      for (const toggle of await page.getByRole("checkbox").all()) await expect(toggle).toBeDisabled();
      await revisar(page, "panel-solo-lectura", movil, ancho, { panel: true });
      await page.goto("/panel/configuracion");
      await expect(page.getByRole("button", { name: "Guardar datos" })).toHaveCount(0);
      await expect(page.getByLabel("Nombre", { exact: true })).toBeDisabled();
    } finally {
      await sql`update subscription set status = 'prueba'::subscription_status where business_id = ${ids.business}`;
    }
  });

  await test.step("profesional con login: solo lo suyo (D-41)", async () => {
    const p = pro.page;
    await p.goto("/panel/horarios");
    await expect(p.getByRole("heading", { name: "Mi horario" })).toBeVisible();
    await expect(p.getByRole("group", { name: "Profesional" })).toHaveCount(0);
    const nav = movil ? p.locator(".app-tabs") : p.locator(".app-lateral nav");
    await expect(nav.getByRole("link", { name: /Servicios/ })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: /Equipo|color|Configuración/ })).toHaveCount(0);
    await revisar(p, "pro-horario", movil, ancho, { panel: true });
    await p.goto("/panel/bloqueos");
    await expect(p.getByRole("heading", { name: "Mis bloqueos" })).toBeVisible();
    await expect(p.getByRole("radio", { name: "Feriado" })).toHaveCount(0);
    await expect(p.getByText("Lo cargó el negocio")).toHaveCount(2);
    await expect(p.getByRole("button", { name: /^Quitar bloqueo/ })).toHaveCount(0);
    await revisar(p, "pro-bloqueos", movil, ancho, { panel: true });
    await p.goto("/panel/servicios");
    await expect(p.getByRole("heading", { name: "Esta sección es del dueño del negocio" })).toBeVisible();
  });

  await test.step("pantallas de cuenta", async () => {
    const a = anonimo.page;
    const cuenta: [string, string][] = [
      ["cuenta-registro", "/registro"],
      ["cuenta-ingresar", "/ingresar"],
      ["cuenta-restablecer", "/ingresar/restablecer"],
      ["cuenta-invitacion", "/invitacion/token-de-ejemplo-que-no-existe"],
    ];
    for (const [nombre, url] of cuenta) {
      await a.goto(url);
      await revisar(a, nombre, movil, ancho);
    }
    await a.goto("/ingresar");
    await a.getByLabel("Email").fill(`nadie-${RUN}@example.com`);
    await a.getByLabel("Contraseña", { exact: true }).fill("no-es-la-clave-123");
    await a.getByRole("button", { name: "Ingresar", exact: true }).click();
    await expect(a.getByText("El email o la contraseña no coinciden")).toBeVisible();
    await revisar(a, "cuenta-ingresar-error", movil, ancho);

    await a.evaluate((email) => sessionStorage.setItem("beni:registro-email", email), `lucia-${RUN}@example.com`);
    await a.goto("/registro/revisa-tu-email");
    await expect(a.getByText(`lucia-${RUN}@example.com`)).toBeVisible();
    await revisar(a, "cuenta-revisa-tu-email", movil, ancho);

    await a.goto("/ingresar?verificado=1");
    await revisar(a, "cuenta-ingresar-verificado", movil, ancho);
  });

  await test.step("alta y elección de negocio", async () => {
    const nuevo = await nuevaPersona(browser, baseURL!, `rec-alta-${s}`, testInfo);
    actores.push(nuevo);
    await nuevo.page.goto("/");
    await registerOwner(sql, nuevo, tracker, "Nadia Suárez");
    await nuevo.page.goto("/panel/alta");
    await nuevo.page.getByLabel("Nombre del negocio").fill("Nácar Uñas");
    await nuevo.page.getByLabel("Dirección de tu página").fill(`fe-rec-${RUN}-${s}`);
    await expect(nuevo.page.getByText("Esa dirección ya la usa otro negocio.")).toBeVisible();
    await expect(nuevo.page.getByText("Probá con:")).toBeVisible();
    await revisar(nuevo.page, "cuenta-alta", movil, ancho);

    const segundo = await dueno.post("/api/v1/panel/business", { name: "Ombú Palermo", slug: `fe-rec2-${RUN}-${s}`, category: "barberia", phone: "11 4444-0000" });
    expect(segundo.status).toBe(201);
    tracker.businessIds.push(segundo.json.id);
    await page.goto("/panel/elegir");
    await expect(page.getByRole("heading", { name: "¿Con qué negocio querés trabajar?" })).toBeVisible();
    await revisar(page, "cuenta-elegir", movil, ancho);
  });
});
