import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import { Actor, ipFor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { createSuperAdmin, registerOwner } from "../support/owners";
import { nuevaPersona, objetivos44, revisarAxe, RUN, sinDesborde } from "./ayuda";

/**
 * Revisión v1, fase 1 (Frontend): campanita del dueño (§A y "A bis"), auditoría redactada (DIR-14) y
 * plural de Suspender (§C), en celular (375) y escritorio (1280), con axe y teclado. Los avisos de volumen
 * se escriben en la base por id (con `source_key` propio de la corrida); el resto sale de los hechos reales
 * (reserva web, invitación aceptada, suspensión del super-admin). Con CAPTURAS=1 guarda campanita-* en
 * docs/design/capturas-app/. Con DEMO_EMAIL y DEMO_CLAVE (negocio de `npm run demo:avisos`) captura la lista
 * con los ocho tipos.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");
const ZONA = "America/Argentina/Buenos_Aires";
const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
const diaAR = (offset = 0) => diaFmt.format(new Date(Date.now() + offset * 86_400_000));
const iso = (dia: string, hora: string) => `${dia}T${hora}:00-03:00`;
const SOPORTE = "soporte-fe@example.com";
const telefono = () => {
  const numero = String(Date.now() % 10_000_000).padStart(7, "0");
  return `11 6${numero.slice(0, 3)}-${numero.slice(3)}`;
};

const tracker = new Tracker();
const actores: Actor[] = [];
const archivos: string[] = [];
const pedidos: string[] = [];
let sql: Sql;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  for (const id of pedidos) {
    await sql`delete from access_request where id = ${id}`;
    await sql`select redact_access_request_audit(${id})`;
  }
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
const marca = (info: TestInfo) => `cp${RUN}${sufijo(info)}`;

async function persona(browser: Browser, baseURL: string, label: string, info: TestInfo) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  await actor.page.goto("/");
  return actor;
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

const campana = (page: Page) => page.getByRole("button", { name: /^Avisos/ });
const panelAvisos = (page: Page) => page.getByRole("dialog", { name: "Avisos" });
const contador = (page: Page) => page.locator(".campana [data-contador]");

async function abrir(page: Page) {
  await campana(page).click();
  const d = panelAvisos(page);
  await expect(d).toBeVisible();
  await expect(d.locator("[role=status] .esqueleto")).toHaveCount(0);
  return d;
}

async function revisar(page: Page, nombre: string) {
  await expect(page.locator("[role=status] .esqueleto, [aria-busy=true]").filter({ visible: true })).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  await objetivos44(page, nombre);
}

interface Negocio {
  id: string;
  slug: string;
  nombre: string;
  dueno: Actor;
  servicio: string;
  propio: string;
  otra: string;
}

let n: Negocio;
let turnoWeb: { id: string; dia: string; cliente: string };

async function armarNegocio(browser: Browser, baseURL: string, info: TestInfo): Promise<Negocio> {
  const m = marca(info);
  const dueno = await persona(browser, baseURL, "cp-dueno", info);
  await registerOwner(sql, dueno, tracker, `Dueña ${m}`);
  const slug = `${m}-avisos`;
  const nombre = `Barbería Lumbre ${m}`;
  const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug, category: "barberia", phone: "11 4555-1234" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  expect((await dueno.patch("/api/v1/panel/business", { minAdvanceMin: 0, maxAdvanceDays: 60 })).status).toBe(200);
  const propio = (await dueno.get("/api/v1/panel/professionals")).json[0] as { id: string };
  const otra = await dueno.post("/api/v1/panel/professionals", { displayName: "Celia Ríos" });
  expect(otra.status).toBe(201);
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "19:00" }));
  for (const id of [propio.id, otra.json.id]) expect((await dueno.put(`/api/v1/panel/professionals/${id}/schedule`, { weekly })).status).toBe(200);
  const s = await dueno.post("/api/v1/panel/services", { name: "Corte y barba", durationMin: 30, priceCents: 900_000, professionalIds: [propio.id, otra.json.id] });
  expect(s.status).toBe(201);
  return { id: b.json.id, slug, nombre, dueno, servicio: s.json.id, propio: propio.id, otra: otra.json.id };
}

/** Avisos escritos en la base, con `source_key` de la corrida (la UNIQUE no choca con los reales). */
async function sembrarAvisos(filas: { kind: string; cuando: Date; appointmentId?: string | null }[]) {
  for (const f of filas) {
    await sql`
      insert into owner_notification (business_id, kind, data, source_key, created_at, appointment_id)
      values (${n.id}, ${f.kind}, '{}'::jsonb, ${`e2e:${randomUUID()}`}, ${f.cuando}, ${f.appointmentId ?? null})`;
  }
}

const haceSegundos = (s: number) => new Date(Date.now() - s * 1000);
const mediodia = (offset: number, minutos = 0) => new Date(Date.parse(`${diaAR(offset)}T12:00:00-03:00`) - minutos * 60_000);

test("vacío, alta de profesional, reserva web: contador que se actualiza solo, tocar lleva al destino y el profesional no ve la campana", async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  n = await armarNegocio(browser, baseURL!, info);
  const page = n.dueno.page;
  await page.clock.install();

  await test.step("sin avisos: campana sin contador y 'No tenés avisos.'", async () => {
    await page.goto("/panel/agenda");
    await expect(campana(page)).toHaveAccessibleName("Avisos");
    await expect(contador(page)).toHaveCount(0);
    const d = await abrir(page);
    await expect(d.getByRole("heading", { name: "No tenés avisos." })).toBeVisible();
    await expect(d.getByRole("button", { name: "Marcar todo como leído" })).toHaveCount(0);
    await revisar(page, "campanita-vacia");
    await capturar(page, "campanita-vacia", info);
    await page.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
    await expect(campana(page)).toBeFocused();
  });

  const pro = await persona(browser, baseURL!, "cp-pro", info);
  await test.step("la profesional acepta la invitación: aparece sin recargar a los 60 s", async () => {
    await registerOwner(sql, pro, tracker, "Celia Ríos");
    expect((await n.dueno.post(`/api/v1/panel/professionals/${n.otra}/invite`, { email: pro.email })).status).toBe(201);
    const mail = await waitForMessage(pro.email, "Te invitaron");
    archivos.push(mail.file);
    expect((await pro.post(`/api/v1/invitations/${linkIn(mail).split("/").at(-1)}/accept`)).status).toBe(200);
    expect((await pro.put("/api/v1/panel/active-business", { businessId: n.id })).status).toBe(200);
    await expect(campana(page)).toHaveAccessibleName("Avisos");
    await page.clock.fastForward("01:01");
    await expect(campana(page)).toHaveAccessibleName("Avisos, 1 sin leer");
    await expect(contador(page)).toHaveText("1");
  });

  await test.step("reserva por la página pública", async () => {
    const cliente = await persona(browser, baseURL!, "cp-cliente", info);
    const dia = diaAR(4);
    const nombre = `Elena Paz ${marca(info)}`;
    await cliente.page.goto(`/${n.slug}`);
    const r = await cliente.post(`/api/v1/public/${n.slug}/appointments`, {
      serviceId: n.servicio,
      professionalId: n.propio,
      startsAt: iso(dia, "11:00"),
      client: { name: nombre, phone: telefono(), email: null },
      comment: null,
      acceptPrivacy: true,
      website: "",
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    turnoWeb = { id: r.json.appointmentId as string, dia, cliente: nombre };
    await page.clock.fastForward("01:01");
    await expect(campana(page)).toHaveAccessibleName("Avisos, 2 sin leer");
  });

  await test.step("la lista: tipo, texto, hora y marca de no leído", async () => {
    const d = await abrir(page);
    await expect(d.getByRole("heading", { name: "Hoy", level: 3 })).toBeVisible();
    const reserva = d.locator("li[data-aviso=turno_reservado]");
    await expect(reserva).toContainText("Reserva nueva");
    await expect(reserva).toContainText(`${turnoWeb.cliente} reservó Corte y barba con`);
    await expect(reserva).toContainText("a las 11:00.");
    await expect(reserva.getByRole("link")).toHaveAccessibleName(/, sin leer$/);
    const alta = d.locator("li[data-aviso=profesional_se_unio]");
    await expect(alta).toContainText("Celia Ríos aceptó la invitación y ya es parte de tu equipo.");
    await revisar(page, "campanita-lista");
  });

  await test.step("tocar la reserva la marca leída y abre el turno en su día", async () => {
    await panelAvisos(page).locator("li[data-aviso=turno_reservado]").getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/panel/agenda\\?dia=${turnoWeb.dia}&turno=${turnoWeb.id}$`));
    await expect(page.getByRole("dialog", { name: turnoWeb.cliente })).toBeVisible();
    await expect(campana(page)).toHaveAccessibleName("Avisos, 1 sin leer");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: turnoWeb.cliente })).toHaveCount(0);
  });

  await test.step("tocar el alta lleva a Equipo", async () => {
    const d = await abrir(page);
    await expect(d.locator("li[data-aviso=turno_reservado] .aviso-item__punto")).toHaveCount(0);
    await d.locator("li[data-aviso=profesional_se_unio]").getByRole("link").click();
    await expect(page).toHaveURL(/\/panel\/equipo$/);
    await expect(page.getByRole("heading", { name: "Equipo", level: 1 })).toBeVisible();
    await expect(campana(page)).toHaveAccessibleName("Avisos");
    await expect(contador(page)).toHaveCount(0);
    await page.reload();
    await expect(campana(page)).toHaveAccessibleName("Avisos");
  });

  await test.step("la profesional no ve la campana y la API le responde 403", async () => {
    await pro.page.goto("/panel/agenda");
    await expect(pro.page.getByRole("heading", { name: "Mi agenda" })).toBeAttached();
    await expect(campana(pro.page)).toHaveCount(0);
    expect((await pro.get("/api/v1/panel/notifications")).status).toBe(403);
  });
});

test("email que no salió: lleva a la sección de emails del turno", async () => {
  const page = n.dueno.page;
  await sembrarAvisos([{ kind: "email_no_enviado", cuando: haceSegundos(1), appointmentId: turnoWeb.id }]);
  await page.goto("/panel/clientes");
  const d = await abrir(page);
  const item = d.locator("li[data-aviso=email_no_enviado]");
  await expect(item).toContainText("Email sin enviar");
  await expect(item).toContainText(`No pudimos mandarle el email a ${turnoWeb.cliente}`);
  await item.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`dia=${turnoWeb.dia}&turno=${turnoWeb.id}&seccion=emails$`));
  const detalle = page.getByRole("dialog", { name: turnoWeb.cliente });
  await expect(detalle.getByRole("heading", { name: "Emails al cliente" })).toBeFocused();
  await expect(campana(page)).toHaveAccessibleName("Avisos");
  await page.keyboard.press("Escape");
});

test("muchos avisos: 9+, resumen, días, Ver más, cursor vencido, teclado, marcar uno y marcar todo", async ({ baseURL }, info) => {
  void baseURL;
  test.setTimeout(180_000);
  const page = n.dueno.page;
  await sembrarAvisos([
    ...Array.from({ length: 14 }, (_, i) => ({ kind: "turno_reservado", cuando: haceSegundos(i + 1), appointmentId: turnoWeb.id })),
    ...Array.from({ length: 8 }, (_, i) => ({ kind: "turno_reservado", cuando: mediodia(-1, i), appointmentId: turnoWeb.id })),
    { kind: "turno_cancelado_cliente", cuando: mediodia(-1, 30), appointmentId: turnoWeb.id },
    { kind: "turno_reprogramado_cliente", cuando: mediodia(-1, 40), appointmentId: turnoWeb.id },
    { kind: "email_no_enviado", cuando: mediodia(-3), appointmentId: null },
  ]);
  await page.goto("/panel/agenda");

  await test.step("contador 9+ con la cantidad real en el nombre", async () => {
    await expect(campana(page)).toHaveAccessibleName("Avisos, 25 sin leer");
    await expect(contador(page)).toHaveText("9+");
    await capturar(page, "campanita-contador", info);
  });

  await test.step("teclado: Enter abre con el foco en el título, Tab recorre y Escape vuelve a la campana", async () => {
    await campana(page).focus();
    await page.keyboard.press("Enter");
    const d = panelAvisos(page);
    await expect(d).toBeVisible();
    await expect(d.getByRole("heading", { name: "Avisos", level: 2 })).toBeFocused();
    await expect(d.locator("li.aviso-item").first()).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(d.getByRole("button", { name: "Marcar todo como leído" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(d.getByRole("button", { name: "Cerrar avisos" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(d.locator(".aviso-item__accion").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
    await expect(campana(page)).toBeFocused();
  });

  await test.step("resumen por tipo, agrupado por día y de a 20", async () => {
    const d = await abrir(page);
    const resumen = d.getByRole("region", { name: "25 sin leer" });
    await expect(resumen.getByRole("listitem")).toHaveText(["1 email sin enviar", "1 cancelación", "1 cambio de horario", "22 reservas nuevas"]);
    await expect(d.getByRole("heading", { level: 3, name: "Hoy" })).toBeVisible();
    await expect(d.getByRole("heading", { level: 3, name: "Ayer" })).toBeVisible();
    await expect(d.locator("li.aviso-item")).toHaveCount(20);
    await revisar(page, "campanita-resumen");
    await capturar(page, "campanita-resumen", info);
    await d.getByRole("button", { name: "Ver más" }).click();
    await expect(d.locator("li.aviso-item")).toHaveCount(28);
    await expect(d.getByRole("button", { name: "Ver más" })).toHaveCount(0);
    await expect(d.locator("li[data-aviso=email_no_enviado]").last()).toContainText("El turno ya no está en la agenda.");
    await expect(d.locator("li[data-aviso=email_no_enviado]").last().getByRole("link")).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  await test.step("si el cursor ya no existe (404), vuelve a pedir desde el principio", async () => {
    const d = await abrir(page);
    let veces = 0;
    await page.route("**/api/v1/panel/notifications?before=*", (route) => {
      veces += 1;
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "NOT_FOUND", message: "" } }) });
    });
    await d.getByRole("button", { name: "Ver más" }).click();
    await expect.poll(() => veces).toBe(1);
    await expect(d.locator("li.aviso-item")).toHaveCount(20);
    await expect(d.getByRole("alert")).toHaveCount(0);
    await page.unroute("**/api/v1/panel/notifications?before=*");
    await page.keyboard.press("Escape");
  });

  await test.step("marcar uno (sin destino) y marcar todo; queda guardado al recargar", async () => {
    const d = await abrir(page);
    await d.getByRole("button", { name: "Ver más" }).click();
    const sinTurno = d.locator("li[data-aviso=email_no_enviado]").last();
    await sinTurno.getByRole("button").click();
    await expect(sinTurno.getByRole("button")).toHaveCount(0);
    await expect(sinTurno.locator(".aviso-item__punto")).toHaveCount(0);
    await expect(campana(page)).toHaveAccessibleName("Avisos, 24 sin leer");
    const todo = page.waitForResponse((r) => r.url().endsWith("/api/v1/panel/notifications/read") && r.request().postData() === '{"all":true}');
    await d.getByRole("button", { name: "Marcar todo como leído" }).click();
    expect((await todo).status()).toBe(200);
    await expect(campana(page)).toHaveAccessibleName("Avisos");
    await expect(d.locator(".aviso-item__punto")).toHaveCount(0);
    await expect(d.getByRole("region", { name: /sin leer$/ })).toHaveCount(0);
    await expect(d.getByRole("button", { name: "Marcar todo como leído" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(campana(page)).toHaveAccessibleName("Avisos");
    await expect(contador(page)).toHaveCount(0);
  });
});

test("el super-admin suspende: el dueño ve el contador y el aviso, lo marca leído en solo lectura; reactivar avisa", async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const admin = await persona(browser, baseURL!, "cp-admin", info);
  await createSuperAdmin(sql, admin, tracker);
  const page = admin.page;
  const motivo = `Motivo-privado-${marca(info)}`;

  await test.step("Suspender: plural con 1 turno confirmado", async () => {
    await page.goto(`/admin/negocios/${n.id}`);
    await page.getByRole("button", { name: "Suspender", exact: true }).click();
    const dialogo = page.getByRole("dialog", { name: `Suspender ${n.nombre}` });
    await expect(dialogo.getByRole("listitem").nth(2)).toHaveText(
      "Los turnos ya reservados siguen en pie (1 confirmado de hoy en adelante) y salen sus recordatorios.",
    );
    await dialogo.getByLabel("Motivo").fill(motivo);
    await revisarAxe(page, "campanita-suspender-plural");
    await capturar(page, "campanita-suspender-plural", info);
    await dialogo.getByRole("button", { name: "Suspender negocio" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Listo: ${n.nombre} quedó suspendido.` })).toBeVisible();
  });

  const duena = n.dueno.page;
  await test.step("el dueño ve el contador y el aviso, con 'escribinos' y sin el motivo", async () => {
    await duena.goto("/panel/agenda");
    await expect(duena.getByText(/Tu negocio está suspendido: podés ver/)).toBeVisible();
    await expect(campana(duena)).toHaveAccessibleName("Avisos, 1 sin leer");
    await expect(contador(duena)).toHaveText("1");
    const d = await abrir(duena);
    const item = d.locator("li[data-aviso=negocio_suspendido]");
    await expect(item).toContainText("Negocio suspendido");
    await expect(item).toContainText("Tu negocio quedó suspendido. La página no toma reservas nuevas y el panel queda solo para ver.");
    await expect(item).toContainText("Si tenés dudas, escribinos.");
    await expect(item.getByRole("link", { name: "escribinos" })).toHaveAttribute("href", `mailto:${SOPORTE}`);
    await expect(d.getByText(motivo)).toHaveCount(0);
    await revisar(duena, "campanita-suspendido");
  });

  await test.step("suspendido: tocarlo lo marca leído y queda guardado", async () => {
    const d = panelAvisos(duena);
    const item = d.locator("li[data-aviso=negocio_suspendido]");
    const marcado = duena.waitForResponse((r) => r.url().endsWith("/api/v1/panel/notifications/read") && r.request().method() === "POST");
    await item.getByRole("button", { name: /marcar como leído/ }).click();
    const respuesta = await marcado;
    expect(respuesta.status()).toBe(200);
    expect(await respuesta.json()).toEqual({ unread: 0 });
    await expect(campana(duena)).toHaveAccessibleName("Avisos");
    await expect(item.getByRole("button")).toHaveCount(0);
    await duena.keyboard.press("Escape");
    await duena.reload();
    await expect(campana(duena)).toHaveAccessibleName("Avisos");
  });

  await test.step("reactivar: aviso 'Negocio activo'", async () => {
    expect((await admin.post(`/api/v1/admin/businesses/${n.id}/reactivate`, { reason: "" })).status).toBe(200);
    await duena.reload();
    await expect(campana(duena)).toHaveAccessibleName("Avisos, 1 sin leer");
    const d = await abrir(duena);
    await expect(d.locator("li[data-aviso=negocio_reactivado]")).toContainText(
      "Tu negocio volvió a estar activo: ya toma reservas y podés hacer cambios en el panel.",
    );
    await duena.keyboard.press("Escape");
  });
});

