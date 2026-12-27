import { createHash, randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { Actor, ipFor, PASSWORD } from "../support/actor";
import type { Sql, Tracker } from "../support/db";
import { createAccount } from "../support/owners";

export { PASSWORD };

export const RUN = Date.now().toString(36);

/** Contexto con una IP propia por persona: los límites de auth por IP no se pisan entre pruebas. */
export async function nuevaPersona(browser: Browser, baseURL: string, label: string, testInfo: TestInfo) {
  const email = `fe-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const use = testInfo.project.use;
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
  await context.addInitScript(() => {
    // Indicador de next dev: tapa el pie del menú lateral. No existe en el build de producción.
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal{display:none!important}";
      document.head.append(style);
    });
  });
  const page = await context.newPage();
  const actor = new Actor(label, email, context, page);
  actor.ip = ipFor(`${label}-${testInfo.project.name}`);
  await context.route("**/api/**", (route) => {
    const headers = route.request().headers();
    if (!headers["x-real-ip"]) headers["x-real-ip"] = actor.ip;
    return route.continue({ headers });
  });
  return actor;
}

export interface InvitacionDeDueno {
  id: string;
  token: string;
  path: string;
}

/**
 * Invitación de dueño escrita directo en la base, con un token conocido (el servidor guarda solo su
 * SHA-256). Sirve para los estados que no se pueden provocar desde la pantalla (vencida, aceptada,
 * "no se pudo enviar"). `creadorId` es el usuario que figura como quien invitó.
 */
export async function invitacionDeDueno(
  sql: Sql,
  datos: {
    email: string;
    creadorId: string;
    name?: string | null;
    businessName?: string | null;
    category?: string | null;
    vence?: Date;
    status?: "pendiente" | "aceptada" | "cancelada";
    sendStatus?: "enviado" | "fallido";
  },
): Promise<InvitacionDeDueno> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const vence = datos.vence ?? new Date(Date.now() + 24 * 60 * 60 * 1000);
  const [row] = await sql<{ id: string }[]>`
    insert into owner_invitation (email, name, business_name, category, token_hash, status, send_status, expires_at, last_sent_at, created_by,
      cancelled_at, cancel_reason, accepted_at)
    values (${datos.email.toLowerCase()}, ${datos.name ?? null}, ${datos.businessName ?? null}, ${datos.category ?? null}, ${tokenHash},
      ${datos.status ?? "pendiente"}, ${datos.sendStatus ?? "enviado"}, ${vence}, ${new Date(vence.getTime() - 24 * 60 * 60 * 1000)},
      ${datos.creadorId}, ${datos.status === "cancelada" ? new Date() : null}, ${datos.status === "cancelada" ? "Cargada por la prueba" : null},
      ${datos.status === "aceptada" ? new Date() : null})
    returning id`;
  return { id: row!.id, token, path: `/invitacion-negocio/${token}` };
}

/** Usuario que figura como quien creó invitaciones de prueba. */
export async function creadorDeInvitaciones(sql: Sql, tracker: Tracker): Promise<string> {
  const id = await createAccount(sql, { email: `fe-creador-${randomUUID().slice(0, 8)}@example.com`, canOwnBusiness: false, isSuperAdmin: true });
  tracker.userIds.push(id);
  return id;
}

/**
 * Pedidos e invitaciones de dueño de la prueba: hay que borrarlos antes que a los usuarios
 * (`access_request.resolved_by` y `owner_invitation.created_by` apuntan a `user`). Solo por email o por id.
 */
export async function limpiarInvitaciones(sql: Sql, tracker: Tracker, emails: string[]) {
  const lower = emails.map((e) => e.toLowerCase());
  if (lower.length > 0) {
    await sql`delete from access_request where email in ${sql(lower)}`;
    await sql`delete from owner_invitation where email in ${sql(lower)}`;
  }
  if (tracker.userIds.length > 0) {
    await sql`delete from access_request where resolved_by in ${sql(tracker.userIds)}`;
    await sql`delete from owner_invitation where created_by in ${sql(tracker.userIds)}`;
    await sql`delete from two_factor where user_id in ${sql(tracker.userIds)}`;
  }
}

/**
 * Alta de un dueño por pantalla (D-61: el registro está cerrado): invitación en la base, link,
 * "Continuar", "Creá tu cuenta" y "Activar mi cuenta". Queda con sesión en `/panel/alta`.
 */
export async function registrarseYEntrar(page: Page, actor: Actor, tracker: Tracker, nombre: string, sql: Sql) {
  const creador = await creadorDeInvitaciones(sql, tracker);
  const invitacion = await invitacionDeDueno(sql, { email: actor.email, creadorId: creador, name: nombre });
  await page.goto(invitacion.path);
  await expect(page.getByRole("heading", { name: "Te invitaron a BENi" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(actor.email.toLowerCase());
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(nombre);
  await page.getByLabel("Elegí una contraseña").fill(PASSWORD);
  await page.getByLabel("Repetí la contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Activar mi cuenta" }).click();
}

export async function idDeUsuario(actor: Actor): Promise<string> {
  const me = await actor.get("/api/v1/panel/me");
  expect(me.status).toBe(200);
  return me.json.user.id as string;
}

/** Violaciones serias o críticas de axe (WCAG 2.x A/AA). */
export async function revisarAxe(page: Page, pantalla: string) {
  // A mitad de un fundido axe mide el contraste con la opacidad parcial: se espera a que terminen.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const graves = result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  expect(graves, `${pantalla}: violaciones serias de axe`).toEqual([]);
  await textoRojoSobrePaper(page, pantalla);
  return result.violations.length;
}

/**
 * QA-E6-01: todo texto rojo (#e7000b) visible se apoya en paper (#fff, 4,77:1).
 * El fondo efectivo es el primer fondo opaco subiendo por los ancestros.
 */
export async function textoRojoSobrePaper(page: Page, pantalla: string) {
  const fuera = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (getComputedStyle(el).color !== "rgb(231, 0, 11)") continue;
      const conTexto = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
      if (!conTexto || el.getBoundingClientRect().width === 0) continue;
      let fondo = "rgb(255, 255, 255)";
      for (let a: HTMLElement | null = el; a; a = a.parentElement) {
        const bg = getComputedStyle(a).backgroundColor;
        if (bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
          fondo = bg;
          break;
        }
      }
      if (fondo !== "rgb(255, 255, 255)") out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}" sobre ${fondo}`);
    }
    return out;
  });
  expect(fuera, `${pantalla}: texto rojo fuera de paper`).toEqual([]);
}

