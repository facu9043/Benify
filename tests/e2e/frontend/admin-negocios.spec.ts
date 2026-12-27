import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { createAccount, createSuperAdmin, registerOwner } from "../support/owners";
import { campos16, nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Etapa 9, Frontend: listado de negocios, detalle, extender, suspender, reactivar y auditoría del
 * super-admin (docs/specs/etapa-9.md), en celular (375) y escritorio (1280), con axe, texto rojo sobre
 * paper, objetivos de 44 px y campos de 16 px. Los 27 negocios del listado se escriben en la base (por id)
 * con una marca propia de la corrida, así la búsqueda los aísla de lo que ya haya. El negocio de las
 * acciones se arma por la API real, con dueño y profesional con login. Con CAPTURAS=1 guarda
 * admin-negocios-*, admin-negocio-* y admin-auditoria-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const ZONA = "America/Argentina/Buenos_Aires";
const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
const diaAR = (offset = 0) => diaFmt.format(new Date(Date.now() + offset * 86_400_000));
const finDelDia = (dia: string) => `${dia}T23:59:59.999-03:00`;
const ddmm = (dia: string) => dia.split("-").reverse().join("/");
const NO_ENCONTRADO = "No encontramos este negocio";

const tracker = new Tracker();
const actores: Actor[] = [];
const archivos: string[] = [];
let sql: Sql;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  if (tracker.businessIds.length > 0) {
    await sql`delete from free_extension where subscription_id in (select id from subscription where business_id in ${sql(tracker.businessIds)})`;
  }
  tracker.files.push(...archivos);
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

const esMovil = (info: TestInfo) => info.project.name.startsWith("movil");
const sufijo = (info: TestInfo) => (esMovil(info) ? "m" : "d");
const ancho = (info: TestInfo) => info.project.use.viewport?.width ?? 0;
const marca = (info: TestInfo) => `e9${RUN}${sufijo(info)}`;

async function persona(browser: Browser, baseURL: string, label: string, info: TestInfo) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  await actor.page.goto("/");
  return actor;
}

async function revisar(page: Page, nombre: string) {
  await expect(page.locator("[role=status] .esqueleto, [aria-busy=true]").filter({ visible: true })).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  await objetivos44(page, nombre);
  await campos16(page, nombre);
}

