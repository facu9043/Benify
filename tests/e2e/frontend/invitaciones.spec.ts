import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { createAccount, createSuperAdmin, E2E_PASSWORD, registerOwner, totpFromUri } from "../support/owners";
import {
  campos16,
  creadorDeInvitaciones,
  invitacionDeDueno,
  limpiarInvitaciones,
  nuevaPersona,
  objetivos44,
  revisarAxe,
  RUN,
  sinDesborde,
} from "./ayuda";

/**
 * Alta de dueños por invitación (docs/specs/invitaciones-duenos.md, HU-INV-01..16): pantallas de
 * Frontend en celular (375) y escritorio (1280), con axe, texto rojo sobre paper y objetivos de 44 px.
 * Con CAPTURAS=1 guarda inv-* en docs/design/capturas-app/.
 */
const CAPTURAS = process.env.CAPTURAS === "1";
const DIR = path.join(process.cwd(), "docs", "design", "capturas-app");

const LINK_INVALIDO = "Esta invitación venció o ya se usó.";

const tracker = new Tracker();
let sql: Sql;
const actores: Actor[] = [];
const emails: string[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const lower = emails.map((e) => e.toLowerCase());
  if (lower.length > 0) {
    const creados = await sql<{ id: string }[]>`select id from "user" where email in ${sql(lower)}`;
    for (const { id } of creados) if (!tracker.userIds.includes(id)) tracker.userIds.push(id);
  }
  if (tracker.userIds.length > 0) {
    const propios = await sql<{ business_id: string }[]>`
      select business_id from membership where user_id in ${sql(tracker.userIds)} and role = 'dueno'`;
    for (const { business_id } of propios) if (!tracker.businessIds.includes(business_id)) tracker.businessIds.push(business_id);
  }
  await limpiarInvitaciones(sql, tracker, emails);
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

const sufijo = (info: TestInfo) => (info.project.name.startsWith("movil") ? "m" : "d");
const ancho = (info: TestInfo) => info.project.use.viewport?.width ?? 0;

async function persona(browser: Parameters<typeof nuevaPersona>[0], baseURL: string, label: string, info: TestInfo) {
  const actor = await nuevaPersona(browser, baseURL, `${label}-${sufijo(info)}`, info);
  actores.push(actor);
  emails.push(actor.email);
  await actor.page.goto("/");
  return actor;
}

/** axe, texto rojo sobre paper, sin desborde, 44 px y (salvo `/ingresar` en escritorio) campos de 16 px. */
async function revisar(page: Page, nombre: string, opciones: { campos?: boolean } = {}) {
  await expect(page.locator("[role=status] .esqueleto")).toHaveCount(0);
  await revisarAxe(page, nombre);
  await sinDesborde(page, nombre);
  await objetivos44(page, nombre);
  if (opciones.campos !== false) await campos16(page, nombre);
}

async function capturar(page: Page, nombre: string, info: TestInfo) {
  if (!CAPTURAS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  await sharp(png)
    .png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 })
    .toFile(path.join(DIR, `${nombre}-${ancho(info)}.png`));
}

async function ingresar(page: Page, email: string, password = E2E_PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
}

async function pedidoDeAcceso(email: string, name: string, businessName: string, category = "barberia") {
  const [row] = await sql<{ id: string }[]>`
    insert into access_request (name, email, business_name, category) values (${name}, ${email.toLowerCase()}, ${businessName}, ${category})
    returning id`;
  return row!.id;
}