/**
 * Sin scroll horizontal: nada se sale del ancho de la pantalla. Se compara con el ancho del viewport
 * pedido y con clientWidth: en la emulación de celular (isMobile) innerWidth crece con el contenido.
 */
export async function sinDesborde(page: Page, pantalla: string) {
  const pedido = page.viewportSize()?.width ?? Number.POSITIVE_INFINITY;
  const { scroll, ancho } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, ancho: document.documentElement.clientWidth }));
  expect(ancho, `${pantalla}: ancho del layout`).toBeLessThanOrEqual(pedido);
  expect(scroll, `${pantalla}: ancho del documento`).toBeLessThanOrEqual(ancho);
}

/** Objetivos táctiles de 44px o más dentro del contenido (botones, campos y links con forma de botón). */
export async function objetivos44(page: Page, pantalla: string) {
  const chicos = await page.evaluate(() => {
    const out: string[] = [];
    const nodes = document.querySelectorAll<HTMLElement>(
      "main button, main .btn, main input:not([type=hidden]):not(.sr-only), main select, main textarea, .app-tabs a, .app-cabecera a, .app-cabecera button",
    );
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest("[aria-hidden=true]")) continue;
      if (el.matches("input[type=checkbox], input[type=radio]")) {
        const label = el.closest("label");
        const lr = label?.getBoundingClientRect();
        if (lr && lr.height >= 44) continue;
        if (el.closest(".opcion-chip")) continue;
      }
      if (r.height < 44 - 0.5) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.height)}px`);
    }
    return out;
  });
  expect(chicos, `${pantalla}: objetivos de menos de 44px`).toEqual([]);
}

/** Decisión 6: campos del panel en 16px en el celular. */
export async function campos16(page: Page, pantalla: string) {
  const tamanos = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main .control")]
      .filter((el) => el.getBoundingClientRect().height > 0)
      .map((el) => getComputedStyle(el).fontSize),
  );
  for (const t of tamanos) expect(t, `${pantalla}: tamaño de campo`).toBe("16px");
}

export async function cerrar(...contexts: (BrowserContext | undefined)[]) {
  for (const c of contexts) await c?.close();
}
