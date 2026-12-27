// Reproduce QA8-01: abre el detalle de un turno (toque y URL directa) y cuenta los diálogos a los 2,5 s.
// Uso: node detalle-en-dev.mjs <repo> <url base>. Requiere la copia de la guía ya recorrida (guia-etapa-8.mjs).
// En `npm run dev` da 0; en `npm run build && npm start` da 1.
import { createRequire } from "node:module";
import path from "node:path";

const [repo, base = "http://127.0.0.1:3135"] = process.argv.slice(2);
const { chromium } = createRequire(path.join(repo, "package.json"))("@playwright/test");
const browser = await chromium.launch();
for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const movil = vp.width < 500;
  const page = await (await browser.newContext({ baseURL: base, viewport: vp, isMobile: movil, hasTouch: movil })).newPage();
  await page.goto("/ingresar");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill("amigo@example.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("clave-del-amigo-qa-5521");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.waitForURL(/\/panel/);
  const dia = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  await page.goto(`/panel/agenda?dia=${dia}`);
  const turno = page.locator("[data-agenda-lista] [data-turno]").filter({ visible: true }).first();
  await turno.waitFor();
  await page.waitForLoadState("networkidle");
  const id = await turno.getAttribute("data-turno");
  await turno.click();
  await page.waitForTimeout(2500);
  console.log(`ancho ${vp.width}, toque en el turno: diálogos=${await page.getByRole("dialog").count()}`);
  await page.goto(`/panel/agenda?dia=${dia}&turno=${id}`);
  await page.waitForTimeout(4000);
  console.log(`ancho ${vp.width}, URL directa: diálogos=${await page.getByRole("dialog").count()} url=${page.url().replace(base, "")}`);
}
await browser.close();
