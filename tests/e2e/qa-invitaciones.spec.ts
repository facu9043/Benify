/**
 * QA del alta de dueños por invitación (docs/specs/invitaciones-duenos.md, HU-INV-01..16).
 * Complementa tests/e2e/frontend/invitaciones.spec.ts: acá se prueban los criterios de punta a punta,
 * los bordes y lo que no se ve en pantalla. Solo toca filas propias, siempre por id o por email propio.
 * Los contadores de `app_rate_limit` del tope de pedidos se reinician solo en la base de QA.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { Actor, ipFor, PASSWORD } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";
import { linkIn, messagesTo, waitForMessage } from "./support/outbox";
import { allowSignUp, createAccount, createSuperAdmin, registerOwner, totpFromUri, type SuperAdmin } from "./support/owners";

const RUN = Date.now().toString(36);
const INVALID = "Esta invitación venció o ya se usó.";
const tracker = new Tracker();
const actors: Actor[] = [];
const appointments: string[] = [];
let sql: Sql;

test.describe.configure({ mode: "default" });
test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actors) await a.context.close();
  if (appointments.length > 0) {
    const clients = await sql<{ client_id: string }[]>`select client_id from appointment where id in ${sql(appointments)}`;
    for (const table of ["notification", "appointment_change", "manage_token"]) {
      await sql.unsafe(`delete from ${table} where appointment_id = any($1::uuid[])`, [appointments]);
    }
    await sql`delete from appointment where id in ${sql(appointments)}`;
    if (clients.length > 0) await sql`delete from client where id in ${sql(clients.map((c) => c.client_id))}`;
  }
  const mails = tracker.emails.map((e) => e.toLowerCase());
  if (mails.length > 0) {
    const created = await sql<{ id: string }[]>`select id from "user" where email in ${sql(mails)}`;
    for (const { id } of created) if (!tracker.userIds.includes(id)) tracker.userIds.push(id);
    for (const mail of mails) for (const m of await messagesTo(mail)) tracker.files.push(m.file);
  }
  if (tracker.userIds.length > 0) {
    const owned = await sql<{ business_id: string }[]>`
      select business_id from membership where user_id in ${sql(tracker.userIds)} and role = 'dueno'`;
    for (const { business_id } of owned) if (!tracker.businessIds.includes(business_id)) tracker.businessIds.push(business_id);
  }
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});


async function person(browser: Browser, baseURL: string, label: string, info: TestInfo): Promise<Actor> {
  const email = `qa-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const use = info.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
  });
  const actor = new Actor(label, email, context, await context.newPage());
  actor.ip = ipFor(`${label}-${email}`);
  await context.route("**/api/**", (route) => {
    const headers = route.request().headers();
    if (!headers["x-real-ip"]) headers["x-real-ip"] = actor.ip;
    return route.continue({ headers });
  });
  actors.push(actor);
  tracker.emails.push(email);
  await actor.page.goto("/");
  return actor;
}

const ownEmail = (label: string) => {
  const email = `qa-${label}-${randomUUID().slice(0, 8)}@example.com`;
  tracker.emails.push(email);
  return email;
};
const ip = () => ({ "x-real-ip": ipFor(randomUUID()) });
const resetAccessCap = () => sql`delete from app_rate_limit where key like ${"%access-request%"}`;
const userCount = async (email: string) =>
  (await sql<{ n: number }[]>`select count(*)::int as n from "user" where email = ${email.toLowerCase()}`)[0]!.n;

async function mailToken(email: string, previous?: string): Promise<string> {
  await expect
    .poll(async () => (await messagesTo(email)).filter((m) => m.subject === "Te invitaron a BENi").map((m) => linkIn(m)).at(-1)?.split("/").at(-1))
    .not.toBe(previous);
  return linkIn(await waitForMessage(email, "Te invitaron a BENi")).split("/").at(-1)!;
}

async function invite(admin: Actor, email: string, name?: string) {
  const r = await admin.api("POST", "/api/v1/admin/owner-invitations", { body: { email, ...(name ? { name } : {}) } });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return { id: r.json.id as string, token: await mailToken(email) };
}

async function superAdmin(browser: Browser, baseURL: string, info: TestInfo, label = "adm"): Promise<{ actor: Actor; sa: SuperAdmin }> {
  const actor = await person(browser, baseURL, label, info);
  return { actor, sa: await createSuperAdmin(sql, actor, tracker) };
}

const activate = (actor: Actor, token: string, body: Record<string, unknown> = {}) =>
  actor.api("POST", `/api/v1/owner-invitations/${token}/activate`, {
    body: { name: "Persona Invitada", password: PASSWORD, ...body },
    headers: ip(),
  });
const preview = (actor: Actor, token: string) => actor.api("GET", `/api/v1/owner-invitations/${token}`, { headers: ip() });

/** axe completo (todas las reglas): falla por serias o críticas; lo demás queda anotado. */
async function axe(page: Page, screen: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).analyze();
  for (const v of violations.filter((x) => x.impact !== "serious" && x.impact !== "critical")) {
    test.info().annotations.push({ type: "axe-menor", description: `${screen}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}` });
  }
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  expect.soft(serious, `${screen}: axe serias`).toEqual([]);
}

/** Sin scroll horizontal a 360 px (spec §5.3). */
async function at360(page: Page, screen: string) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: size.height });
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
  expect.soft(scroll, `${screen}: ancho del documento a 360`).toBeLessThanOrEqual(width);
  await page.setViewportSize(size);
}