test("recorrido: solicitar acceso → el super-admin con 2FA invita → email → Continuar → crear la cuenta → alta del negocio", async ({ browser, baseURL }, info) => {
  const s = sufijo(info);
  const amigo = await persona(browser, baseURL!, "inv-amigo", info);
  const admin = await persona(browser, baseURL!, "inv-admin", info);
  const page = amigo.page;
  const p = admin.page;
  const negocio = `La Navaja ${s.toUpperCase()}`;

  await test.step("Solicitar acceso: sin contraseña, con la trampa fuera del foco y del lector", async () => {
    await page.goto("/registro");
    await expect(page.getByRole("heading", { name: "Solicitar acceso", level: 1 })).toBeVisible();
    await expect(page.getByText("BENi funciona por invitación.")).toBeVisible();
    await expect(page.locator("input[type=password]")).toHaveCount(0);
    await expect(page.locator(".trampa")).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator("input[name=website]")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByRole("textbox", { name: "No completes este campo" })).toHaveCount(0);
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).not.toBe("website");
    }
    await revisar(page, "inv-solicitar");
    await capturar(page, "inv-solicitar", info);

    await page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(page.getByText("Escribí tu nombre y apellido, de 2 a 80 caracteres.")).toBeVisible();
    await expect(page.getByText("Elegí un rubro.")).toBeVisible();
    await expect(page.getByLabel("Nombre y apellido")).toHaveAttribute("aria-invalid", "true");
    await revisar(page, "inv-solicitar-errores");

    await page.getByLabel("Nombre y apellido").fill("Amigo Barbero");
    await page.getByLabel("Email").fill(amigo.email);
    await page.getByLabel("Nombre del negocio").fill(negocio);
    await page.getByRole("radio", { name: "Barbería" }).check();
    await page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(page.getByText(`Recibimos tu pedido. Si te habilitamos, te va a llegar una invitación a ${amigo.email}.`)).toBeVisible();
    await expect(page.getByText("Usamos estos datos solo para responder tu pedido de acceso.")).toHaveCount(0);
    await revisar(page, "inv-solicitar-ok");
    await capturar(page, "inv-solicitar-ok", info);
    const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from "user" where email = ${amigo.email}`;
    expect(total).toBe(0);
  });

  const fila = p.locator(".fila-admin:visible", { hasText: amigo.email });
  await test.step("el super-admin ingresa con el código de 6 números y ve el pedido", async () => {
    const sa = await createSuperAdmin(sql, admin, tracker);
    await admin.context.clearCookies();
    await p.goto("/ingresar");
    await ingresar(p, admin.email);
    await expect(p.getByRole("heading", { name: "Verificación en dos pasos" })).toBeVisible();
    await revisar(p, "inv-ingresar-2fa", { campos: s === "m" });
    await capturar(p, "inv-ingresar-2fa", info);
    await p.getByLabel("Código de 6 números").fill("000000");
    await p.getByRole("button", { name: "Verificar" }).click();
    await expect(p.getByText("El código no es correcto. Revisalo y probá de nuevo.")).toBeVisible();
    await revisarAxe(p, "inv-ingresar-2fa-error");
    await p.waitForTimeout(10_500);
    await p.getByLabel("Código de 6 números").fill(totpFromUri(sa.totpURI));
    await p.getByRole("button", { name: "Verificar" }).click();
    await expect(p).toHaveURL(/\/admin$/);
    await expect(p.getByRole("heading", { name: "Pedidos de acceso", level: 1 })).toBeVisible();
    await expect(p.getByRole("button", { name: /^Nuevos \d+$/ })).toHaveAttribute("aria-pressed", "true");
    await expect(fila).toBeVisible();
    await expect(fila).toContainText("Amigo Barbero");
    await expect(fila).toContainText(negocio);
    await expect(fila).toContainText("Barbería");
    await expect(fila.locator("time")).toHaveCount(1);
    await revisar(p, "inv-admin-pedidos");
    await capturar(p, "inv-admin-pedidos", info);
  });

  await test.step("Invitar, con confirmación y datos que no se editan", async () => {
    await fila.getByRole("button", { name: /^Invitar/ }).click();
    const dialogo = p.getByRole("dialog", { name: "Invitar a BENi" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo).toContainText(amigo.email);
    await expect(dialogo).toContainText("Le llega un email para crear su cuenta. El link vence en 24 horas.");
    await expect(dialogo.locator("input")).toHaveCount(0);
    await revisar(p, "inv-admin-invitar");
    await capturar(p, "inv-admin-invitar", info);
    await p.keyboard.press("Escape");
    await expect(dialogo).toHaveCount(0);
    await expect(fila.getByRole("button", { name: /^Invitar/ })).toBeFocused();

    await fila.getByRole("button", { name: /^Invitar/ }).click();
    await p.getByRole("dialog", { name: "Invitar a BENi" }).getByRole("button", { name: "Enviar invitación" }).click();
    await expect(p.getByText(`Invitación enviada a ${amigo.email}.`)).toBeVisible();
    await expect(fila).toHaveCount(0);
    await p.getByRole("button", { name: /^Invitados/ }).click();
    const invitado = p.locator(".fila-admin:visible", { hasText: amigo.email });
    await expect(invitado).toContainText("Invitado el");
    await expect(invitado).toContainText("Pendiente");
    await revisar(p, "inv-admin-invitados");
    await capturar(p, "inv-admin-invitados", info);
  });

  let link!: URL;
  await test.step("el email llega a la bandeja local", async () => {
    const mail = await waitForMessage(amigo.email, "Te invitaron a BENi");
    tracker.files.push(mail.file);
    link = new URL(linkIn(mail));
    expect(link.pathname).toMatch(/^\/invitacion-negocio\/[A-Za-z0-9_-]{43}$/);
  });

  await test.step("abrir el link y tocar Continuar no lo gasta (D-60)", async () => {
    await page.goto(link.pathname);
    await expect(page.getByRole("heading", { name: "Te invitaron a BENi", level: 1 })).toBeVisible();
    await expect(page.getByText("Tocá Continuar para crear tu cuenta.")).toBeVisible();
    await revisar(page, "inv-link");
    await capturar(page, "inv-link", info);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeFocused();
    await page.reload();
    await expect(page.getByRole("button", { name: "Continuar" })).toBeVisible();
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Después vas a cargar los datos de tu negocio. Tenés 30 días de prueba gratis desde que lo crees.")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(amigo.email);
    await expect(page.getByLabel("Email")).toHaveAttribute("readonly", "");
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue("Amigo Barbero");
    await revisar(page, "inv-crear-cuenta");
    await capturar(page, "inv-crear-cuenta", info);
  });

  await test.step("crear la cuenta: las contraseñas tienen que coincidir", async () => {
    await page.getByLabel("Elegí una contraseña").fill(E2E_PASSWORD);
    await page.getByLabel("Repetí la contraseña").fill(`${E2E_PASSWORD}-otra`);
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page.getByText("Las contraseñas no coinciden.")).toBeVisible();
    await expect(page.getByLabel("Repetí la contraseña")).toHaveAttribute("aria-invalid", "true");
    await revisar(page, "inv-crear-cuenta-error");
    await page.getByLabel("Repetí la contraseña").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page).toHaveURL(/\/panel\/alta$/);
  });

  await test.step("alta del negocio con el nombre y el rubro del pedido (PA-4)", async () => {
    await expect(page.getByRole("heading", { name: "Contanos de tu negocio" })).toBeVisible();
    await expect(page.getByLabel("Nombre del negocio")).toHaveValue(negocio);
    await expect(page.getByRole("radio", { name: "Barbería" })).toBeChecked();
    const slug = `fe-inv-${RUN}-${s}`;
    await page.getByLabel("Dirección de tu página").fill(slug);
    await expect(page.getByText(`${slug} está libre.`)).toBeVisible();
    await revisar(page, "inv-alta-precargada", { campos: s === "m" });
    await capturar(page, "inv-alta-precargada", info);
    await page.getByLabel("WhatsApp").fill("11 5555-0000");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page).toHaveURL(/\/panel\/agenda\?bienvenida=1/);
  });

  await test.step("el link ya usado muestra la pantalla única", async () => {
    await amigo.context.clearCookies();
    await page.goto(link.pathname);
    await expect(page.getByRole("heading", { name: LINK_INVALIDO })).toBeVisible();
  });
});

test("2FA: configurarlo antes que nada (clave y códigos de respaldo), entrar con un código de respaldo; nadie más ve la administración", async ({ browser, baseURL }, info) => {
  const s = sufijo(info);
  const admin = await persona(browser, baseURL!, "inv-2fa", info);
  const p = admin.page;
  tracker.userIds.push(await createAccount(sql, { email: admin.email, name: "Director de Prueba", isSuperAdmin: true, canOwnBusiness: false }));

  await test.step("sin sesión, /admin pide ingresar", async () => {
    await p.goto("/admin");
    await expect(p).toHaveURL(/\/ingresar\?siguiente=%2Fadmin$/);
  });

  let respaldo = "";
  await test.step("ingresa y solo ve la configuración del 2FA", async () => {
    await ingresar(p, admin.email);
    await expect(p).toHaveURL(/\/admin$/);
    await expect(p.getByRole("heading", { name: "Configurá la verificación en dos pasos" })).toBeVisible();
    await expect(p.getByRole("link", { name: "Pedidos de acceso" })).toHaveCount(0);
    await revisar(p, "inv-admin-2fa");
    await capturar(p, "inv-admin-2fa", info);

    await p.getByLabel("Tu contraseña").fill(E2E_PASSWORD);
    await p.getByRole("button", { name: "Continuar" }).click();
    const clave = p.locator(".clave-totp");
    await expect(clave).toBeVisible();
    await expect(p.getByRole("button", { name: "Copiar clave" })).toBeVisible();
    if (s === "m") await expect(p.getByRole("link", { name: "Abrir en la app" })).toHaveAttribute("href", /^otpauth:\/\/totp\//);
    await revisar(p, "inv-admin-2fa-clave");
    await capturar(p, "inv-admin-2fa-clave", info);

    const secreto = (await clave.textContent())!.replace(/\s/g, "");
    await p.getByLabel("Código de 6 números que muestra la app").fill(totpFromUri(`otpauth://totp/BENi?secret=${secreto}`));
    await p.getByRole("button", { name: "Verificar y activar" }).click();
    await expect(p.getByRole("heading", { name: "Guardá tus códigos de respaldo" })).toBeFocused();
    const codigos = p.getByRole("list", { name: "Códigos de respaldo" }).getByRole("listitem");
    await expect(codigos).toHaveCount(10);
    respaldo = (await codigos.first().textContent())!.trim();
    await expect(p.getByRole("link", { name: "Descargar" })).toHaveAttribute("download", "beni-codigos-de-respaldo.txt");
    await revisar(p, "inv-admin-2fa-codigos");
    await capturar(p, "inv-admin-2fa-codigos", info);
    await p.getByRole("button", { name: "Ya los guardé, entrar" }).click();
    await expect(p.getByRole("heading", { name: "Pedidos de acceso", level: 1 })).toBeVisible();
  });

  await test.step("cierra sesión y entra con un código de respaldo", async () => {
    await p.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(p).toHaveURL(/\/ingresar$/);
    await p.waitForTimeout(10_500);
    await ingresar(p, admin.email);
    await p.getByRole("button", { name: "Usar un código de respaldo" }).click();
    await expect(p.getByLabel("Código de respaldo")).toBeVisible();
    await revisar(p, "inv-ingresar-respaldo", { campos: s === "m" });
    await p.getByLabel("Código de respaldo").fill(respaldo);
    await p.getByRole("button", { name: "Verificar" }).click();
    await expect(p).toHaveURL(/\/admin$/);
    await expect(p.getByRole("heading", { name: "Pedidos de acceso", level: 1 })).toBeVisible();
  });

  await test.step("un dueño que abre /admin ve el 404 general: ni títulos ni estructura de la administración (SEG-INV-06)", async () => {
    const dueno = await persona(browser, baseURL!, "inv-no-admin", info);
    await registerOwner(sql, dueno, tracker, "Dueña Curiosa");
    const dp = dueno.page;
    const general = await dp.request.get(`/fe-no-existe-${RUN}`);
    expect(general.status()).toBe(404);
    for (const ruta of ["/admin", "/admin/invitaciones"]) {
      const html = await (await dp.request.get(ruta)).text();
      expect(html.match(/<title>([^<]*)<\/title>/)?.[1], ruta).toBe("BENi");
      const cascara = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
      for (const palabra of ["Pedidos de acceso", "Invitaciones", "Administración", "administración"]) {
        expect(cascara.includes(palabra), `${ruta} trae "${palabra}" en el HTML`).toBe(false);
      }
      await dp.goto(ruta);
      await expect(dp.getByRole("heading", { name: "No encontramos este negocio", level: 1 })).toBeVisible();
      await expect(dp).toHaveTitle("No encontramos este negocio · BENi");
      await expect(dp.getByText(/Pedidos de acceso|Invitaciones|Administración|Cerrar sesión/)).toHaveCount(0);
      await expect(dp.locator("nav, header")).toHaveCount(0);
    }
    await dp.goto(`/fe-no-existe-${RUN}`);
    const textoGeneral = await dp.locator("main").innerText();
    await dp.goto("/admin");
    await expect(dp.getByRole("heading", { name: "No encontramos este negocio", level: 1 })).toBeVisible();
    expect(await dp.locator("main").innerText()).toBe(textoGeneral);
    await revisar(dp, "inv-admin-no-encontrado");
    await capturar(dp, "inv-admin-no-encontrado", info);
  });
});