async function capturar(page: Page, nombre: string, info: TestInfo) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const dialogo = (await page.locator("dialog[open]").count()) > 0;
  if (!dialogo) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const png = await page.screenshot({ fullPage: !dialogo, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${ancho(info)}.png`));
}

async function superAdmin(browser: Browser, baseURL: string, info: TestInfo) {
  const admin = await persona(browser, baseURL, "e9-admin", info);
  await createSuperAdmin(sql, admin, tracker);
  return admin;
}

const NOMBRES = [
  "Barbería Pulgar",
  "Peluquería Ácida",
  "Uñas de Mar",
  "Estética Integral de Pestañas, Cejas y Piel Sana 🌸",
  "Corte Fino",
  "Navaja Sur",
  "Salón Norte",
  "Lima y Brillo",
  "Peine de Oro",
  "Tijera Libre",
];

interface Siembra {
  marca: string;
  ids: string[];
}

/**
 * 27 negocios en distintos estados (18 en prueba, 5 con la prueba vencida, 1 activa y 3 suspendidos),
 * escritos en la base por id: la API no deja crear negocios vencidos ni con período pago.
 */
async function sembrar(info: TestInfo): Promise<Siembra> {
  const m = marca(info);
  const [plan] = await sql<{ id: string }[]>`select id from plan limit 1`;
  const duenos: string[] = [];
  for (const [i, nombre] of ["Lucía Fernández", "", "María Belén Rodríguez Larralde de los Santos 💅"].entries()) {
    const id = await createAccount(sql, { email: `fe-e9-dueno${i}-${m}-${randomUUID().slice(0, 6)}@example.com`, name: nombre });
    tracker.userIds.push(id);
    duenos.push(id);
  }
  const ids: string[] = [];
  for (let i = 0; i < 27; i += 1) {
    const nombre = `${NOMBRES[i % NOMBRES.length]} ${m} ${String(i + 1).padStart(2, "0")}`;
    const [b] = await sql<{ id: string }[]>`
      insert into business (slug, name, category, created_at)
      values (${`${m}-${i + 1}`}, ${nombre}, ${i % 2 === 0 ? "barberia" : "unas"}, now() - ${`${i} days`}::interval)
      returning id`;
    ids.push(b!.id);
    tracker.businessIds.push(b!.id);
    const estado = i < 18 ? "prueba" : i < 23 ? "vencida" : i === 23 ? "activa" : "suspendida";
    const fin = estado === "prueba" ? diaAR(i + 1) : estado === "vencida" ? diaAR(-(i - 17)) : diaAR(10);
    await sql`
      insert into subscription (business_id, plan_id, status, trial_ends_at, current_period_end, suspended_reason)
      values (${b!.id}, ${plan!.id}, ${estado === "activa" ? "activa" : estado === "suspendida" ? "suspendida" : "prueba"}::subscription_status,
        ${finDelDia(fin)}, ${estado === "activa" ? finDelDia(diaAR(40)) : null}, ${estado === "suspendida" ? "Sembrado por la prueba" : null})`;
    await sql`insert into membership (business_id, user_id, role) values (${b!.id}, ${duenos[i % duenos.length]!}, 'dueno')`;
  }
  return { marca: m, ids };
}

interface Negocio {
  id: string;
  slug: string;
  nombre: string;
  dueno: Actor;
  pro: Actor;
}

/** Negocio real por la API, con dueño y profesional con login, servicios, horarios y un turno. */
async function armarNegocio(browser: Browser, baseURL: string, info: TestInfo): Promise<Negocio> {
  const m = marca(info);
  const dueno = await persona(browser, baseURL, "e9-dueno", info);
  await registerOwner(sql, dueno, tracker, `Dueña ${m}`);
  const slug = `${m}-real`;
  const nombre = `Peluquería Ñandú ${m}`;
  const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug, category: "peluqueria", phone: "11 4555-1234" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  expect((await dueno.patch("/api/v1/panel/business", { minAdvanceMin: 0, maxAdvanceDays: 60 })).status).toBe(200);
  const propio = (await dueno.get("/api/v1/panel/professionals")).json[0] as { id: string };
  const otra = await dueno.post("/api/v1/panel/professionals", { displayName: "Celia Ríos" });
  expect(otra.status).toBe(201);
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "19:00" }));
  for (const id of [propio.id, otra.json.id]) expect((await dueno.put(`/api/v1/panel/professionals/${id}/schedule`, { weekly })).status).toBe(200);
  const s = await dueno.post("/api/v1/panel/services", { name: "Corte y peinado", durationMin: 30, priceCents: 900_000, professionalIds: [propio.id, otra.json.id] });
  expect(s.status).toBe(201);
  const t = await dueno.post("/api/v1/panel/appointments", {
    client: { name: `Clienta ${m}`, phone: "11 4999-0001", email: null },
    serviceId: s.json.id,
    professionalId: propio.id,
    startsAt: `${diaAR(3)}T10:00:00-03:00`,
    comment: null,
    allowOutsideHours: true,
  });
  expect(t.status, JSON.stringify(t.json)).toBe(201);

  const pro = await persona(browser, baseURL, "e9-pro", info);
  await registerOwner(sql, pro, tracker, "Celia Ríos");
  expect((await dueno.post(`/api/v1/panel/professionals/${otra.json.id}/invite`, { email: pro.email })).status).toBe(201);
  const mail = await waitForMessage(pro.email, "Te invitaron");
  archivos.push(mail.file);
  expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
  expect((await pro.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  return { id: b.json.id, slug, nombre, dueno, pro };
}

const tarjetas = (page: Page, info: TestInfo) =>
  esMovil(info) ? page.locator("ul.tarjetas-negocio > li") : page.locator(".tabla-negocios tbody tr");

async function nombresVisibles(page: Page, info: TestInfo): Promise<string[]> {
  const filas = tarjetas(page, info);
  return esMovil(info)
    ? filas.locator(".tarjeta-negocio__nombre").allTextContents()
    : filas.locator(".enlace-fila").allTextContents();
}

async function esperarListado(page: Page) {
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Negocios", level: 1 })).toBeVisible();
}

test("listado: 27 negocios, filtros con cantidad, orden, páginas, búsqueda con tildes, estados vacíos y error", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const admin = await superAdmin(browser, baseURL!, info);
  const { marca: m } = await sembrar(info);
  const page = admin.page;

  await test.step("menú con las cuatro secciones, sin scroll horizontal", async () => {
    await page.goto("/admin");
    const menu = page.getByRole("navigation", { name: "Secciones" });
    await expect(menu.getByRole("link")).toHaveText(["Pedidos de acceso", "Invitaciones", "Negocios", "Auditoría"]);
    await menu.getByRole("link", { name: "Negocios" }).click();
    await expect(page).toHaveURL(/\/admin\/negocios$/);
    await expect(menu.getByRole("link", { name: "Negocios" })).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveTitle("Negocios · BENi");
    await esperarListado(page);
    await sinDesborde(page, "menú admin");
  });

  await test.step("búsqueda por la marca: cantidades, orden 'Vence antes' y primera página", async () => {
    await page.getByRole("searchbox", { name: "Buscar por nombre o dirección de la página" }).fill(m.toUpperCase());
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`\\?q=${m.toUpperCase()}$`));
    await esperarListado(page);
    const filtros = page.getByRole("group", { name: "Filtrar por estado" });
    await expect(filtros.getByRole("button")).toHaveText(["Todos27", "En prueba18", "Activas1", "Vencidas5", "Suspendidas3"]);
    await expect(filtros.getByRole("button", { name: /^Todos/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("27 negocios · página 1 de 2")).toBeVisible();
    await expect(tarjetas(page, info)).toHaveCount(25);
    const primera = tarjetas(page, info).first();
    await expect(primera).toContainText(`${NOMBRES[0]} ${m} 01`);
    await expect(primera).toContainText("Queda 1 día");
    await expect(primera).toContainText(ddmm(diaAR(1)));
    await expect(primera).toContainText("Plan único");
    await expect(primera).toContainText("Lucía Fernández");
    await expect(primera).toContainText(`/${m}-1`);
    await expect(primera).toContainText("Barbería");
    await expect(primera.getByText("En prueba")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Ordenar por" })).toHaveValue("vence");
    await revisar(page, "admin-negocios");
    await capturar(page, "admin-negocios", info);
  });

  await test.step("páginas: ninguno se repite ni falta", async () => {
    const pagina1 = await nombresVisibles(page, info);
    await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page).toHaveURL(/pagina=2/);
    await expect(page.getByText("27 negocios · página 2 de 2")).toBeVisible();
    await expect(tarjetas(page, info)).toHaveCount(2);
    const pagina2 = await nombresVisibles(page, info);
    const todos = [...pagina1, ...pagina2];
    expect(new Set(todos).size).toBe(27);
    expect(todos.every((n) => n.includes(m))).toBe(true);
    await expect(page.getByRole("button", { name: "Siguiente" })).toBeDisabled();
    await page.getByRole("button", { name: "Anterior" }).click();
    await expect(page).not.toHaveURL(/pagina=/);
  });

  await test.step("filtro Vencidas: vuelve a la página 1 y aclara que no bloquea", async () => {
    await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page).toHaveURL(/pagina=2/);
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /^Vencidas/ }).click();
    await expect(page).toHaveURL(/estado=vencida/);
    await expect(page).not.toHaveURL(/pagina=/);
    await esperarListado(page);
    await expect(tarjetas(page, info)).toHaveCount(5);
    await expect(page.getByText("5 negocios · página 1 de 1")).toBeVisible();
    await expect(tarjetas(page, info).first()).toContainText("Venció ayer");
    await expect(tarjetas(page, info).last()).toContainText("Venció hace 5 días");
    for (const fila of await tarjetas(page, info).all()) {
      await expect(fila).toContainText("Prueba vencida");
      await expect(fila).toContainText("Sigue funcionando: el vencimiento no bloquea.");
    }
    await revisar(page, "admin-negocios-vencidas");
    await capturar(page, "admin-negocios-vencidas", info);
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /^Suspendidas/ }).click();
    await expect(tarjetas(page, info)).toHaveCount(3);
    for (const fila of await tarjetas(page, info).all()) await expect(fila).toContainText("Suspendida");
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /^Activas/ }).click();
    await expect(tarjetas(page, info)).toHaveCount(1);
    await expect(tarjetas(page, info).first()).toContainText("Activa");
    await expect(tarjetas(page, info).first()).toContainText("Quedan 40 días");
  });

  await test.step("orden Nombre (A a Z) y Más nuevos", async () => {
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /^Todos/ }).click();
    await page.getByRole("combobox", { name: "Ordenar por" }).selectOption("nombre");
    await expect(page).toHaveURL(/orden=nombre/);
    await esperarListado(page);
    const nombres = await nombresVisibles(page, info);
    const ordenados = [...nombres].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
    expect(nombres).toEqual(ordenados);
    await page.getByRole("combobox", { name: "Ordenar por" }).selectOption("nuevos");
    await expect(page).toHaveURL(/orden=nuevos/);
    await expect(tarjetas(page, info).first()).toContainText(`${m} 01`);
    await expect(tarjetas(page, info).first()).toContainText(ddmm(diaAR(0)));
  });

  await test.step("búsqueda sin tildes ni mayúsculas encuentra 'Peluquería Ácida'", async () => {
    const buscador = page.getByRole("searchbox", { name: "Buscar por nombre o dirección de la página" });
    await buscador.fill(`PELUQUERIA ACIDA ${m}`);
    await buscador.press("Enter");
    await expect(page).toHaveURL(/orden=nuevos/);
    await esperarListado(page);
    await expect(tarjetas(page, info)).toHaveCount(3);
    for (const fila of await tarjetas(page, info).all()) await expect(fila).toContainText("Peluquería Ácida");
    await page.getByRole("group", { name: "Filtrar por estado" }).getByRole("button", { name: /^Activas/ }).click();
    await expect(page.getByRole("heading", { name: "No hay negocios en este estado." })).toBeVisible();
    await revisar(page, "admin-negocios-filtro-vacio");
  });

  await test.step("búsqueda sin resultados y 'Borrar búsqueda'", async () => {
    const buscador = page.getByRole("searchbox", { name: "Buscar por nombre o dirección de la página" });
    await buscador.fill(`zz${m}zz`);
    await buscador.press("Enter");
    await expect(page.getByRole("heading", { name: `No encontramos negocios con «zz${m}zz».` })).toBeVisible();
    await revisar(page, "admin-negocios-sin-resultados");
    await capturar(page, "admin-negocios-sin-resultados", info);
    await page.getByRole("button", { name: "Borrar búsqueda" }).click();
    await expect(page).toHaveURL(/\/admin\/negocios\?estado=activa&orden=nuevos$/);
    await expect(buscador).toHaveValue("");
  });

  await test.step("error de carga: mensaje y Reintentar, nunca una lista vacía", async () => {
    await page.route("**/api/v1/admin/businesses?**", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto(`/admin/negocios?q=${m}`);
    await expect(page.getByRole("alert").filter({ hasText: "No pudimos cargar los negocios." })).toBeVisible();
    await expect(tarjetas(page, info)).toHaveCount(0);
    await revisar(page, "admin-negocios-error");
    await capturar(page, "admin-negocios-error", info);
    await page.unroute("**/api/v1/admin/businesses?**");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText("27 negocios · página 1 de 2")).toBeVisible();
  });

  await test.step("página que ya no existe: muestra la última (E9-11)", async () => {
    await page.goto(`/admin/negocios?q=${m}&pagina=9`);
    await expect(page.getByText("27 negocios · página 2 de 2")).toBeVisible();
    await expect(page).toHaveURL(/pagina=2/);
  });

  await test.step("al volver desde el detalle se conservan búsqueda, filtro, orden y página", async () => {
    await page.goto(`/admin/negocios?q=${m}&orden=nombre&pagina=2`);
    await esperarListado(page);
    const elegido = (await nombresVisibles(page, info))[0]!;
    await (esMovil(info) ? page.locator(".tarjeta-negocio").first() : page.locator(".enlace-fila").first()).click();
    await expect(page).toHaveURL(/\/admin\/negocios\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: elegido, level: 1 })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Negocios" })).toHaveAttribute("aria-current", "true");
    await page.locator("a.volver").click();
    await expect(page).toHaveURL(new RegExp(`/admin/negocios\\?q=${m}&orden=nombre&pagina=2$`));
    await expect(page.getByText("27 negocios · página 2 de 2")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Ordenar por" })).toHaveValue("nombre");
    await expect(page.getByRole("searchbox", { name: "Buscar por nombre o dirección de la página" })).toHaveValue(m);
    await (esMovil(info) ? page.locator(".tarjeta-negocio").first() : page.locator(".enlace-fila").first()).click();
    await expect(page.getByRole("heading", { name: elegido, level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/negocios\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("region", { name: "Suscripción" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`pagina=2`));
    await expect(page.getByText("27 negocios · página 2 de 2")).toBeVisible();
  });
});

test("detalle, extender (con 409), suspender, reactivar y auditoría, con la página pública y el panel del dueño", async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  const admin = await superAdmin(browser, baseURL!, info);
  const n = await armarNegocio(browser, baseURL!, info);
  const page = admin.page;
  const publico = await persona(browser, baseURL!, "e9-publico", info);
  const api = `/api/v1/admin/businesses/${n.id}`;
  const inicial = (await admin.get(api)).json;
  const finPrueba = inicial.subscription.currentEnd as string;

  await test.step("antes: la página pública toma reservas", async () => {
    await publico.page.goto(`/${n.slug}`);
    await expect(publico.page.getByRole("link", { name: "Reservar este horario" })).toBeVisible();
  });

  await test.step("detalle: bloques, 'Sin cargar' e historial vacío", async () => {
    await page.goto(`/admin/negocios/${n.id}`);
    await expect(page.getByRole("heading", { name: n.nombre, level: 1 })).toBeVisible();
    await expect(page).toHaveTitle("Negocios · BENi");
    const titulos = page.locator(".bloque-admin > h2");
    await expect(titulos).toHaveText(["Suscripción", "Actividad", "Negocio", "Dueño", "Historial"]);
    const suscripcion = page.getByRole("region", { name: "Suscripción" });
    await expect(suscripcion).toContainText("En prueba");
    await expect(suscripcion).toContainText("Plan único");
    await expect(suscripcion).toContainText("Quedan 30 días");
    await expect(suscripcion).toContainText(ddmm(finPrueba));
    const actividad = page.getByRole("region", { name: "Actividad" });
    await expect(actividad).toContainText("Profesionales activos: 2");
    await expect(actividad).toContainText("Turnos en los últimos 30 días: 0");
    await expect(actividad).toContainText("Último turno cargado:");
    const negocio = page.getByRole("region", { name: "Negocio" });
    await expect(negocio).toContainText("Peluquería");
    await expect(negocio).toContainText("11 4555-1234");
    await expect(negocio.getByText("Sin cargar")).toHaveCount(3);
    await expect(negocio.getByRole("link", { name: `/${n.slug}` })).toHaveAttribute("href", `/${n.slug}`);
    await expect(page.getByRole("region", { name: "Dueño" })).toContainText(n.dueno.email.toLowerCase());
    await expect(page.getByText("Todavía no hiciste cambios en este negocio.")).toBeVisible();
    await expect(page.getByText(`Clienta ${marca(info)}`)).toHaveCount(0);
    await expect(page.getByText("11 4999-0001")).toHaveCount(0);
    await revisar(page, "admin-negocio-detalle");
    await capturar(page, "admin-negocio-detalle", info);
  });

  await test.step("extender: Escape devuelve el foco; validaciones; vista previa del servidor", async () => {
    const boton = page.getByRole("button", { name: "Extender gratis" });
    await boton.click();
    const dialogo = page.getByRole("dialog", { name: "Extender gratis" });
    await expect(dialogo).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogo).toHaveCount(0);
    await expect(boton).toBeFocused();

    await boton.click();
    await expect(dialogo.getByRole("radio", { name: "Sumar días" })).toBeChecked();
    await dialogo.getByRole("textbox", { name: "Días" }).fill("0");
    await expect(dialogo.getByText("Ingresá un número entero de 1 a 365.")).toBeVisible();
    await dialogo.getByRole("textbox", { name: "Días" }).fill("1,5");
    await expect(dialogo.getByText("Ingresá un número entero de 1 a 365.")).toBeVisible();
    await dialogo.getByRole("radio", { name: "Elegir fecha" }).check({ force: true });
    await dialogo.getByLabel("Fecha nueva", { exact: true }).fill(finPrueba);
    await expect(dialogo.getByText(`Elegí una fecha posterior al ${ddmm(finPrueba)}.`)).toBeVisible();
    await revisar(page, "admin-negocio-extender-error");
    await dialogo.getByRole("radio", { name: "Sumar meses" }).check({ force: true });
    await dialogo.getByRole("textbox", { name: "Meses" }).fill("1");
    const previaMes = (await admin.get(`${api}/extension-preview?mode=months&value=1`)).json;
    await expect(dialogo.getByText(`Va a pasar de ${ddmm(finPrueba)} a ${ddmm(previaMes.newEnd)} (Quedan ${previaMes.newDaysLeft} días).`)).toBeVisible();
    await dialogo.getByRole("radio", { name: "Sumar días" }).check({ force: true });
    await dialogo.getByRole("textbox", { name: "Días" }).fill("5");
    const previa = (await admin.get(`${api}/extension-preview?mode=days&value=5`)).json;
    await expect(dialogo.getByText(`Va a pasar de ${ddmm(finPrueba)} a ${ddmm(previa.newEnd)} (Quedan ${previa.newDaysLeft} días).`)).toBeVisible();
    await dialogo.getByRole("button", { name: "Extender", exact: true }).click();
    await expect(dialogo.getByText("Escribí el motivo (5 caracteres o más).")).toBeVisible();
    await expect(dialogo.getByLabel("Motivo")).toBeFocused();
    await dialogo.getByLabel("Motivo").fill("Le regalo cinco días por la mudanza");
    await expect(dialogo.getByText("Solo lo ves vos.")).toBeVisible();
    await revisar(page, "admin-negocio-extender");
    await capturar(page, "admin-negocio-extender", info);

    const otraPestana = await admin.post(`${api}/extend`, {
      mode: "days",
      value: 1,
      reason: "Desde otra pestaña",
      expectedCurrentEnd: finPrueba,
      expectedNewEnd: (await admin.get(`${api}/extension-preview?mode=days&value=1`)).json.newEnd,
    });
    expect(otraPestana.status, JSON.stringify(otraPestana.json)).toBe(200);
    const nuevaBase = otraPestana.json.currentEnd as string;

    await dialogo.getByRole("button", { name: "Extender", exact: true }).click();
    await expect(dialogo.getByRole("alert").filter({ hasText: "Las fechas cambiaron. Revisá y confirmá de nuevo." })).toBeVisible();
    const previa2 = (await admin.get(`${api}/extension-preview?mode=days&value=5`)).json;
    await expect(dialogo.getByText(`Va a pasar de ${ddmm(nuevaBase)} a ${ddmm(previa2.newEnd)} (Quedan ${previa2.newDaysLeft} días).`)).toBeVisible();
    await revisar(page, "admin-negocio-extender-409");
    await capturar(page, "admin-negocio-extender-409", info);
    await dialogo.getByRole("button", { name: "Extender", exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: `Listo: ahora vence el ${ddmm(previa2.newEnd)}.` })).toBeVisible();
    await expect(boton).toBeFocused();
    await expect(page.getByRole("region", { name: "Suscripción" })).toContainText(ddmm(previa2.newEnd));
    const historial = page.getByRole("list", { name: "Historial" }).getByRole("listitem");
    await expect(historial).toHaveCount(2);
    await expect(historial.first()).toContainText("Extendió el vencimiento");
    await expect(historial.first()).toContainText("Motivo: Le regalo cinco días por la mudanza");
    await expect(historial.first()).toContainText(`vence el ${ddmm(nuevaBase)}`);
    await expect(historial.first()).toContainText(`vence el ${ddmm(previa2.newEnd)}`);
  });

  await test.step("suspender: efectos, Volver no cambia nada, motivo obligatorio", async () => {
    const boton = page.getByRole("button", { name: "Suspender", exact: true });
    await boton.click();
    const dialogo = page.getByRole("dialog", { name: `Suspender ${n.nombre}` });
    await expect(dialogo.getByRole("listitem")).toHaveText([
      `La página de ${n.nombre} sigue visible, pero no toma reservas nuevas.`,
      "El dueño y su equipo pueden ver el panel, pero no hacer cambios.",
      "Los turnos ya reservados siguen en pie (1 confirmados de hoy en adelante) y salen sus recordatorios.",
      "Los clientes pueden cancelar con su link, pero no cambiar el horario.",
      "El dueño no va a poder crear otro negocio.",
      "No le mandamos ningún aviso por email.",
    ]);
    await dialogo.getByRole("button", { name: "Volver" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(boton).toBeFocused();
    expect((await admin.get(api)).json.subscription.state).toBe("prueba");

    await boton.click();
    await dialogo.getByRole("button", { name: "Suspender negocio" }).click();
    await expect(dialogo.getByText("Escribí el motivo (5 caracteres o más).")).toBeVisible();
    await revisar(page, "admin-negocio-suspender-error");
    await dialogo.getByLabel("Motivo").fill("Motivo-privado-de-prueba no pagó el alquiler");
    await revisar(page, "admin-negocio-suspender");
    await capturar(page, "admin-negocio-suspender", info);
    await dialogo.getByRole("button", { name: "Suspender negocio" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: `Listo: ${n.nombre} quedó suspendido.` })).toBeVisible();
    await expect(page.getByRole("region", { name: "Suscripción" }).getByText("Suspendida")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reactivar", exact: true })).toBeFocused();
    await revisar(page, "admin-negocio-suspendido");
    await capturar(page, "admin-negocio-suspendido", info);
  });

  await test.step("suspendido: la página pública no toma reservas y el panel queda en solo lectura", async () => {
    await publico.page.goto(`/${n.slug}`);
    await expect(publico.page.getByRole("heading", { name: n.nombre, level: 1 })).toBeVisible();
    await expect(publico.page.getByText("Los turnos online no están disponibles")).toBeVisible();
    await expect(publico.page.getByRole("link", { name: /^Reservar/ })).toHaveCount(0);
    await expect(publico.page.getByText(/suspend/i)).toHaveCount(0);
    await expect(publico.page.getByText("Motivo-privado-de-prueba")).toHaveCount(0);
    for (const quien of [n.dueno, n.pro]) {
      await quien.page.goto("/panel/agenda");
      await expect(quien.page.getByText(/Tu negocio está suspendido: podés ver/)).toBeVisible();
      await expect(quien.page.getByText("Motivo-privado-de-prueba")).toHaveCount(0);
      await expect(quien.page.getByText(/Quedan \d+ días|período de prueba/)).toHaveCount(0);
    }
  });

  await test.step("extender un suspendido avisa que sigue suspendido", async () => {
    await page.getByRole("button", { name: "Extender gratis" }).click();
    const dialogo = page.getByRole("dialog", { name: "Extender gratis" });
    await expect(dialogo.getByText("Sigue suspendido: extender no lo reactiva.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogo).toHaveCount(0);
  });

  await test.step("reactivar: texto con el estado por fechas, motivo opcional", async () => {
    const det = (await admin.get(api)).json;
    const boton = page.getByRole("button", { name: "Reactivar", exact: true });
    await boton.click();
    const dialogo = page.getByRole("dialog", { name: `Reactivar ${n.nombre}` });
    await expect(dialogo).toContainText(
      `${n.nombre} vuelve a tomar reservas y el panel vuelve a la normalidad. Estado: En prueba, quedan ${det.subscription.daysLeft} días.`,
    );
    await revisar(page, "admin-negocio-reactivar");
    await capturar(page, "admin-negocio-reactivar", info);
    await dialogo.getByRole("button", { name: "Reactivar negocio" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: `Listo: ${n.nombre} vuelve a tomar reservas.` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Suspender", exact: true })).toBeFocused();
    await expect(page.getByRole("region", { name: "Suscripción" }).getByText("En prueba")).toBeVisible();
    await publico.page.goto(`/${n.slug}`);
    await expect(publico.page.getByRole("link", { name: "Reservar este horario" })).toBeVisible();
    await expect(publico.page.getByText("Los turnos online no están disponibles")).toHaveCount(0);
    await n.dueno.page.goto("/panel/agenda");
    await expect(n.dueno.page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(n.dueno.page.getByText(/Tu negocio está suspendido/)).toHaveCount(0);
    const historial = page.getByRole("list", { name: "Historial" }).getByRole("listitem");
    await expect(historial).toHaveText([/Reactivó un negocio/, /Suspendió un negocio/, /Extendió el vencimiento/, /Extendió el vencimiento/]);
    await expect(historial.nth(1)).toContainText("Motivo: Motivo-privado-de-prueba no pagó el alquiler");
  });

  await test.step("auditoría desde 'Ver en auditoría': filtros combinables, fechas y tipo desconocido", async () => {
    await sql`insert into admin_audit_log (actor_user_id, action, business_id, target_table, target_id, before, after)
      values (${admin.userId}, 'algo.nuevo', ${n.id}, 'business', ${n.id}, null, '{"secreto":"no-se-muestra"}'::jsonb)`;
    expect((await n.dueno.get("/api/v1/admin/businesses")).status).toBe(404);
    await page.getByRole("link", { name: "Ver en auditoría" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/auditoria\\?negocio=${n.id}$`));
    await expect(page.getByRole("heading", { name: "Auditoría", level: 1 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Negocio" })).toHaveValue(n.id);
    const items = page.getByRole("list", { name: "Movimientos" }).getByRole("listitem");
    await expect(items).toHaveCount(5);
    await expect(items.first()).toContainText("Otra acción");
    await expect(items.first()).not.toContainText("no-se-muestra");
    await expect(items.nth(1)).toContainText("Reactivó un negocio");
    await expect(items.nth(2)).toContainText("Suspendió un negocio");
    await expect(items.nth(2)).toContainText("En prueba");
    await expect(items.nth(2)).toContainText("Suspendida");
    await expect(items.nth(3)).toContainText("Extendió el vencimiento");
    await expect(items.first()).toContainText(n.nombre);
    await expect(page.getByText("5 movimientos · página 1 de 1")).toBeVisible();
    await revisar(page, "admin-auditoria-negocio");
    await capturar(page, "admin-auditoria-negocio", info);

    await page.getByRole("combobox", { name: "Tipo" }).selectOption("negocios");
    await expect(page).toHaveURL(/tipo=negocios/);
    await expect(items).toHaveCount(4);
    await page.getByLabel("Desde").fill(diaAR(0));
    await page.getByLabel("Hasta").fill(diaAR(0));
    await expect(page).toHaveURL(new RegExp(`desde=${diaAR(0)}&hasta=${diaAR(0)}`));
    await expect(items).toHaveCount(4);
    await page.getByLabel("Desde").fill(diaAR(1));
    await expect(page.getByText("Revisá las fechas.")).toBeVisible();
    await expect(page.getByLabel("Hasta")).toHaveAttribute("aria-invalid", "true");
    await revisar(page, "admin-auditoria-fechas");
    await page.getByLabel("Desde").fill("2001-01-01");
    await page.getByLabel("Hasta").fill("2001-01-31");
    await expect(page.getByRole("heading", { name: "No hay movimientos con esos filtros." })).toBeVisible();
    await revisar(page, "admin-auditoria-vacia");
    await capturar(page, "admin-auditoria-vacia", info);
    await page.getByRole("button", { name: "Borrar filtros" }).last().click();
    await expect(page).toHaveURL(/\/admin\/auditoria$/);

    await page.getByRole("combobox", { name: "Tipo" }).selectOption("denegados");
    await expect(page.getByText("Si hay muchos intentos seguidos, no se anotan todos.")).toBeVisible();
    await expect(items.first()).toContainText("Intento denegado");
    await expect(items.first()).toContainText(/GET \/api\/v1\/admin\//);
    await revisar(page, "admin-auditoria-denegados");
    await capturar(page, "admin-auditoria-denegados", info);

    await page.getByRole("combobox", { name: "Tipo" }).selectOption("todos");
    await expect(page).toHaveURL(/\/admin\/auditoria$/);
    await expect(items.first()).toBeVisible();
    await revisar(page, "admin-auditoria");
    await capturar(page, "admin-auditoria", info);
  });

  await test.step("error de la auditoría: mensaje y Reintentar", async () => {
    await page.route("**/api/v1/admin/audit?**", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto("/admin/auditoria?tipo=negocios");
    await expect(page.getByRole("alert").filter({ hasText: "No pudimos cargar la auditoría." })).toBeVisible();
    await page.unroute("**/api/v1/admin/audit?**");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("list", { name: "Movimientos" })).toBeVisible();
  });

  await test.step("negocio inexistente o dirección mal escrita", async () => {
    for (const id of [randomUUID(), "no-es-un-id"]) {
      await page.goto(`/admin/negocios/${id}`);
      await expect(page.getByRole("heading", { name: "No encontramos ese negocio.", level: 1 })).toBeVisible();
      await expect(page.getByRole("link", { name: "Ver todos los negocios" })).toHaveAttribute("href", "/admin/negocios");
    }
    await revisar(page, "admin-negocio-inexistente");
  });

  if (esMovil(info)) await test.step("a 360 px: sin scroll horizontal en negocios, detalle y auditoría (spec 7.3)", async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const ruta of [`/admin/negocios?q=${marca(info)}`, `/admin/negocios/${n.id}`, `/admin/auditoria?negocio=${n.id}`]) {
      await page.goto(ruta);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("[role=status] .esqueleto, [aria-busy=true]").filter({ visible: true })).toHaveCount(0);
      await sinDesborde(page, `${ruta} a 360`);
      await objetivos44(page, `${ruta} a 360`);
    }
    await page.goto(`/admin/negocios/${n.id}`);
    await page.getByRole("button", { name: "Extender gratis" }).click();
    await sinDesborde(page, "extender a 360");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 375, height: 812 });
  });

  await test.step("permisos de pantalla: dueño y profesional ven el 404 general", async () => {
    for (const quien of [n.dueno, n.pro]) {
      for (const ruta of ["/admin/negocios", `/admin/negocios/${n.id}`, "/admin/auditoria"]) {
        await quien.page.goto(ruta);
        await expect(quien.page.getByRole("heading", { name: NO_ENCONTRADO, level: 1 })).toBeVisible();
        await expect(quien.page.getByText(n.nombre)).toHaveCount(0);
        await expect(quien.page.getByRole("navigation", { name: "Secciones" })).toHaveCount(0);
      }
    }
    const anonimo = publico.page;
    await anonimo.goto("/admin/negocios");
    await expect(anonimo).toHaveURL(/\/ingresar\?siguiente=%2Fadmin%2Fnegocios/);
  });
});