test("recorrido completo: solicitar, invitar con 2FA, outbox, Continuar, crear cuenta, alta precargada, reserva pública (con doble clic y 'atrás')", async ({ browser, baseURL }, info) => {
  test.setTimeout(150_000);
  await resetAccessCap();
  const friend = await person(browser, baseURL!, "amigo", info);
  const { actor: admin, sa } = await superAdmin(browser, baseURL!, info);
  const page = friend.page;
  const business = `Barbería QA ${RUN}`;

  await page.goto("/ingresar");
  await page.getByRole("link", { name: "Solicitar acceso" }).click();
  await expect(page.getByRole("heading", { name: "Solicitar acceso", level: 1 })).toBeVisible();
  await axe(page, "solicitar");
  await at360(page, "solicitar");
  await page.getByLabel("Nombre y apellido").fill("Amigo Barbero");
  await page.getByRole("textbox", { name: "Email" }).fill(`  ${friend.email.toUpperCase()} `);
  await page.getByLabel("Nombre del negocio").fill(business);
  await page.getByRole("radio", { name: "Barbería" }).check();
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v1/access-requests")) posts += 1;
  });
  await page.getByRole("button", { name: "Enviar pedido" }).dblclick();
  await expect(page.getByText("Recibimos tu pedido.")).toBeVisible();
  expect(posts, "doble clic en Enviar pedido").toBe(1);
  expect((await sql`select id from access_request where email = ${friend.email}`).length).toBe(1);
  expect(await userCount(friend.email)).toBe(0);
  expect(await messagesTo(friend.email), "CA-02.10: el pedido no manda email").toHaveLength(0);

  await admin.context.clearCookies();
  const p = admin.page;
  await p.goto("/ingresar");
  await p.getByLabel("Email").fill(admin.email);
  await p.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await p.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Verificación en dos pasos" })).toBeVisible();
  await p.waitForTimeout(10_500);
  await p.getByLabel("Código de 6 números").fill(totpFromUri(sa.totpURI));
  await p.getByRole("button", { name: "Verificar" }).click();
  await expect(p).toHaveURL(/\/admin$/);
  const row = p.locator(".fila-admin:visible", { hasText: friend.email });
  await expect(row).toContainText("Amigo Barbero");
  await axe(p, "admin-pedidos");
  await at360(p, "admin-pedidos");
  await row.getByRole("button", { name: /^Invitar/ }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).dblclick();
  await expect(p.getByText(`Invitación enviada a ${friend.email}.`)).toBeVisible();
  const mail = await waitForMessage(friend.email, "Te invitaron a BENi");
  expect((await messagesTo(friend.email)).length, "doble clic: un solo email").toBe(1);
  expect(mail.text).toContain("Hola Amigo Barbero,");
  expect(mail.text).toContain("El link vence en 24 horas");
  const link = new URL(linkIn(mail));

  await page.goto(link.pathname);
  await expect(page.getByRole("heading", { name: "Te invitaron a BENi" })).toBeVisible();
  await axe(page, "link");
  await at360(page, "link");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeVisible();
  await axe(page, "crear-cuenta");
  await at360(page, "crear-cuenta");
  await page.getByLabel("Elegí una contraseña").fill(PASSWORD);
  await page.getByLabel("Repetí la contraseña").fill(PASSWORD);
  let activations = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/activate")) activations += 1;
  });
  await page.getByRole("button", { name: "Activar mi cuenta" }).dblclick();
  await expect(page).toHaveURL(/\/panel\/alta$/);
  expect(activations, "doble clic en Activar").toBe(1);
  expect(await userCount(friend.email)).toBe(1);

  await page.goBack();
  await expect(page.getByRole("heading", { name: INVALID }), "botón atrás después de activar").toBeVisible();
  await page.goto("/panel");
  await expect(page, "CA-12.2: habilitado sin negocio llega al alta").toHaveURL(/\/panel\/alta$/);

  await expect(page.getByLabel("Nombre del negocio")).toHaveValue(business);
  await expect(page.getByRole("radio", { name: "Barbería" })).toBeChecked();
  const slug = `qa-rec-${RUN}-${randomUUID().slice(0, 4)}`;
  await page.getByLabel("Dirección de tu página").fill(slug);
  await expect(page.getByText(`${slug} está libre.`)).toBeVisible();
  await page.getByLabel("WhatsApp").fill("11 5555-0000");
  await page.getByRole("button", { name: "Crear mi negocio" }).click();
  await expect(page).toHaveURL(/\/panel\/agenda\?bienvenida=1/);
  const me = (await friend.get("/api/v1/panel/me")).json;
  tracker.businessIds.push(me.activeBusinessId);
  const [{ days }] = await sql<{ days: number }[]>`
    select round(extract(epoch from (trial_ends_at - now())) / 86400)::int as days from subscription where business_id = ${me.activeBusinessId}`;
  expect(days, "CA-12.1").toBe(30);

  const pro = (await friend.get("/api/v1/panel/professionals")).json[0].id;
  expect((await friend.post("/api/v1/panel/services", { name: "Corte QA", durationMin: 30, priceCents: 500000, professionalIds: [pro] })).status).toBe(201);
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "20:00" }));
  expect((await friend.put(`/api/v1/panel/professionals/${pro}/schedule`, { weekly })).status).toBe(200);

  const client = await person(browser, baseURL!, "cliente", info);
  const c = client.page;
  await c.goto(`/${slug}`);
  await expect(c.getByRole("heading", { name: business, level: 1 })).toBeVisible();
  await c.goto(`/${slug}/reservar`);
  await c.locator("label.opcion").filter({ has: c.locator(".opcion__titulo", { hasText: /^Corte QA$/ }) }).click();
  await c.getByRole("button", { name: "Seguir", exact: true }).click();
  const bookingDays = c.locator(".dia input:not([disabled])");
  await expect(bookingDays.first().or(c.locator("label.opcion").filter({ hasText: "Cualquiera con lugar" }))).toBeAttached();
  if (!(await bookingDays.count())) await c.getByRole("button", { name: "Seguir", exact: true }).click();
  await bookingDays.nth(2).click({ force: true });
  await c.locator(".hora input").first().check({ force: true });
  await c.getByRole("button", { name: /^Seguir con el / }).click();
  await c.getByLabel("Nombre y apellido").fill("Cliente Final QA");
  await c.getByLabel("Teléfono").fill("11 6123-4567");
  await c.getByLabel(/^Acepto que /).check();
  const response = c.waitForResponse((r) => r.url().includes("/appointments") && r.request().method() === "POST");
  await c.getByRole("button", { name: "Confirmar turno" }).click();
  const booked = await response;
  expect(booked.status()).toBe(201);
  appointments.push((await booked.json()).appointmentId);
  const manage = c.locator('a[href*="/gestion/"]').first();
  await expect(manage).toBeVisible();
  await c.goto((await manage.getAttribute("href"))!);
  await expect(c.getByText("Corte QA").first()).toBeVisible();
  await c.getByRole("button", { name: "Cancelar turno" }).click();
  await c.getByRole("button", { name: "Sí, cancelar el turno" }).click();
  await expect.poll(async () => (await sql`select status::text as s from appointment where id = ${appointments.at(-1)!}`)[0]!.s).toMatch(/cancel/);
});