test("administración: invitar por email, pendientes, vencidas, no enviadas, reenviar, cancelar y descartar; vacíos y errores", async ({ browser, baseURL }, info) => {
  const s = sufijo(info);
  const admin = await persona(browser, baseURL!, "inv-gestion", info);
  const p = admin.page;
  const sa = await createSuperAdmin(sql, admin, tracker);
  const mail = (nombre: string) => {
    const email = `fe-${nombre}-${s}-${RUN}@example.com`;
    emails.push(email);
    return email;
  };
  const nueva = mail("directa");
  const vencida = mail("vencida");
  const fallida = mail("fallida");
  const profe = mail("profe");
  const descartable = mail("descarta");
  const resuelto = mail("resuelto");
  tracker.userIds.push(await createAccount(sql, { email: profe, name: "Profe Con Cuenta", canOwnBusiness: false }));
  await invitacionDeDueno(sql, { email: vencida, creadorId: sa.userId, name: "Vencida Pérez", vence: new Date(Date.now() - 60_000) });
  const noEnviada = await invitacionDeDueno(sql, { email: fallida, creadorId: sa.userId, sendStatus: "fallido" });
  await pedidoDeAcceso(descartable, "Para Descartar", "Uñas Prueba", "unas");
  const pedidoResuelto = await pedidoDeAcceso(resuelto, "Ya Resuelto", "Pelu Prueba", "peluqueria");
  await pedidoDeAcceso(profe, "Profe Con Cuenta", "Su Propio Local", "estetica");

  const duenoExistente = await persona(browser, baseURL!, "inv-gestion-dueno", info);
  await registerOwner(sql, duenoExistente, tracker, "Dueña Existente");
  const suyo = await duenoExistente.post("/api/v1/panel/business", { name: "Ya Es Dueña", slug: `fe-invdueno-${RUN}-${s}`, category: "otro", phone: "11 3333-0000" });
  expect(suyo.status).toBe(201);
  tracker.businessIds.push(suyo.json.id);

  const pedidosApi = (url: URL) => url.pathname === "/api/v1/admin/access-requests";
  const invitacionesApi = (url: URL) => url.pathname === "/api/v1/admin/owner-invitations";

  await test.step("estados vacíos y de error (respuestas simuladas)", async () => {
    await p.route(pedidosApi, (route) =>
      route.fulfill({ json: { counts: { nuevo: 0, invitado: 0, descartado: 0 }, items: [] } }),
    );
    await p.goto("/admin");
    await expect(p.getByRole("heading", { name: "No hay pedidos nuevos." })).toBeVisible();
    await expect(p.getByText("Cuando alguien complete el formulario, lo vas a ver acá.")).toBeVisible();
    await revisar(p, "inv-admin-pedidos-vacio");
    await capturar(p, "inv-admin-pedidos-vacio", info);
    await p.getByRole("button", { name: /^Invitados/ }).click();
    await expect(p.getByRole("heading", { name: "Todavía no invitaste a nadie desde un pedido." })).toBeVisible();
    await p.getByRole("button", { name: /^Descartados/ }).click();
    await expect(p.getByRole("heading", { name: "No descartaste ningún pedido." })).toBeVisible();
    await p.unroute(pedidosApi);

    await p.route(pedidosApi, (route) => route.fulfill({ status: 500, json: { error: { code: "INTERNAL", message: "x" } } }));
    await p.getByRole("button", { name: /^Nuevos/ }).click();
    await expect(p.getByText("No pudimos cargar los pedidos.")).toBeVisible();
    await expect(p.getByText("No hay pedidos nuevos.")).toHaveCount(0);
    await revisar(p, "inv-admin-pedidos-error");
    await capturar(p, "inv-admin-pedidos-error", info);
    await p.unroute(pedidosApi);
    await p.getByRole("button", { name: "Reintentar" }).click();
    await expect(p.locator(".fila-admin:visible", { hasText: descartable })).toBeVisible();

    await p.route(invitacionesApi, (route) => route.fulfill({ json: { items: [] } }));
    await p.getByRole("link", { name: "Invitaciones" }).click();
    await expect(p.getByRole("heading", { name: "No hay invitaciones pendientes." })).toBeVisible();
    await revisar(p, "inv-admin-invitaciones-vacia");
    await p.unroute(invitacionesApi);
  });

  await test.step("pedidos: 'Ya tiene cuenta', descartar con motivo y 'Ese pedido ya se resolvió.'", async () => {
    await p.getByRole("link", { name: "Pedidos de acceso" }).click();
    await expect(p.locator(".fila-admin:visible", { hasText: profe })).toContainText("Ya tiene cuenta");
    await expect(p.locator(".fila-admin:visible", { hasText: descartable })).not.toContainText("Ya tiene cuenta");

    const fila = p.locator(".fila-admin:visible", { hasText: descartable });
    await fila.getByRole("button", { name: /^Descartar/ }).click();
    const dialogo = p.getByRole("dialog", { name: "Descartar el pedido" });
    await expect(dialogo).toContainText("No le avisamos nada.");
    await dialogo.getByLabel("Motivo").fill("  no ");
    await dialogo.getByRole("button", { name: "Descartar pedido" }).click();
    await expect(dialogo.getByText("Escribí el motivo, de 5 a 1000 caracteres.")).toBeVisible();
    await revisar(p, "inv-admin-descartar");
    await capturar(p, "inv-admin-descartar", info);
    await dialogo.getByLabel("Motivo").fill("No es un negocio de turnos.");
    await dialogo.getByRole("button", { name: "Descartar pedido" }).click();
    await expect(p.getByText(`Descartaste el pedido de ${descartable}.`)).toBeVisible();
    await expect(fila).toHaveCount(0);
    await p.getByRole("button", { name: /^Descartados/ }).click();
    const descartado = p.locator(".fila-admin:visible", { hasText: descartable });
    await expect(descartado).toContainText("Motivo: No es un negocio de turnos.");
    await expect(descartado).toContainText("Descartado el");
    await revisar(p, "inv-admin-descartados");
    await capturar(p, "inv-admin-descartados", info);

    await p.getByRole("button", { name: /^Nuevos/ }).click();
    await p.locator(".fila-admin:visible", { hasText: resuelto }).getByRole("button", { name: /^Invitar/ }).click();
    const otra = await admin.api("POST", `/api/v1/admin/access-requests/${pedidoResuelto}/discard`, { body: { reason: "Resuelto en otra pestaña" } });
    expect(otra.status).toBe(204);
    await p.getByRole("dialog", { name: "Invitar a BENi" }).getByRole("button", { name: "Enviar invitación" }).click();
    await expect(p.getByText("Ese pedido ya se resolvió.")).toBeVisible();
    await revisarAxe(p, "inv-admin-ya-resuelto");
    await expect(p.locator(".fila-admin:visible", { hasText: resuelto })).toHaveCount(0);
  });

  let primerLink!: URL;
  await test.step("invitar por email: email inválido, enviada, repetida, de un dueño y de una cuenta que no es dueña", async () => {
    await p.getByRole("link", { name: "Invitaciones" }).click();
    await expect(p.getByRole("heading", { name: "Invitaciones", level: 1 })).toBeVisible();
    await p.getByRole("button", { name: "Invitar por email" }).click();
    let dialogo = p.getByRole("dialog", { name: "Invitar por email" });
    await expect(dialogo).toContainText("Le llega un email para crear su cuenta. El link vence en 24 horas.");
    await dialogo.getByLabel("Email").fill("no-es-un-email");
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(dialogo.getByText("Ingresá un email válido.")).toBeVisible();
    await revisar(p, "inv-admin-invitar-email");
    await capturar(p, "inv-admin-invitar-email", info);
    await dialogo.getByLabel("Email").fill(nueva.toUpperCase());
    await dialogo.getByLabel("Nombre").fill("Directa Gómez");
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(p.getByText(`Invitación enviada a ${nueva}.`)).toBeVisible();
    const m1 = await waitForMessage(nueva, "Te invitaron a BENi");
    tracker.files.push(m1.file);
    primerLink = new URL(linkIn(m1));

    await p.getByRole("button", { name: "Invitar por email" }).click();
    dialogo = p.getByRole("dialog", { name: "Invitar por email" });
    await dialogo.getByLabel("Email").fill(nueva);
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(dialogo.getByText("Ya hay una invitación para ese email. Podés reenviarla desde Invitaciones pendientes.")).toBeVisible();
    await revisarAxe(p, "inv-admin-invitar-repetida");
    await dialogo.getByLabel("Email").fill(duenoExistente.email);
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(dialogo.getByText("Ya hay una cuenta con ese email.")).toBeVisible();
    await dialogo.getByLabel("Email").fill(profe);
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(p.getByText(`Invitación enviada a ${profe}.`)).toBeVisible();
    await expect(p.getByText("Ese email ya tiene una cuenta. Va a aceptar ingresando con su contraseña.")).toBeVisible();
    tracker.files.push((await waitForMessage(profe, "Te invitaron a BENi")).file);
  });

  await test.step("pendientes: Pendiente con vencimiento, Vencida y No se pudo enviar", async () => {
    const filaNueva = p.locator(".fila-admin:visible", { hasText: nueva });
    await expect(filaNueva).toContainText("Pendiente");
    await expect(filaNueva).toContainText("Directa Gómez");
    await expect(filaNueva).toContainText("Vence:");
    await expect(p.locator(".fila-admin:visible", { hasText: vencida })).toContainText("Vencida");
    await expect(p.locator(".fila-admin:visible", { hasText: fallida })).toContainText("No se pudo enviar");
    await expect(p.locator(".fila-admin:visible", { hasText: profe })).toContainText("Ya tiene cuenta");
    await revisar(p, "inv-admin-invitaciones");
    await capturar(p, "inv-admin-invitaciones", info);
  });

  await test.step("reenviar: el link anterior deja de servir", async () => {
    await p.locator(".fila-admin:visible", { hasText: nueva }).getByRole("button", { name: /^Reenviar/ }).click();
    await expect(p.getByText(`Invitación enviada a ${nueva}.`)).toBeVisible();
    await expect(p.getByText("El link anterior ya no sirve.")).toBeVisible();
    const viejo = await browser.newContext({ baseURL: baseURL!, viewport: info.project.use.viewport });
    const vp = await viejo.newPage();
    await vp.goto(primerLink.pathname);
    await expect(vp.getByRole("heading", { name: LINK_INVALIDO })).toBeVisible();
    await viejo.close();
    const ultimo = await waitForMessage(nueva, "Te invitaron a BENi");
    tracker.files.push(ultimo.file);
    expect(linkIn(ultimo)).not.toBe(primerLink.href);
  });

  await test.step("cancelar con motivo; 'Esa invitación ya no está pendiente.'", async () => {
    const fila = p.locator(".fila-admin:visible", { hasText: vencida });
    await fila.getByRole("button", { name: /^Cancelar/ }).click();
    const dialogo = p.getByRole("dialog", { name: "Cancelar la invitación" });
    await dialogo.getByRole("button", { name: "Cancelar invitación" }).click();
    await expect(dialogo.getByText("Escribí el motivo, de 5 a 1000 caracteres.")).toBeVisible();
    await revisar(p, "inv-admin-cancelar");
    await capturar(p, "inv-admin-cancelar", info);
    await dialogo.getByLabel("Motivo").fill("Email mal escrito, invito al correcto.");
    await dialogo.getByRole("button", { name: "Cancelar invitación" }).click();
    await expect(p.getByText(`Cancelaste la invitación a ${vencida}. Su link ya no sirve.`)).toBeVisible();
    await expect(fila).toHaveCount(0);

    const otra = await admin.api("POST", `/api/v1/admin/owner-invitations/${noEnviada.id}/cancel`, { body: { reason: "Cancelada en otra pestaña" } });
    expect(otra.status).toBe(204);
    await p.locator(".fila-admin:visible", { hasText: fallida }).getByRole("button", { name: /^Reenviar/ }).click();
    await expect(p.getByText("Esa invitación ya no está pendiente.")).toBeVisible();
    await expect(p.locator(".fila-admin:visible", { hasText: fallida })).toHaveCount(0);
    await revisarAxe(p, "inv-admin-no-pendiente");
  });

  await test.step("una acción con la sesión de admin vencida (401, D-64) lleva a reingresar, sin mostrar un error", async () => {
    await expect(p).toHaveTitle("Invitaciones · BENi");
    let enviados = 0;
    await p.route(invitacionesApi, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      enviados += 1;
      return route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED", message: "x" } } });
    });
    await p.getByRole("button", { name: "Invitar por email" }).click();
    const dialogo = p.getByRole("dialog", { name: "Invitar por email" });
    await dialogo.getByLabel("Email").fill(mail("sesion-vencida"));
    await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(p).toHaveURL(/\/ingresar\?siguiente=%2Fadmin%2Finvitaciones$/);
    expect(enviados).toBe(1);
    await expect(p.getByRole("heading", { name: "Ingresá a tu panel", level: 1 })).toBeVisible();
    await expect(p.getByText("No pudimos enviar")).toHaveCount(0);
    await revisar(p, "inv-admin-post-401", { campos: s === "m" });
    await p.unroute(invitacionesApi);
    const me = await admin.api("GET", "/api/v1/panel/me");
    expect(me.status).toBe(401);
  });
});

