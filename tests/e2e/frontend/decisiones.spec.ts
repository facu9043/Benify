import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Decisiones del Director previas a la etapa 7 (DIR-01..04), por pantalla.
 * Con CAPTURAS=1 guarda rubro-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const MENSAJE_SUSPENDIDO = "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.";
const MENSAJE_EXTRANJERO = "Por ahora solo aceptamos teléfonos de Argentina.";

const tracker = new Tracker();
const actores: Actor[] = [];
let sql: Sql;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

const sufijo = (info: TestInfo) => (info.project.name.startsWith("movil") ? "m" : "d");
const ancho = (info: TestInfo) => info.project.use.viewport?.width ?? 0;

async function persona(browser: Parameters<typeof nuevaPersona>[0], baseURL: string, label: string, info: TestInfo, nombre: string) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  await actor.page.goto("/");
  await registerOwner(sql, actor, tracker, nombre);
  return actor;
}

async function crearNegocio(dueno: Actor, slug: string, body: Record<string, unknown>) {
  const b = await dueno.post("/api/v1/panel/business", { slug, phone: "11 4444-0000", ...body });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  return b.json.id as string;
}

async function suspender(businessId: string, status: "suspendida" | "activa") {
  const rows = await sql`update subscription set status = ${status}::subscription_status where business_id = ${businessId} returning id`;
  expect(rows).toHaveLength(1);
}

async function revisar(page: Page, nombre: string, info: TestInfo) {
  await expect(page.locator("[role=status] .esqueleto")).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  if (sufijo(info) === "m") await objetivos44(page, nombre);
}

async function elegirDiaYHora(page: Page) {
  const dias = page.locator(".dia input:not([disabled])");
  await expect(dias.first()).toBeAttached();
  await dias.nth(1).click({ force: true });
  await expect(dias.nth(1)).toBeChecked();
  await expect(page.getByText("Horarios en hora de Argentina.")).toBeVisible();
  const horas = page.locator(".hora input");
  await expect(horas.first()).toBeAttached();
  await horas.first().check({ force: true });
  await page.getByRole("button", { name: /^Seguir con el / }).click();
}

