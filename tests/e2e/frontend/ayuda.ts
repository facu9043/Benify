import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { Actor, ipFor, PASSWORD } from "../support/actor";
import type { Tracker } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";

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

/** Registro por pantalla, verificación con el link de la bandeja local e ingreso por pantalla. */
export async function registrarseYEntrar(page: Page, actor: Actor, tracker: Tracker, nombre: string) {
  await page.goto("/registro");
  await page.getByLabel("Tu nombre").fill(nombre);
  await page.getByLabel("Email").fill(actor.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(page).toHaveURL(/\/registro\/revisa-tu-email/);
  await expect(page.getByRole("heading", { name: "Revisá tu email" })).toBeVisible();
  await expect(page.getByText(actor.email)).toBeVisible();

  const mensaje = await waitForMessage(actor.email, "Confirmá tu email");
  tracker.files.push(mensaje.file);
  await page.goto(linkIn(mensaje));
  await expect(page).toHaveURL(/\/ingresar\?verificado=1/);
  await expect(page.getByText("Tu email quedó confirmado")).toBeVisible();

  await page.getByLabel("Email").fill(actor.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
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

/** Sin scroll horizontal: nada se sale del ancho de la pantalla. */
export async function sinDesborde(page: Page, pantalla: string) {
  const { scroll, ancho } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, ancho: window.innerWidth }));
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