test("cambiar de negocio vuelve a pedir los avisos", async ({ baseURL }, info) => {
  void baseURL;
  const page = n.dueno.page;
  const otro = await n.dueno.post("/api/v1/panel/business", { name: `Segundo ${marca(info)}`, slug: `${marca(info)}-dos`, category: "unas", phone: "11 4555-9999" });
  expect(otro.status, JSON.stringify(otro.json)).toBe(201);
  tracker.businessIds.push(otro.json.id);
  await page.goto("/panel/elegir");
  await page.getByRole("button", { name: new RegExp(`Segundo ${marca(info)}`) }).click();
  await expect(page).toHaveURL(/\/panel/);
  await expect(campana(page)).toHaveAccessibleName("Avisos");
  const d = await abrir(page);
  await expect(d.getByRole("heading", { name: "No tenés avisos." })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/panel/elegir");
  await page.getByRole("button", { name: new RegExp(n.nombre) }).click();
  await expect(campana(page)).toHaveAccessibleName("Avisos, 1 sin leer");
});

test("auditoría: un pedido borrado por antigüedad se ve como 'Datos borrados por antigüedad'", async ({ browser, baseURL }, info) => {
  const admin = await persona(browser, baseURL!, "cp-audit", info);
  await createSuperAdmin(sql, admin, tracker);
  const email = `fe-redactado-${marca(info)}@example.com`;
  const motivoDescarte = `Descarte de prueba ${marca(info)}`;
  const [pedido] = await sql<{ id: string }[]>`
    insert into access_request (name, email, business_name, category) values ('Persona Redactada', ${email}, 'Negocio Redactado', 'barberia') returning id`;
  pedidos.push(pedido!.id);
  const descarte = await admin.post(`/api/v1/admin/access-requests/${pedido!.id}/discard`, { reason: motivoDescarte });
  expect(descarte.status, JSON.stringify(descarte.json)).toBe(204);
  await sql`delete from access_request where id = ${pedido!.id}`;
  const [{ redactados }] = await sql<{ redactados: number }[]>`select redact_access_request_audit(${pedido!.id}) as redactados`;
  expect(redactados).toBeGreaterThanOrEqual(1);

  const page = admin.page;
  await page.goto("/admin/auditoria?tipo=invitaciones");
  const fila = page.locator("li.movimiento").filter({ hasText: "Datos borrados por antigüedad" }).first();
  await expect(fila).toBeVisible();
  await expect(fila).toContainText("Descartó un pedido");
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByText(motivoDescarte)).toHaveCount(0);
  await revisar(page, "campanita-auditoria-redactada");
  await fila.scrollIntoViewIfNeeded();
  if (CAPTURAS) {
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    await sharp(png).png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 }).toFile(path.join(DIR, `campanita-auditoria-redactada-${ancho(info)}.png`));
  }
});