test("link que no sirve: vencido, cancelado, usado e inventado muestran la misma pantalla; cabeceras privadas", async ({ browser, baseURL }, info) => {
  const visitante = await persona(browser, baseURL!, "inv-link", info);
  const page = visitante.page;
  const creador = await creadorDeInvitaciones(sql, tracker);
  const s = sufijo(info);
  const casos = {
    vencido: await invitacionDeDueno(sql, { email: `fe-l-venc-${s}-${RUN}@example.com`, creadorId: creador, vence: new Date(Date.now() - 60_000) }),
    cancelado: await invitacionDeDueno(sql, { email: `fe-l-canc-${s}-${RUN}@example.com`, creadorId: creador, status: "cancelada" }),
    usado: await invitacionDeDueno(sql, { email: `fe-l-usado-${s}-${RUN}@example.com`, creadorId: creador, status: "aceptada" }),
  };
  emails.push(`fe-l-venc-${s}-${RUN}@example.com`, `fe-l-canc-${s}-${RUN}@example.com`, `fe-l-usado-${s}-${RUN}@example.com`);
  const vigente = await invitacionDeDueno(sql, { email: `fe-l-ok-${s}-${RUN}@example.com`, creadorId: creador, name: "Vigente" });
  emails.push(`fe-l-ok-${s}-${RUN}@example.com`);

  const textos: string[] = [];
  for (const [caso, path] of [
    ...Object.entries(casos).map(([k, v]) => [k, v.path] as const),
    ["inventado", "/invitacion-negocio/esto-no-es-un-token"] as const,
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: LINK_INVALIDO, level: 1 }), caso).toBeVisible();
    await expect(page.getByText("Pedile a quien te invitó que te mande una nueva.")).toBeVisible();
    await expect(
      page.getByText("Las invitaciones duran 24 horas y sirven una sola vez. Si ya activaste tu cuenta, ingresá con tu email y tu contraseña."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Continuar" })).toHaveCount(0);
    textos.push(await page.locator("main").innerText());
  }
  expect(new Set(textos).size).toBe(1);
  await revisar(page, "inv-link-invalido");
  await capturar(page, "inv-link-invalido", info);
  await page.getByRole("link", { name: "Ir a ingresar" }).click();
  await expect(page).toHaveURL(/\/ingresar$/);

  for (const path of [vigente.path, casos.vencido.path]) {
    const respuesta = await page.request.get(path);
    const headers = respuesta.headers();
    expect(headers["referrer-policy"], path).toBe("no-referrer");
    expect(headers["cache-control"], path).toContain("no-store");
    expect(headers["x-robots-tag"], path).toBe("noindex");
  }
  await page.goto(vigente.path);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
});