test("solo teclado: Solicitar acceso y la invitación hasta el alta, con foco visible", async ({ browser, baseURL }, info) => {
  await resetAccessCap();
  const actor = await person(browser, baseURL!, "teclado", info);
  const page = actor.page;
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const target = el.matches("input[type=radio]") ? (el.closest("label") ?? el) : el;
      const styles = [el, target].map((n) => getComputedStyle(n));
      return {
        name: el.getAttribute("name") ?? el.textContent?.trim() ?? el.tagName,
        visible: styles.some((s) => (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none"),
      };
    });
  const tabTo = async (name: string) => {
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press("Tab");
      const f = await focused();
      if (f.name === name) {
        expect.soft(f.visible, `foco visible en ${name}`).toBe(true);
        return;
      }
    }
    throw new Error(`No se llega con Tab a ${name}`);
  };

  await page.goto("/registro");
  await expect(page.getByRole("button", { name: "Enviar pedido" })).toBeVisible();
  await tabTo("name");
  await page.keyboard.type("Persona Teclado");
  await tabTo("email");
  await page.keyboard.type("mal");
  await tabTo("Enviar pedido");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  const announce = await page.evaluate(() => ({
    focus: document.activeElement?.getAttribute("name") ?? document.activeElement?.textContent?.trim(),
    liveRegions: [...document.querySelectorAll("[role=alert],[role=status],[aria-live]")].map((n) => n.textContent?.trim()).filter(Boolean),
    describedBy: document.getElementById(document.querySelector("input[name=email]")!.getAttribute("aria-describedby")?.split(" ").at(-1) ?? "x")?.textContent,
  }));
  test.info().annotations.push({ type: "errores-anunciados", description: JSON.stringify(announce) });
  expect(announce.describedBy, "error asociado al campo").toBeTruthy();
  await page.goto("/registro");
  await expect(page.getByRole("button", { name: "Enviar pedido" })).toBeVisible();
  await tabTo("name");
  await page.keyboard.type("Persona Teclado");
  await tabTo("email");
  await page.keyboard.type(actor.email);
  await tabTo("businessName");
  await page.keyboard.type("Local Teclado");
  await tabTo("category");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await tabTo("Enviar pedido");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Recibimos tu pedido.")).toBeVisible();
  const [saved] = await sql<{ category: string }[]>`select category::text as category from access_request where email = ${actor.email}`;
  expect(saved!.category).not.toBe("barberia");

  const { actor: admin } = await superAdmin(browser, baseURL!, info);
  const { token } = await invite(admin, actor.email, "Persona Teclado");
  await page.goto(`/invitacion-negocio/${token}`);
  await expect(page.getByRole("button", { name: "Continuar" })).toBeVisible();
  await tabTo("Continuar");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeFocused();
  await tabTo("password");
  await page.keyboard.type(PASSWORD);
  await tabTo("repeat");
  await page.keyboard.type(PASSWORD);
  await tabTo("Activar mi cuenta");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/panel\/alta$/);
});