test("capturas: la lista con los ocho tipos (negocio de npm run demo:avisos)", async ({ browser, baseURL }, info) => {
  const email = process.env.DEMO_EMAIL;
  const clave = process.env.DEMO_CLAVE;
  test.skip(!CAPTURAS || !email || !clave, "Solo con CAPTURAS=1, DEMO_EMAIL y DEMO_CLAVE");
  const use = info.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: { width: ancho(info), height: 2400 },
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    locale: "es-AR",
    timezoneId: ZONA,
  });
  const page = await context.newPage();
  const demo = new Actor("demo", email!, context, page);
  demo.ip = ipFor(`demo-${info.project.name}`);
  await context.route("**/api/**", (route) => route.continue({ headers: { ...route.request().headers(), "x-real-ip": demo.ip } }));
  actores.push(demo);
  await page.goto("/");
  expect((await demo.signIn(clave)).status).toBe(200);
  await page.goto("/panel/agenda");
  const d = await abrir(page);
  for (const kind of ["turno_reservado", "turno_cancelado_cliente", "turno_reprogramado_cliente", "email_no_enviado", "profesional_se_unio", "negocio_suspendido", "negocio_reactivado", "prueba_extendida"]) {
    await expect(d.locator(`li[data-aviso=${kind}]`).first()).toBeVisible();
  }
  await revisarAxe(page, "campanita-8-tipos");
  await capturar(page, "campanita-8-tipos", info);
});