test("otro email: 'Esta invitación es para otro email.' y 'Cerrar sesión y continuar' (CA-09.6)", async ({ browser, baseURL }, info) => {
  const dueno = await persona(browser, baseURL!, "inv-otro", info);
  await registerOwner(sql, dueno, tracker, "Dueña Con Sesión");
  const creador = await creadorDeInvitaciones(sql, tracker);
  const invitado = `fe-invitado-otro-${sufijo(info)}-${RUN}@example.com`;
  emails.push(invitado);
  const invitacion = await invitacionDeDueno(sql, { email: invitado, creadorId: creador, name: "Invitado Real" });
  const page = dueno.page;

  await page.goto(invitacion.path);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Esta invitación es para otro email.")).toBeVisible();
  await expect(page.getByText(`Ingresaste con ${dueno.email}.`)).toBeVisible();
  await revisar(page, "inv-otro-email");
  await capturar(page, "inv-otro-email", info);

  const aMano = await dueno.api("POST", `/api/v1/owner-invitations/${invitacion.token}/accept`);
  expect(aMano.status).toBe(403);
  expect(aMano.json.error.code).toBe("INVITATION_EMAIL_MISMATCH");

  await page.getByRole("button", { name: "Cerrar sesión y continuar" }).click();
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(invitado);
  expect((await dueno.get("/api/v1/panel/me")).status).toBe(401);
});