test.describe("reglas del servidor (una vez, en escritorio)", () => {
  test.skip(({ isMobile }) => isMobile, "son pedidos HTTP: alcanza con un proyecto");

  test("CA-01: el sign-up directo se rechaza igual para email nuevo, existente e invitado como dueño; no crea ni manda nada", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const visitor = await person(browser, baseURL!, "cerrado", info);
    const existing = ownEmail("existe");
    tracker.userIds.push(await createAccount(sql, { email: existing }));
    const invited = ownEmail("invitado-dueno");
    const { token } = await invite(admin, invited);
    const bodies: string[] = [];
    for (const [email, extra] of [
      [visitor.email, {}],
      [existing, {}],
      [invited, {}],
      [invited, { invitationToken: token }],
      [visitor.email, { isSuperAdmin: true, canOwnBusiness: true, can_own_business: true, emailVerified: true }],
    ] as const) {
      const r = await visitor.api("POST", "/api/auth/sign-up/email", {
        body: { name: "X", email, password: PASSWORD, ...extra },
        headers: ip(),
      });
      expect(r.status).toBe(403);
      bodies.push(JSON.stringify(r.json));
    }
    expect(new Set(bodies).size).toBe(1);
    expect(await userCount(visitor.email)).toBe(0);
    expect(await userCount(invited)).toBe(0);
    expect(await messagesTo(existing)).toHaveLength(0);
    expect((await preview(visitor, token)).status, "el intento no gasta la invitación").toBe(200);
  });

  test("CA-02: repetidos, mayúsculas, dueño, profesional, trampa, inválidos y respuesta idéntica", async ({ browser, baseURL }, info) => {
    await resetAccessCap();
    const v = await person(browser, baseURL!, "pedidos", info);
    const send = async (email: string, extra: Record<string, unknown> = {}) => {
      const t = Date.now();
      const r = await v.api("POST", "/api/v1/access-requests", {
        body: { name: "Primera Persona", email, businessName: "Primer Local", category: "barberia", website: "", ...extra },
        headers: ip(),
      });
      return { ...r, ms: Date.now() - t };
    };
    const rows = (email: string) =>
      sql<{ id: string; name: string; status: string }[]>`select id, name, status::text as status from access_request where email = ${email.toLowerCase()} order by created_at`;

    const email = ownEmail("repe");
    const first = await send(email);
    const again = await send(`  ${email.toUpperCase()}  `, { name: "Segunda Persona", businessName: "Otro" });
    const owner = await person(browser, baseURL!, "ya-duenio", info);
    await registerOwner(sql, owner, tracker);
    const biz = await owner.post("/api/v1/panel/business", { name: "Suyo", slug: `qa-own-${RUN}-${randomUUID().slice(0, 4)}`, category: "otro", phone: "11 3333-0000" });
    expect(biz.status).toBe(201);
    tracker.businessIds.push(biz.json.id);
    const ofOwner = await send(owner.email);
    const trapped = ownEmail("trampa");
    const trap = await send(trapped, { website: "http://spam.example" });
    for (const r of [first, again, ofOwner, trap]) {
      expect(r.status).toBe(202);
      expect(r.json).toEqual({});
      expect(r.ms).toBeGreaterThanOrEqual(390);
    }
    expect(await rows(email)).toEqual([expect.objectContaining({ name: "Primera Persona", status: "nuevo" })]);
    expect(await rows(owner.email)).toHaveLength(0);
    expect(await rows(trapped)).toHaveLength(0);

    const pro = ownEmail("profe-pide");
    tracker.userIds.push(await createAccount(sql, { email: pro, canOwnBusiness: false }));
    await send(pro);
    expect(await rows(pro), "CA-02.5: profesional sí").toHaveLength(1);

    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const [row] = await rows(email);
    expect((await admin.api("POST", `/api/v1/admin/access-requests/${row!.id}/discard`, { body: { reason: "  abc  " } })).status).toBe(400);
    expect((await admin.api("POST", `/api/v1/admin/access-requests/${row!.id}/discard`, { body: { reason: "Motivo de prueba" } })).status).toBe(204);
    expect(await messagesTo(email), "CA-05.4: descartar no avisa").toHaveLength(0);
    await send(email, { name: "Vuelve" });
    expect((await rows(email)).map((r) => r.status), "CA-02.4").toEqual(["descartado", "nuevo"]);

    for (const [label, extra] of [
      ["nombre corto", { name: "a" }],
      ["nombre de 81", { name: "a".repeat(81) }],
      ["solo espacios", { businessName: "     " }],
      ["salto de línea", { name: "Ana\r\nBcc: x@example.com" }],
      ["byte nulo", { businessName: "Lo\u0000cal" }],
      ["rubro", { category: "taller" }],
      ["email", { email: "no-es-email" }],
      ["email de 255", { email: `${"a".repeat(64)}@${"b".repeat(186)}.com` }],
    ] as const) {
      const r = await send(ownEmail("malo"), extra);
      expect.soft(r.status, label).toBe(400);
    }
  });

  test("CA-02.8: 100 pedidos simultáneos con emails distintos dejan como máximo 30", async ({ browser, baseURL }, info) => {
    await resetAccessCap();
    const v = await person(browser, baseURL!, "masa", info);
    const emails = Array.from({ length: 100 }, (_, i) => ownEmail(`masa${i}`));
    const statuses = await v.page.evaluate(async (list) => {
      return Promise.all(
        list.map((email, i) =>
          fetch("/api/v1/access-requests", {
            method: "POST",
            headers: { "content-type": "application/json", "x-real-ip": `172.${16 + (i % 10)}.${i}.7` },
            body: JSON.stringify({ name: "En Masa", email, businessName: "Local", category: "otro", website: "" }),
          }).then((r) => r.status),
        ),
      );
    }, emails);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from access_request where email in ${sql(emails)}`;
    test.info().annotations.push({ type: "tope", description: `202=${statuses.filter((s) => s === 202).length} 429=${statuses.filter((s) => s === 429).length} filas=${n}` });
    expect(statuses.filter((s) => s === 202)).toHaveLength(30);
    expect(statuses.filter((s) => s === 429)).toHaveLength(70);
    expect(n).toBe(30);

    await v.page.goto("/registro");
    await v.page.getByLabel("Nombre y apellido").fill("Después Del Tope");
    await v.page.getByLabel("Email").fill(v.email);
    await v.page.getByLabel("Nombre del negocio").fill("Local");
    await v.page.getByRole("radio", { name: "Barbería" }).check();
    await v.page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(v.page.getByText("Estamos recibiendo muchos pedidos. Probá de nuevo en un rato.")).toBeVisible();
    await expect(v.page.getByLabel("Nombre del negocio"), "conserva lo escrito").toHaveValue("Local");
    await resetAccessCap();

    await v.context.setOffline(true);
    await v.page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(v.page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
    await expect(v.page.getByLabel("Nombre y apellido")).toHaveValue("Después Del Tope");
    await v.context.setOffline(false);
  });

  test("link: 24 h (bordes), un solo uso, doble activación, cancelado, reemplazado, email ajeno ignorado y errores que no lo gastan", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const guest = await person(browser, baseURL!, "link", info);

    const a = await invite(admin, ownEmail("borde"));
    const [{ hours }] = await sql<{ hours: number }[]>`
      select extract(epoch from (expires_at - last_sent_at))::float / 3600 as hours from owner_invitation where id = ${a.id}`;
    expect(hours).toBe(24);
    await sql`update owner_invitation set last_sent_at = now() - interval '23 hours 59 minutes', expires_at = now() + interval '1 minute' where id = ${a.id}`;
    expect((await preview(guest, a.token)).status, "23 h 59 min").toBe(200);
    await sql`update owner_invitation set last_sent_at = now() - interval '24 hours 1 minute', expires_at = now() - interval '1 minute' where id = ${a.id}`;
    const expired = await preview(guest, a.token);
    expect(expired.status, "24 h 1 min").toBe(404);
    expect((await activate(guest, a.token)).status).toBe(404);

    const email = ownEmail("doble");
    const b = await invite(admin, email);
    const weak = await activate(guest, b.token, { password: "corta" });
    expect(weak.status).toBe(400);
    const pwned = await activate(guest, b.token, { password: "clave-filtrada-qa-0001" });
    expect(pwned.status).toBe(400);
    expect(pwned.json.error.fields.password).toBeTruthy();
    expect((await activate(guest, b.token, { name: "x".repeat(81) })).status).toBe(400);
    expect((await activate(guest, b.token, { name: "  " })).status).toBe(400);
    expect(await userCount(email)).toBe(0);
    expect((await preview(guest, b.token)).status, "los errores no gastan la invitación").toBe(200);

    const other = ownEmail("colado");
    const statuses = await guest.page.evaluate(
      async ({ token, other, password }) =>
        Promise.all(
          [1, 2, 3].map((i) =>
            fetch(`/api/v1/owner-invitations/${token}/activate`, {
              method: "POST",
              headers: { "content-type": "application/json", "x-real-ip": `10.9.${i}.1` },
              body: JSON.stringify({ name: "Doble", password, email: other }),
            }).then((r) => r.status),
          ),
        ),
      { token: b.token, other, password: PASSWORD },
    );
    test.info().annotations.push({ type: "activaciones-simultaneas", description: statuses.join(",") });
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 200).every((s) => s === 404 || s === 400)).toBe(true);
    expect(await userCount(email)).toBe(1);
    expect(await userCount(other), "CA-09.3: el email enviado a mano se ignora").toBe(0);
    const [u] = await sql<{ v: boolean; c: boolean; s: boolean }[]>`
      select email_verified as v, can_own_business as c, is_super_admin as s from "user" where email = ${email}`;
    expect(u).toEqual({ v: true, c: true, s: false });
    expect(await messagesTo(email), "CA-09.1: sin email de verificación").toHaveLength(1);
    const used = await preview(guest, b.token);
    expect(used.status).toBe(404);
    expect(used.json).toEqual(expired.json);

    const c = await invite(admin, ownEmail("cancel"));
    expect((await admin.api("POST", `/api/v1/admin/owner-invitations/${c.id}/cancel`, { body: { reason: "Motivo de prueba" } })).status).toBe(204);
    expect((await preview(guest, c.token)).status).toBe(404);
    expect((await activate(guest, c.token)).status).toBe(404);
    for (const action of ["cancel", "resend"]) {
      const r = await admin.api("POST", `/api/v1/admin/owner-invitations/${c.id}/${action}`, action === "cancel" ? { body: { reason: "Motivo de prueba" } } : {});
      expect(r.json.error.code, `CA-07.5 ${action}`).toBe("NOT_PENDING");
    }
    expect((await admin.api("POST", `/api/v1/admin/owner-invitations/${b.id}/resend`)).json.error.code).toBe("NOT_PENDING");
  });

  test("reenvío: solo vale el último link y el cuarto en la hora se frena (CA-07.2, 07.3), por pantalla", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const guest = await person(browser, baseURL!, "reenvio", info);
    const email = ownEmail("reenviada");
    let { token } = await invite(admin, email);
    const all = [token];
    await admin.page.goto("/admin/invitaciones");
    const row = admin.page.locator(".fila-admin:visible", { hasText: email });
    for (let i = 0; i < 3; i += 1) {
      await row.getByRole("button", { name: /^Reenviar/ }).click();
      token = await mailToken(email, token);
      all.push(token);
    }
    await row.getByRole("button", { name: /^Reenviar/ }).click();
    await expect(admin.page.getByText("Ya enviamos un email hace poco. Esperá unos minutos para reenviar.")).toBeVisible();
    await axe(admin.page, "admin-reenvio-tope");
    expect((await messagesTo(email)).length).toBe(4);
    for (const old of all.slice(0, -1)) expect((await preview(guest, old)).status).toBe(404);
    expect((await preview(guest, token)).status).toBe(200);
  });

  test("CA-09.5: formulario abierto y mientras tanto se cancela, se reenvía o vence: no se crea nada y se ve la pantalla única", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    for (const how of ["cancel", "resend", "expire"] as const) {
      const guest = await person(browser, baseURL!, `abierto-${how}`, info);
      const inv = await invite(admin, guest.email, "Formulario Abierto");
      await guest.page.goto(`/invitacion-negocio/${inv.token}`);
      await guest.page.getByRole("button", { name: "Continuar" }).click();
      await guest.page.getByLabel("Elegí una contraseña").fill(PASSWORD);
      await guest.page.getByLabel("Repetí la contraseña").fill(PASSWORD);
      if (how === "expire") await sql`update owner_invitation set expires_at = now() - interval '1 minute' where id = ${inv.id}`;
      else {
        const r = await admin.api("POST", `/api/v1/admin/owner-invitations/${inv.id}/${how}`, how === "cancel" ? { body: { reason: "Motivo de prueba" } } : {});
        expect(r.status).toBeLessThan(300);
      }
      await guest.page.getByRole("button", { name: "Activar mi cuenta" }).click();
      await expect(guest.page.getByRole("heading", { name: INVALID }), how).toBeVisible();
      expect(await userCount(guest.email), how).toBe(0);
    }
  });

  test("CL-I12: sin conexión o error 500 al activar muestra el mensaje y la invitación sigue vigente", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const guest = await person(browser, baseURL!, "sin-red", info);
    const inv = await invite(admin, guest.email, "Sin Red");
    const page = guest.page;
    await page.goto(`/invitacion-negocio/${inv.token}`);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Elegí una contraseña").fill(PASSWORD);
    await page.getByLabel("Repetí la contraseña").fill(PASSWORD);
    await guest.context.setOffline(true);
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page.getByText("No pudimos completar la acción. Probá de nuevo.")).toBeVisible();
    await guest.context.setOffline(false);
    await page.route("**/activate", (r) => r.fulfill({ status: 500, body: "x" }));
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page.getByText("No pudimos completar la acción. Probá de nuevo.")).toBeVisible();
    await page.unroute("**/activate");
    expect(await userCount(guest.email)).toBe(0);
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page).toHaveURL(/\/panel\/alta$/);
  });

  test("HU-INV-10 y 12: profesional que pasa a dueño (contraseña olvidada incluida), dos negocios y tope de 3 en 24 h", async ({ browser, baseURL }, info) => {
    test.setTimeout(120_000);
    const boss = await person(browser, baseURL!, "jefe", info);
    await registerOwner(sql, boss, tracker, "Dueña Jefa");
    const biz = await boss.post("/api/v1/panel/business", { name: "Local Jefa", slug: `qa-jefa-${RUN}`, category: "unas", phone: "11 3333-0000" });
    expect(biz.status).toBe(201);
    tracker.businessIds.push(biz.json.id);
    const proId = (await boss.post("/api/v1/panel/professionals", { displayName: "Profe" })).json.id;
    const pro = await person(browser, baseURL!, "profe-duenio", info);
    expect((await boss.post(`/api/v1/panel/professionals/${proId}/invite`, { email: pro.email })).status).toBe(201);
    const invitation = linkIn(await waitForMessage(pro.email, "Te invitaron a Local Jefa").catch(() => waitForMessage(pro.email, "Te invitaron"))).split("/").at(-1)!;
    const up = await pro.api("POST", "/api/auth/sign-up/email", { body: { name: "Profe Real", email: pro.email, password: PASSWORD, invitationToken: invitation } });
    expect(up.status).toBe(200);
    tracker.userIds.push(up.json.user.id);
    await pro.page.goto(linkIn(await waitForMessage(pro.email, "Confirmá tu email")));
    expect((await pro.signIn()).status).toBe(200);
    expect((await pro.post(`/api/v1/invitations/${invitation}/accept`)).status).toBe(200);
    const blocked = await pro.post("/api/v1/panel/business", { name: "Colado", slug: `qa-colado-${RUN}`, category: "otro", phone: "11 3333-0000" });
    expect(blocked.status, "CA-13.4 / 01.6").toBe(403);
    expect(blocked.json.error.message).toBe("Para crear un negocio necesitás una invitación.");
    await pro.post("/api/auth/sign-out");

    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const sent = await admin.api("POST", "/api/v1/admin/owner-invitations", { body: { email: pro.email } });
    expect(sent.json.hasAccount).toBe(true);
    const mail = await waitForMessage(pro.email, "Te invitaron a BENi");
    expect(mail.text).toContain("Te habilitamos para crear tu negocio en BENi.");
    const token = linkIn(mail).split("/").at(-1)!;
    expect((await activate(pro, token)).json.error.code).toBe("ACCOUNT_EXISTS");

    const page = pro.page;
    await page.goto(`/invitacion-negocio/${token}`);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("link", { name: "Olvidé mi contraseña" }).click();
    await page.getByLabel("Email").fill(pro.email);
    await page.getByRole("button", { name: /Mandar|Enviar/ }).click();
    const reset = await waitForMessage(pro.email, "Restablecé tu contraseña");
    await page.goto(linkIn(reset));
    const fields = page.locator("input[type=password]");
    for (let i = 0; i < (await fields.count()); i += 1) await fields.nth(i).fill("clave-nueva-de-prueba-55");
    await page.getByRole("button", { name: /Cambiar|Guardar/ }).click();
    await expect(page).toHaveURL(/\/ingresar\?restablecida=1/);
    await page.goto(`/invitacion-negocio/${token}`);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("link", { name: "Ingresar" }).click();
    await page.getByLabel("Email").fill(pro.email);
    await page.getByLabel("Contraseña", { exact: true }).fill("clave-nueva-de-prueba-55");
    await page.getByRole("button", { name: "Ingresar", exact: true }).click();
    await page.getByRole("button", { name: "Aceptar invitación" }).click();
    await expect(page).toHaveURL(/\/panel\/alta$/);
    await page.getByLabel("Nombre del negocio").fill("Local Propio");
    await page.getByRole("radio", { name: "Estética" }).check();
    await page.getByLabel("Dirección de tu página").fill(`qa-propio-${RUN}`);
    await expect(page.getByText(`qa-propio-${RUN} está libre.`)).toBeVisible();
    await page.getByLabel("WhatsApp").fill("11 5555-0000");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page).toHaveURL(/\/panel\/agenda/);
    const me = (await pro.get("/api/v1/panel/me")).json;
    for (const m of me.memberships) if (m.role === "dueno") tracker.businessIds.push(m.businessId);
    expect(me.memberships.map((m: { role: string }) => m.role).sort()).toEqual(["dueno", "profesional"]);
    expect(me.user.name, "CA-10.2: el nombre no cambia").toBe("Profe Real");
    const switcher = await page.locator("select, [aria-haspopup], button, a").filter({ hasText: /Local Propio|Cambiar de negocio/ }).count();
    test.info().annotations.push({ type: "CA-10.6", description: `controles con el nombre del negocio activo: ${switcher}` });
    expect((await pro.put("/api/v1/panel/active-business", { businessId: biz.json.id })).status).toBe(200);

    for (const n of [2, 3]) {
      const r = await pro.post("/api/v1/panel/business", { name: `Propio ${n}`, slug: `qa-propio-${RUN}-${n}`, category: "otro", phone: "11 3333-0000" });
      expect(r.status, "CA-12.4").toBe(201);
      tracker.businessIds.push(r.json.id);
    }
    const fourth = await pro.post("/api/v1/panel/business", { name: "Cuarto", slug: `qa-propio-${RUN}-4`, category: "otro", phone: "11 3333-0000" });
    expect(fourth.status).toBeGreaterThanOrEqual(400);
    test.info().annotations.push({ type: "D-35", description: `${fourth.status} ${JSON.stringify(fourth.json)}` });
  });

  test("HU-INV-13: el profesional invitado crea su cuenta solo con su token y su email", async ({ browser, baseURL }, info) => {
    const v = await person(browser, baseURL!, "pro-token", info);
    const good = await allowSignUp(sql, v.email);
    const spent = ownEmail("pro-vencida");
    const expired = await allowSignUp(sql, spent);
    tracker.businessIds.push(good.businessId, expired.businessId);
    tracker.userIds.push(good.creatorId, expired.creatorId);
    await sql`update invitation set expires_at = now() - interval '1 minute' where business_id = ${expired.businessId}`;
    const signUp = (email: string, invitationToken?: string) =>
      v.api("POST", "/api/auth/sign-up/email", { body: { name: "Pro", email, password: PASSWORD, invitationToken }, headers: ip() });
    const results = [
      await signUp(v.email),
      await signUp(v.email, "x".repeat(43)),
      await signUp(v.email, expired.token),
      await signUp(spent, expired.token),
      await signUp(ownEmail("pro-ajeno"), good.token),
    ];
    for (const r of results) expect(r.status).toBe(403);
    expect(new Set(results.map((r) => JSON.stringify(r.json))).size).toBe(1);
    expect(await userCount(v.email)).toBe(0);
    const ok = await signUp(v.email.toUpperCase(), good.token);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const [u] = await sql<{ v: boolean; c: boolean }[]>`select email_verified as v, can_own_business as c from "user" where email = ${v.email}`;
    expect(u).toEqual({ v: false, c: false });
    expect((await v.signIn()).status, "PA-8: sigue verificando el email").toBe(403);
  });

  test("CA-03.4 y 03.5: quien no es super-admin ve 404 en todo; con contraseña sin segundo factor, nada", async ({ browser, baseURL }, info) => {
    const { actor: admin, sa } = await superAdmin(browser, baseURL!, info);
    const victim = ownEmail("victima");
    const inv = await invite(admin, victim);
    const request = ownEmail("pedido-victima");
    const [row] = await sql<{ id: string }[]>`
      insert into access_request (name, email, business_name, category) values ('V', ${request}, 'Local', 'otro') returning id`;
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/v1/admin/access-requests"],
      ["POST", `/api/v1/admin/access-requests/${row!.id}/invite`],
      ["POST", `/api/v1/admin/access-requests/${row!.id}/discard`, { reason: "Motivo de prueba" }],
      ["GET", "/api/v1/admin/owner-invitations?status=pendiente"],
      ["POST", "/api/v1/admin/owner-invitations", { email: ownEmail("colada") }],
      ["POST", `/api/v1/admin/owner-invitations/${inv.id}/resend`],
      ["POST", `/api/v1/admin/owner-invitations/${inv.id}/cancel`, { reason: "Motivo de prueba" }],
    ];
    const run = async (who: Actor, expected: number, label: string) => {
      for (const [method, url, body] of calls) {
        const r = await who.api(method, url, { body, headers: ip() });
        expect.soft(r.status, `${label} ${method} ${url}`).toBe(expected);
        expect.soft(JSON.stringify(r.json), `${label}: sin datos`).not.toContain("@example.com");
      }
    };
    const visitor = await person(browser, baseURL!, "nadie", info);
    await run(visitor, 404, "visitante");
    const owner = await person(browser, baseURL!, "duenio-curioso", info);
    await registerOwner(sql, owner, tracker);
    await run(owner, 404, "dueño");

    const half = await person(browser, baseURL!, "sin-2fa", info);
    const signed = await half.api("POST", "/api/auth/sign-in/email", { body: { email: admin.email, password: PASSWORD }, headers: ip() });
    expect(signed.json.twoFactorRedirect).toBe(true);
    const status = (await half.get("/api/v1/admin/access-requests")).status;
    expect([401, 404]).toContain(status);
    await run(half, status, "contraseña sin 2FA");
    expect((await half.get("/api/v1/panel/me")).status).toBe(401);
    expect((await sql`select id from owner_invitation where id = ${inv.id} and status = 'pendiente'`).length).toBe(1);
    const [{ denied }] = await sql<{ denied: number }[]>`
      select count(*)::int as denied from admin_audit_log where actor_user_id = ${owner.userId}`;
    expect(denied, "CA-16.3: intento registrado").toBeGreaterThan(0);

    await owner.page.goto("/admin");
    await expect(owner.page.getByRole("heading", { name: "No encontramos este negocio" })).toBeVisible();
    expect(sa.backupCodes).toHaveLength(10);
  });

  test("CA-03.3 y 03.6: cinco códigos malos frenan aunque después sea bueno; el código de respaldo sirve una sola vez", async ({ browser, baseURL }, info) => {
    test.setTimeout(120_000);
    const { actor: admin, sa } = await superAdmin(browser, baseURL!, info);
    const second = async (label: string) => {
      const who = await person(browser, baseURL!, label, info);
      const r = await who.api("POST", "/api/auth/sign-in/email", { body: { email: admin.email, password: PASSWORD }, headers: ip() });
      expect(r.json.twoFactorRedirect).toBe(true);
      return who;
    };
    const one = await second("respaldo-1");
    const code = sa.backupCodes[0]!;
    expect((await one.api("POST", "/api/auth/two-factor/verify-backup-code", { body: { code }, headers: ip() })).status).toBe(200);
    expect((await one.get("/api/v1/admin/access-requests")).status).toBe(200);
    const two = await second("respaldo-2");
    expect((await two.api("POST", "/api/auth/two-factor/verify-backup-code", { body: { code }, headers: ip() })).status).toBeGreaterThanOrEqual(400);
    expect((await two.get("/api/v1/panel/me")).status).toBe(401);

    const bad = await second("malos");
    const page = bad.page;
    await bad.context.clearCookies();
    await page.goto("/ingresar");
    await page.getByLabel("Email").fill(admin.email);
    await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Ingresar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Verificación en dos pasos" })).toBeVisible();
    const good = totpFromUri(sa.totpURI);
    const wrong = good === "000000" ? "111111" : "000000";
    const statuses: string[] = [];
    let n = 0;
    await page.route("**/api/auth/two-factor/**", (route) => route.continue({ headers: { ...route.request().headers(), "x-real-ip": `10.77.${(n += 1)}.1` } }));
    for (let i = 0; i < 6; i += 1) {
      const response = page.waitForResponse((r) => r.url().includes("/two-factor/verify-totp"));
      await page.getByLabel("Código de 6 números").fill(i === 5 ? totpFromUri(sa.totpURI) : wrong);
      await page.getByRole("button", { name: "Verificar" }).click();
      const r = await response;
      statuses.push(`${r.status()} ${(await r.json().catch(() => ({}))).code ?? ""}`);
      await expect(page.getByRole("button", { name: "Verificar" })).toBeEnabled();
    }
    test.info().annotations.push({ type: "bloqueo-2fa", description: statuses.join(" | ") });
    expect(statuses[5]).toContain("429");
    expect((await bad.get("/api/v1/panel/me")).status).toBe(401);
    const message = await page.locator("main").innerText();
    test.info().annotations.push({ type: "bloqueo-2fa-texto", description: message.replace(/\s+/g, " ") });
  });

  test("D-64: la sesión de super-admin vale 12 h desde el ingreso; con 12 h 1 min se vuelve a ingresar", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const userId = admin.userId;
    await sql`update session set created_at = now() - interval '11 hours 59 minutes' where user_id = ${userId}`;
    expect((await admin.get("/api/v1/admin/access-requests")).status).toBe(200);
    await sql`update session set created_at = now() - interval '12 hours 1 minute' where user_id = ${userId}`;
    expect((await admin.get("/api/v1/admin/access-requests")).status).toBe(401);
    expect((await admin.post("/api/v1/admin/owner-invitations", { email: ownEmail("tarde") })).status).toBe(401);
    await admin.page.goto("/admin");
    await expect(admin.page).toHaveURL(/\/ingresar/);
  });

  test("CA-05/06/07.6/16: reglas de invitar, email que no sale, datos del público escapados y auditoría sin links", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const email = ownEmail("cruce");
    const [row] = await sql<{ id: string }[]>`
      insert into access_request (name, email, business_name, category)
      values ('<img src=x onerror=alert(1)>', ${email}, '<b>Local</b> "comillas"', 'otro') returning id`;
    const direct = await admin.api("POST", "/api/v1/admin/owner-invitations", { body: { email: email.toUpperCase() } });
    expect(direct.status).toBe(201);
    const [after] = await sql<{ status: string; inv: string }[]>`select status::text as status, owner_invitation_id as inv from access_request where id = ${row!.id}`;
    expect(after, "CA-06.7").toEqual({ status: "invitado", inv: direct.json.id });
    const mail = await waitForMessage(email, "Te invitaron a BENi");
    expect(mail.html).not.toContain("<img src=x");
    expect((await admin.api("POST", "/api/v1/admin/owner-invitations", { body: { email } })).json.error.code).toBe("INVITATION_EXISTS");
    expect((await admin.api("POST", `/api/v1/admin/access-requests/${row!.id}/invite`)).json.error.code).toBe("ALREADY_RESOLVED");

    let dialogs = 0;
    admin.page.on("dialog", (d) => {
      dialogs += 1;
      void d.dismiss();
    });
    await admin.page.goto("/admin");
    await admin.page.getByRole("button", { name: /^Invitados/ }).click();
    await expect(admin.page.locator(".fila-admin:visible", { hasText: email })).toContainText("<img src=x onerror=alert(1)>");
    expect(dialogs).toBe(0);

    const [again] = await sql<{ id: string }[]>`
      insert into access_request (name, email, business_name, category) values ('Otra vez', ${email}, 'Local', 'otro') returning id`;
    expect((await admin.api("POST", `/api/v1/admin/access-requests/${again!.id}/invite`)).json.error.code, "CA-05.6").toBe("INVITATION_EXISTS");
    expect((await sql`select id from access_request where id = ${again!.id} and status = 'nuevo'`).length).toBe(1);

    const parallel = ownEmail("paralela");
    const statuses = await admin.page.evaluate(
      async (email) =>
        Promise.all(
          [1, 2, 3, 4].map(() =>
            fetch("/api/v1/admin/owner-invitations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) }).then((r) => r.status),
          ),
        ),
      parallel,
    );
    expect(statuses.sort(), "CA-06.8").toEqual([201, 409, 409, 409]);
    expect((await messagesTo(parallel)).length).toBe(1);

    const failing = ownEmail("no-sale");
    const outbox = path.join(process.cwd(), ".data", "outbox");
    const backup = `${outbox}.qa-bak`;
    await admin.page.goto("/admin/invitaciones");
    await admin.page.getByRole("button", { name: "Invitar por email" }).click();
    await admin.page.getByRole("dialog").getByLabel("Email").fill(failing);
    await mkdir(outbox, { recursive: true });
    await rename(outbox, backup);
    try {
      await writeFile(outbox, "bloqueo de QA");
      await admin.page.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
      await expect(admin.page.getByText("No pudimos enviar el email. Probá reenviar.").first()).toBeVisible();
      await expect(admin.page.getByText(`Invitación enviada a ${failing}.`)).toHaveCount(0);
    } finally {
      await rm(outbox, { force: true });
      await rename(backup, outbox);
    }
    await admin.page.reload();
    const failedRow = admin.page.locator(".fila-admin:visible", { hasText: failing });
    await expect(failedRow).toContainText("No se pudo enviar");
    await failedRow.getByRole("button", { name: /^Reenviar/ }).click();
    await expect(admin.page.getByText(`Invitación enviada a ${failing}.`)).toBeVisible();
    await expect(failedRow).toContainText("Pendiente");

    const token = linkIn(mail).split("/").at(-1)!;
    const guest = await person(browser, baseURL!, "audita", info);
    expect((await activate(guest, token)).status).toBe(200);
    const audit = await sql<{ action: string; actor_user_id: string; t: string }[]>`
      select action, actor_user_id, coalesce(before::text, '') || coalesce(after::text, '') as t from admin_audit_log
      where target_id in ${sql([direct.json.id, row!.id])} order by id`;
    expect(audit.map((a) => a.action).sort()).toEqual(["access_request.invite", "owner_invitation.accept", "owner_invitation.create"]);
    const dump = JSON.stringify(audit);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain("invitacion-negocio");
    expect(dump).not.toContain(PASSWORD);
    await expect(sql`delete from admin_audit_log where target_id = ${direct.json.id}`).rejects.toThrow();
  });

  test("HU-INV-14: cuentas existentes ingresan y recuperan; reset de un email invitado no crea ni revela", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const v = await person(browser, baseURL!, "reset", info);
    const invited = ownEmail("invitado-reset");
    const inv = await invite(admin, invited);
    const existing = ownEmail("cuenta-vieja");
    tracker.userIds.push(await createAccount(sql, { email: existing, emailVerified: false, canOwnBusiness: true }));
    const ask = (email: string) =>
      v.api("POST", "/api/auth/request-password-reset", { body: { email, redirectTo: `${baseURL}/ingresar/restablecer` }, headers: ip() });
    const a = await ask(invited);
    const b = await ask(existing);
    const c = await ask(ownEmail("inexistente"));
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(a.json).toEqual(b.json);
    expect(a.json).toEqual(c.json);
    await waitForMessage(existing, "Restablecé tu contraseña");
    expect((await messagesTo(invited)).length, "solo la invitación").toBe(1);
    expect(await userCount(invited)).toBe(0);
    expect((await preview(v, inv.token)).status).toBe(200);

    const sign = () => v.api("POST", "/api/auth/sign-in/email", { body: { email: existing, password: PASSWORD }, headers: ip() });
    expect((await sign()).json.code).toBe("EMAIL_NOT_VERIFIED");
    await v.page.goto("/ingresar");
    await v.page.getByLabel("Email").fill(existing);
    await v.page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
    await v.page.getByRole("button", { name: "Ingresar", exact: true }).click();
    await v.page.getByRole("button", { name: "Mandarme el link de nuevo" }).click();
    const verification = await waitForMessage(existing, "Confirmá tu email");
    await v.page.goto(linkIn(verification));
    expect((await sign()).status, "CA-14.3").toBe(200);
  });

  test("500 pedidos: la lista carga en 2 s o menos y los textos largos no desbordan a 360 px", async ({ browser, baseURL }, info) => {
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const long = "Sinespacios".repeat(8).slice(0, 80);
    const longEmail = `${"a".repeat(60)}-${RUN}@${"dominio".repeat(12).slice(0, 60)}.example.com`;
    const ids = await sql<{ id: string }[]>`
      insert into access_request (name, email, business_name, category)
      select 'Carga ' || i, 'qa-carga-' || ${RUN} || '-' || i || '@example.com', 'Local ' || i, 'otro' from generate_series(1, 499) i
      returning id`;
    try {
      await sql`insert into access_request (name, email, business_name, category) values (${long}, ${longEmail}, ${long}, 'pestanas_cejas')`;
      const t = Date.now();
      await admin.page.goto("/admin");
      await expect(admin.page.locator(".fila-admin:visible", { hasText: longEmail })).toBeVisible();
      const ms = Date.now() - t;
      test.info().annotations.push({ type: "rendimiento", description: `/admin con 500 pedidos: ${ms} ms (next start local, escritorio, sin throttling)` });
      expect.soft(ms).toBeLessThanOrEqual(2000);
      await at360(admin.page, "admin-pedidos texto largo");
      await admin.page.setViewportSize({ width: 360, height: 700 });
      await admin.page.locator(".fila-admin:visible", { hasText: longEmail }).getByRole("button", { name: /^Invitar/ }).click();
      await at360(admin.page, "dialogo invitar texto largo");
      await admin.page.setViewportSize({ width: 360, height: 700 });
      const box = await admin.page.getByRole("dialog").evaluate((d) => ({ s: d.scrollWidth, c: d.clientWidth }));
      expect.soft(box.s, "diálogo sin scroll horizontal").toBeLessThanOrEqual(box.c);
      await admin.page.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
      await expect(admin.page.getByText(/Invitación enviada a/)).toBeVisible();
      const token = await mailToken(longEmail);
      const guest = await person(browser, baseURL!, "largo", info);
      await guest.page.setViewportSize({ width: 360, height: 700 });
      await guest.page.goto(`/invitacion-negocio/${token}`);
      await guest.page.getByRole("button", { name: "Continuar" }).click();
      await expect(guest.page.getByLabel("Nombre y apellido")).toHaveValue(long);
      await at360(guest.page, "crear cuenta texto largo");
    } finally {
      await sql`delete from access_request where id in ${sql(ids.map((i) => i.id))}`;
    }
  });

  /* Defectos abiertos. `test.fail` los deja corriendo: cuando se corrijan, Playwright los marca en rojo
     ("esperaba fallar") y hay que quitar la marca. Detalle en docs/qa/invitaciones-duenos.md. */

  test("QAI-01: el aviso 'Invitación enviada a {email}' no desborda a 360 px", async ({ browser, baseURL }, info) => {
    test.fail(true, "QAI-01 abierto (Frontend): el email del aviso no corta");
    const { actor: admin } = await superAdmin(browser, baseURL!, info);
    const usualEmail = `maria.fernanda.gonzalez.barberia.${RUN}@gmail.example.com`;
    tracker.emails.push(usualEmail);
    await admin.page.setViewportSize({ width: 360, height: 700 });
    await admin.page.goto("/admin/invitaciones");
    await admin.page.getByRole("button", { name: "Invitar por email" }).click();
    await admin.page.getByRole("dialog").getByLabel("Email").fill(usualEmail);
    await admin.page.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
    await expect(admin.page.getByText(`Invitación enviada a ${usualEmail}.`)).toBeVisible();
    await admin.page.screenshot({ path: path.join("docs", "evidencia", "invitaciones-qa-aviso-360-email-comun.png") });
    const size = await admin.page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
    test.info().annotations.push({ type: "desborde", description: `email de ${usualEmail.length} caracteres: documento ${size.doc} px, ventana ${size.win} px` });
    expect(size.doc).toBeLessThanOrEqual(size.win);
  });

  test("QAI-02: los errores de 'Solicitar acceso' se anuncian (spec 5.3)", async ({ browser, baseURL }, info) => {
    test.fail(true, "QAI-02 abierto (Frontend): ni región viva ni foco al campo con error");
    const v = await person(browser, baseURL!, "anuncio", info);
    await v.page.goto("/registro");
    await v.page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(v.page.getByLabel("Nombre y apellido")).toHaveAttribute("aria-invalid", "true");
    const announced = await v.page.evaluate(
      () =>
        document.activeElement?.getAttribute("aria-invalid") === "true" ||
        [...document.querySelectorAll("[role=alert],[aria-live=assertive],[aria-live=polite]")].some((n) => (n.textContent ?? "").trim() !== ""),
    );
    expect(announced).toBe(true);
  });
});