async function capturar(page: Page, nombre: string, info: TestInfo) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  const estilo = await page.addStyleTag({ content: ".barra-reserva,.flujo-cabecera,.acciones-paso{position:static!important}" });
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${ancho(info)}.png`));
  await estilo.evaluate((el) => (el as HTMLElement).remove());
}

test("DIR-01: con un negocio suspendido, el alta y 'Crear otro negocio' muestran el mensaje (también ante el 403)", async ({ browser, baseURL }, info) => {
  const dueno = await persona(browser, baseURL!, "dir01", info, "Dueño Suspendido");
  const page = dueno.page;
  const negocio = await crearNegocio(dueno, `fe-${RUN}-dir01-${sufijo(info)}`, { name: "Barbería Suspendida", category: "barberia" });

  await test.step("sin suspensión: el botón está y el alta muestra el formulario", async () => {
    await page.goto("/panel/mas");
    await expect(page.getByRole("link", { name: "Crear otro negocio" })).toBeVisible();
    await expect(page.getByText(MENSAJE_SUSPENDIDO)).toHaveCount(0);
    await page.goto("/panel/alta");
    await expect(page.getByRole("heading", { name: "Contanos de tu negocio" })).toBeVisible();
  });

  await test.step("403 OWNER_SUSPENDED al enviar: el mensaje reemplaza al formulario (no 'Algo salió mal')", async () => {
    await page.getByLabel("Nombre del negocio").fill("Segundo Local");
    await page.getByLabel("Dirección de tu página").fill(`fe-${RUN}-dir01b-${sufijo(info)}`);
    await page.getByRole("radio", { name: "Peluquería" }).check();
    await page.getByLabel("Teléfono").fill("11 4555-1234");
    await suspender(negocio, "suspendida");
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/api/v1/panel/business") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    const r = await respuesta;
    expect(r.status()).toBe(403);
    expect((await r.json()).error.code).toBe("OWNER_SUSPENDED");
    await expect(page.getByText(MENSAJE_SUSPENDIDO)).toBeVisible();
    await expect(page.getByText(/Algo salió mal/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Crear mi negocio" })).toHaveCount(0);
    await revisar(page, "alta 403", info);
  });

  await test.step("canCreateBusiness=false: el alta ya entra con el mensaje", async () => {
    const me = await dueno.get("/api/v1/panel/me");
    expect(me.json.canCreateBusiness).toBe(false);
    await page.goto("/panel/alta");
    await expect(page.getByText(MENSAJE_SUSPENDIDO)).toBeVisible();
    await expect(page.getByLabel("Nombre del negocio")).toHaveCount(0);
    await revisar(page, "alta bloqueada", info);
  });

  await test.step("Más opciones y Elegir negocio: el mensaje en lugar de 'Crear otro negocio'", async () => {
    await page.goto("/panel/mas");
    await expect(page.getByRole("heading", { name: "Más opciones" })).toBeVisible();
    await expect(page.getByText(MENSAJE_SUSPENDIDO)).toBeVisible();
    await expect(page.getByRole("link", { name: "Crear otro negocio" })).toHaveCount(0);
    await revisar(page, "más opciones suspendido", info);
    await page.goto("/panel/elegir");
    await expect(page.getByRole("heading", { name: "¿Con qué negocio querés trabajar?" })).toBeVisible();
    await expect(page.getByText(MENSAJE_SUSPENDIDO)).toBeVisible();
    await expect(page.getByRole("link", { name: "Crear otro negocio" })).toHaveCount(0);
    await revisar(page, "elegir suspendido", info);
  });
});

test("DIR-02: la pantalla de bloqueos usa canDelete del servidor", async ({ browser, baseURL }, info) => {
  const dueno = await persona(browser, baseURL!, "dir02-dueno", info, "Dueña Bloqueos");
  const pro = await persona(browser, baseURL!, "dir02-pro", info, "Pro Bloqueos");
  const negocio = await crearNegocio(dueno, `fe-${RUN}-dir02-${sufijo(info)}`, { name: "Uñas Bloqueos", category: "unas" });
  const profId = (await dueno.post("/api/v1/panel/professionals", { displayName: "Pro Bloqueos" })).json.id as string;
  const hoy = new Date();
  const dia = (n: number) => new Date(hoy.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const delDueno = await dueno.post("/api/v1/panel/time-off", { professionalId: profId, allDay: true, date: dia(30), kind: "bloqueo", reason: "Capacitación" });
  expect(delDueno.status).toBe(201);
  expect((await dueno.post(`/api/v1/panel/professionals/${profId}/invite`, { email: pro.email })).status).toBe(201);
  const mail = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(mail.file);
  expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
  expect((await pro.put("/api/v1/panel/active-business", { businessId: negocio })).status).toBe(200);
  const propio = await pro.post("/api/v1/panel/time-off", { professionalId: profId, allDay: true, date: dia(31), kind: "bloqueo", reason: "Turno médico" });
  expect(propio.status).toBe(201);

  const fila = (page: Page, motivo: string) => page.locator("ul.lista-filas > li").filter({ hasText: motivo });

  await test.step("profesional: borra el suyo; el del dueño dice 'Lo cargó el negocio'", async () => {
    const page = pro.page;
    await page.goto("/panel/bloqueos");
    await expect(page.getByRole("heading", { name: "Mis bloqueos" })).toBeVisible();
    await expect(fila(page, "Turno médico").getByRole("button", { name: /^Quitar bloqueo/ })).toBeVisible();
    await expect(fila(page, "Turno médico").getByText("Lo cargó el negocio")).toHaveCount(0);
    await expect(fila(page, "Capacitación").getByText("Lo cargó el negocio")).toBeVisible();
    await expect(fila(page, "Capacitación").getByRole("button")).toHaveCount(0);
    await revisar(page, "bloqueos profesional", info);
  });

  await test.step("dueño: puede quitar los dos, sin el texto", async () => {
    const page = dueno.page;
    await page.goto("/panel/bloqueos");
    await expect(page.getByRole("heading", { name: "Bloqueos y feriados" })).toBeVisible();
    for (const motivo of ["Turno médico", "Capacitación"]) {
      await expect(fila(page, motivo).getByRole("button", { name: /^Quitar bloqueo/ })).toBeVisible();
    }
    await expect(page.getByText("Lo cargó el negocio")).toHaveCount(0);
  });

  await test.step("negocio suspendido: sin botones y sin el texto", async () => {
    await suspender(negocio, "suspendida");
    const page = pro.page;
    await page.goto("/panel/bloqueos");
    await expect(page.getByText("Tu negocio está suspendido")).toBeVisible();
    await expect(fila(page, "Turno médico")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Quitar bloqueo/ })).toHaveCount(0);
    await expect(page.getByText("Lo cargó el negocio")).toHaveCount(0);
    await revisar(page, "bloqueos suspendido", info);
  });
});

test("DIR-03: teléfonos extranjeros con el mensaje propio en la reserva, el alta y la configuración", async ({ browser, baseURL }, info) => {
  const dueno = await persona(browser, baseURL!, "dir03", info, "Dueño Teléfonos");
  const page = dueno.page;

  await test.step("reserva: no llega a enviar y marca el campo", async () => {
    await page.goto("/demo-unas/reservar");
    await page.locator("label.opcion").filter({ hasText: "Esmaltado semipermanente" }).click();
    await page.getByRole("button", { name: "Seguir", exact: true }).click();
    await elegirDiaYHora(page);
    await expect(page.locator("main h1")).toHaveText("Tus datos");
    await page.getByLabel("Nombre y apellido").fill("Lucía Extranjera");
    await page.getByLabel(/^Acepto que /).check();
    let enviados = 0;
    page.on("request", (r) => {
      if (r.url().includes("/appointments") && r.method() === "POST") enviados += 1;
    });
    for (const numero of ["+34 600 000 000", "0034 600000000", "+1 212 555 0000"]) {
      await page.getByLabel("Teléfono").fill(numero);
      await page.getByRole("button", { name: "Confirmar turno" }).click();
      await expect(page.getByText(MENSAJE_EXTRANJERO)).toBeVisible();
      await expect(page.getByLabel("Teléfono")).toHaveAttribute("aria-invalid", "true");
    }
    await page.getByLabel("Teléfono").fill("5555-0000");
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    await expect(page.getByText("Escribí el número con el código de área")).toBeVisible();
    expect(enviados).toBe(0);
    await page.getByLabel("Teléfono").fill("+34 600 000 000");
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    await revisar(page, "reserva teléfono extranjero", info);
  });

  await test.step("alta del negocio: WhatsApp y teléfono", async () => {
    await page.goto("/panel/alta");
    await page.getByLabel("Nombre del negocio").fill("Estética Teléfonos");
    await page.getByLabel("Dirección de tu página").fill(`fe-${RUN}-dir03-${sufijo(info)}`);
    await page.getByRole("radio", { name: "Estética" }).check();
    await page.getByLabel("WhatsApp").fill("+598 99 123 456");
    await page.getByLabel("Teléfono").fill("+34 600 000 000");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page.getByText(MENSAJE_EXTRANJERO)).toHaveCount(2);
    await expect(page.getByLabel("WhatsApp")).toHaveAttribute("aria-invalid", "true");
    await revisar(page, "alta teléfono extranjero", info);
    await page.getByLabel("WhatsApp").fill("11 5555-0000");
    await page.getByLabel("Teléfono").fill("");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page).toHaveURL(/\/panel\/agenda/);
    tracker.businessIds.push((await dueno.get("/api/v1/panel/business")).json.id);
  });

  await test.step("configuración: el teléfono del negocio", async () => {
    await page.goto("/panel/configuracion");
    const telefono = page.getByLabel(/^Teléfono/);
    await telefono.fill("+1 212 555 0000");
    await page.getByRole("button", { name: "Guardar datos" }).click();
    await expect(page.getByText(MENSAJE_EXTRANJERO)).toBeVisible();
    await expect(telefono).toHaveAttribute("aria-invalid", "true");
    await revisarAxe(page, "configuración teléfono extranjero");
  });
});

const RUBROS = [
  { category: "barberia", icono: "lucide-scissors", slug: "demo-barberia" },
  { category: "unas", icono: "lucide-paintbrush-vertical", slug: "demo-unas" },
  { category: "pestanas_cejas", icono: "lucide-eye", slug: "demo-pestanas" },
  {
    category: "estetica",
    icono: "lucide-flower-2",
    nombre: "Estética Lumbre",
    descripcion: "Limpieza facial profunda, dermaplaning y masajes descontracturantes. Trabajamos con turno para no hacerte esperar.",
    direccion: "Av. Rivadavia 4520, Caballito",
    servicio: { name: "Limpieza facial profunda", durationMin: 60, priceCents: 2_800_000 },
  },
  {
    category: "peluqueria",
    icono: "lucide-mirror-round",
    nombre: "Peluquería Mirta",
    descripcion: "Corte, color y brushing para todas las edades. Más de veinte años en el barrio.",
    direccion: "Juramento 2210, Belgrano",
    servicio: { name: "Corte y brushing", durationMin: 45, priceCents: 1_900_000 },
  },
  {
    category: "otro",
    icono: "lucide-store",
    nombre: "Estudio Pausa",
    descripcion: "Masajes y reflexología en un espacio tranquilo. Vení con ropa cómoda.",
    direccion: "Defensa 980, San Telmo",
    servicio: { name: "Reflexología", durationMin: 50, priceCents: 2_200_000 },
  },
] as const;

test("DIR-04: un ícono por rubro en la página pública y en el talón de la reserva", async ({ browser, baseURL }, info) => {
  const dueno = await persona(browser, baseURL!, "dir04", info, "Dueña Rubros");
  const slugs: Record<string, string> = {};
  for (const rubro of RUBROS) {
    if ("slug" in rubro) {
      slugs[rubro.category] = rubro.slug;
      continue;
    }
    const slug = `fe-${RUN}-${rubro.category.replace("_", "-")}-${sufijo(info)}`;
    await crearNegocio(dueno, slug, { name: rubro.nombre, category: rubro.category, whatsapp: "11 5555-0000" });
    expect((await dueno.patch("/api/v1/panel/business", { description: rubro.descripcion, address: rubro.direccion })).status).toBe(200);
    const pro = (await dueno.get("/api/v1/panel/professionals")).json[0].id;
    const semana = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "20:00" }));
    expect((await dueno.put(`/api/v1/panel/professionals/${pro}/schedule`, { weekly: semana })).status).toBe(200);
    expect((await dueno.post("/api/v1/panel/services", { ...rubro.servicio, professionalIds: [pro] })).status).toBe(201);
    slugs[rubro.category] = slug;
  }

  const visitante = await nuevaPersona(browser, baseURL!, `dir04-visita-${sufijo(info)}`, info);
  actores.push(visitante);
  const page = visitante.page;
  const iconos = new Set<string>();
  for (const rubro of RUBROS) {
    await test.step(`página pública: ${rubro.category}`, async () => {
      await page.goto(`/${slugs[rubro.category]}`);
      const meta = page.locator(".meta-negocio > span").first();
      await expect(meta.locator(`svg.${rubro.icono}`)).toHaveCount(1);
      await expect(meta.locator("svg")).toHaveAttribute("aria-hidden", "true");
      iconos.add(rubro.icono);
      await revisar(page, `pública ${rubro.category}`, info);
      await capturar(page, `rubro-${rubro.category}`, info);
    });
  }
  expect(iconos.size).toBe(6);

  await test.step("talón de la confirmación (peluquería)", async () => {
    await page.goto(`/${slugs.peluqueria}/reservar`);
    await page.locator("label.opcion").filter({ hasText: "Corte y brushing" }).click();
    await page.getByRole("button", { name: "Seguir", exact: true }).click();
    await elegirDiaYHora(page);
    await page.getByLabel("Nombre y apellido").fill("Carla Rubro");
    await page.getByLabel("Teléfono").fill(`11 6${String(Date.now()).slice(-7, -4)}-${String(Date.now()).slice(-4)}`);
    await page.getByLabel(/^Acepto que /).check();
    await page.getByRole("button", { name: "Confirmar turno" }).click();
    await expect(page.locator("main h1")).toHaveText("Te esperamos, Carla");
    const servicio = page.locator(".talon .dato").filter({ hasText: "Servicio" });
    await expect(servicio.locator("svg.lucide-mirror-round")).toHaveCount(1);
    await expect(page.locator(".talon svg.lucide-scissors")).toHaveCount(0);
    await revisar(page, "confirmación peluquería", info);
    await capturar(page, "rubro-talon-peluqueria", info);
  });
});