test("cuenta existente: ingresar para aceptar, volver a la invitación y 'Aceptar invitación' (HU-INV-10)", async ({ browser, baseURL }, info) => {
  const profe = await persona(browser, baseURL!, "inv-existente", info);
  tracker.userIds.push(await createAccount(sql, { email: profe.email, name: "Profe Existente", canOwnBusiness: false }));
  const creador = await creadorDeInvitaciones(sql, tracker);
  const invitacion = await invitacionDeDueno(sql, { email: profe.email, creadorId: creador, businessName: "Estética Propia", category: "estetica" });
  const page = profe.page;

  await test.step("antes de aceptar, el alta pide una invitación", async () => {
    await page.goto("/ingresar?siguiente=%2Fpanel%2Falta");
    await ingresar(page, profe.email);
    await expect(page).toHaveURL(/\/panel\/alta$/);
    await expect(page.getByText("Para crear un negocio necesitás una invitación.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Solicitar acceso" })).toHaveAttribute("href", "/registro");
    await revisar(page, "inv-alta-bloqueada", { campos: sufijo(info) === "m" });
    await capturar(page, "inv-alta-bloqueada", info);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/ingresar$/);
  });

  await test.step("sin sesión: el link pide ingresar, sin crear contraseña nueva", async () => {
    await page.goto(invitacion.path);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Ya tenés una cuenta con este email. Ingresá para aceptar la invitación.")).toBeVisible();
    await expect(page.locator("input[type=password]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Olvidé mi contraseña" })).toBeVisible();
    await revisar(page, "inv-ingresar-para-aceptar");
    await capturar(page, "inv-ingresar-para-aceptar", info);
    await page.getByRole("link", { name: "Ingresar" }).click();
    await expect(page).toHaveURL(/\/ingresar\?siguiente=/);
    await expect(page.getByRole("link", { name: "Volver a la invitación" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Solicitar acceso" })).toHaveCount(0);
    await revisar(page, "inv-ingresar-invitacion", { campos: sufijo(info) === "m" });
    await capturar(page, "inv-ingresar-invitacion", info);
    await page.waitForTimeout(1_000);
    await ingresar(page, profe.email);
  });

  await test.step("vuelve a la invitación y acepta", async () => {
    await expect(page).toHaveURL(/\/invitacion-negocio\/[^?]+\?continuar=1$/);
    await expect(page.getByText(`Vas a aceptar con ${profe.email}.`)).toBeVisible();
    await revisar(page, "inv-aceptar");
    await capturar(page, "inv-aceptar", info);
    await page.getByRole("button", { name: "Aceptar invitación" }).click();
    await expect(page).toHaveURL(/\/panel\/alta$/);
    await expect(page.getByRole("heading", { name: "Contanos de tu negocio" })).toBeVisible();
    await expect(page.getByLabel("Nombre del negocio")).toHaveValue("Estética Propia");
    await expect(page.getByRole("radio", { name: "Estética" })).toBeChecked();
    const [{ name }] = await sql<{ name: string }[]>`select name from "user" where email = ${profe.email}`;
    expect(name).toBe("Profe Existente");
  });
});

test("profesional invitado: crea su cuenta desde /invitacion con el token (B12); con otro email no", async ({ browser, baseURL }, info) => {
  const s = sufijo(info);
  const dueno = await persona(browser, baseURL!, "inv-pro-dueno", info);
  const pro = await persona(browser, baseURL!, "inv-pro", info);
  await registerOwner(sql, dueno, tracker, "Dueña Con Equipo");
  const negocio = await dueno.post("/api/v1/panel/business", { name: "Equipo Uñas", slug: `fe-invpro-${RUN}-${s}`, category: "unas", phone: "11 3333-0000" });
  expect(negocio.status).toBe(201);
  tracker.businessIds.push(negocio.json.id);
  const caro = (await dueno.post("/api/v1/panel/professionals", { displayName: "Caro" })).json.id;
  expect((await dueno.post(`/api/v1/panel/professionals/${caro}/invite`, { email: pro.email })).status).toBe(201);
  const invitacion = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(invitacion.file);
  const link = new URL(linkIn(invitacion));
  const page = pro.page;

  await page.goto(link.pathname);
  await page.getByRole("link", { name: "Crear mi cuenta" }).click();
  await expect(page).toHaveURL(/\/registro\?siguiente=%2Finvitacion%2F/);
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeVisible();
  await expect(page.getByText("Usá el mismo email al que te llegó la invitación.")).toBeVisible();
  await revisar(page, "inv-registro-profesional");
  await capturar(page, "inv-registro-profesional", info);

  const otro = `fe-otro-pro-${s}-${RUN}@example.com`;
  emails.push(otro);
  await page.getByLabel("Tu nombre").fill("Carolina Díaz");
  await page.getByLabel("Email").fill(otro);
  await page.getByLabel("Contraseña", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(page.getByText("No pudimos crear la cuenta. Usá el mismo email al que te llegó la invitación.")).toBeVisible();
  await revisarAxe(page, "inv-registro-profesional-error");
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from "user" where email = ${otro}`;
  expect(total).toBe(0);

  await page.getByLabel("Email").fill(pro.email);
  await page.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(page).toHaveURL(/\/registro\/revisa-tu-email/);
  const verificacion = await waitForMessage(pro.email, "Confirmá tu email");
  tracker.files.push(verificacion.file);
  await page.goto(linkIn(verificacion));
  await expect(page).toHaveURL(/\/ingresar\?/);
  await ingresar(page, pro.email);
  await expect(page).toHaveURL(new RegExp(`${link.pathname}$`));
  await page.getByRole("button", { name: "Aceptar la invitación" }).click();
  await expect(page).toHaveURL(/\/panel\/horarios$/);
  const me = await pro.get("/api/v1/panel/me");
  expect(me.json.createBlockedReason).toBe("invitation_required");
});

test("registro cerrado: el sign-up directo se rechaza y los links dicen 'Solicitar acceso'", async ({ browser, baseURL }, info) => {
  const visitante = await persona(browser, baseURL!, "inv-cerrado", info);
  const page = visitante.page;
  for (const extra of [{}, { invitationToken: "inventado" }, { isSuperAdmin: true, canOwnBusiness: true, emailVerified: true }]) {
    const r = await visitante.api("POST", "/api/auth/sign-up/email", {
      body: { name: "Sin Invitación", email: visitante.email, password: E2E_PASSWORD, ...extra },
    });
    expect(r.status, JSON.stringify(extra)).toBe(403);
    expect(r.json.code).toBe("INVITATION_REQUIRED");
  }
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from "user" where email = ${visitante.email}`;
  expect(total).toBe(0);

  for (const ruta of ["/registro?siguiente=%2Finvitacion%2Ftoken-de-prueba", "/ingresar?siguiente=%2Finvitacion%2Ftoken-de-prueba"]) {
    const headers = (await page.request.get(ruta)).headers();
    expect(headers["referrer-policy"], ruta).toBe("no-referrer");
    expect(headers["cache-control"], ruta).toContain("no-store");
  }

  await page.goto("/registro?siguiente=%2Fpanel");
  await expect(page.getByRole("heading", { name: "Solicitar acceso", level: 1 })).toBeVisible();
  await expect(page.locator("input[type=password]")).toHaveCount(0);

  await page.goto("/ingresar");
  await expect(page.getByRole("link", { name: "Solicitar acceso" })).toHaveAttribute("href", "/registro");
  await expect(page.getByRole("link", { name: /Creala/ })).toHaveCount(0);
  await revisar(page, "inv-ingresar", { campos: sufijo(info) === "m" });
  await capturar(page, "inv-ingresar", info);
});

test("QAI-01 y QAI-02 en administración: a 360 px el email largo corta, y el error del diálogo se enfoca y se anuncia", async ({ browser, baseURL }, info) => {
  const admin = await persona(browser, baseURL!, "inv-360", info);
  const p = admin.page;
  await createSuperAdmin(sql, admin, tracker);
  const largo = `maria.fernanda.gonzalez.barberia.${sufijo(info)}${RUN}@gmail.example.com`;
  emails.push(largo);
  await p.setViewportSize({ width: 360, height: 700 });
  await p.goto("/admin/invitaciones");
  await expect(p.getByRole("heading", { name: "Invitaciones", level: 1 })).toBeVisible();

  await p.getByRole("button", { name: "Invitar por email" }).click();
  const dialogo = p.getByRole("dialog", { name: "Invitar por email" });
  await dialogo.getByLabel("Email").fill("no-es-un-email");
  await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(dialogo.getByLabel("Email")).toBeFocused();
  await expect(dialogo.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(dialogo.getByRole("status").filter({ hasText: "Hay 1 campo para revisar." })).toHaveCount(1);
  await revisarAxe(p, "inv-admin-invitar-360-error");

  await dialogo.getByLabel("Email").fill(largo);
  await dialogo.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(p.getByText(`Invitación enviada a ${largo}.`)).toBeVisible();
  const m = await waitForMessage(largo, "Te invitaron a BENi");
  tracker.files.push(m.file);
  await sinDesborde(p, "inv-admin-aviso-360");
  await expect(p.locator(".fila-admin", { hasText: largo })).toBeVisible();
  await sinDesborde(p, "inv-admin-lista-360");
});
