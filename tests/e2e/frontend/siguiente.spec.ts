import { expect, test, type Page } from "@playwright/test";
import type { Actor } from "../support/actor";
import { registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { nuevaPersona, PASSWORD, RUN } from "./ayuda";

/** SEG-E6-01: `?siguiente=` nunca saca al usuario del dominio de BENi; los destinos propios se respetan. */

const tracker = new Tracker();
let sql: Sql;
const actores: Actor[] = [];

test.describe.configure({ mode: "default" });
test.skip(({ isMobile }) => isMobile, "lógica de redirección: una vez, en escritorio");

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

/** Cualquier pedido a un host ajeno se corta y se anota: si aparece uno, hubo open redirect. */
async function vigilarSalidas(actor: Actor): Promise<string[]> {
  const salidas: string[] = [];
  await actor.context.route(
    (url) => url.hostname === "evil.example",
    (route) => {
      salidas.push(route.request().url());
      return route.abort();
    },
  );
  return salidas;
}

const enPanel = (origen: string) => (url: URL) =>
  url.origin === origen && /^\/panel(\/|$)/.test(url.pathname) && !url.pathname.startsWith("/panel/elegir");

/** Espera a que el redirect se resuelva: o salió hacia evil.example (falla) o quedó en /panel. */
async function esperarDestino(page: Page, salidas: string[], origen: string, payload: string) {
  await expect.poll(() => salidas.length > 0 || enPanel(origen)(new URL(page.url())), { message: payload }).toBe(true);
  expect(salidas, `pedidos a un host ajeno con ${payload}`).toEqual([]);
  await expect(page, payload).toHaveURL(enPanel(origen));
}

async function ingresarCon(page: Page, actor: Actor, siguiente: string) {
  await actor.context.clearCookies();
  await page.goto(`/ingresar?siguiente=${encodeURIComponent(siguiente)}`);
  await page.getByLabel("Email").fill(actor.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
}

const MALICIOSOS = ["/..//evil.example/robo", "/%2e%2e//evil.example/robo", "/%5C%5Cevil.example/robo"];

test("ingresar con `siguiente` malicioso termina en /panel, dentro de BENi", async ({ browser, baseURL }, testInfo) => {
  const persona = await nuevaPersona(browser, baseURL!, "sig-mal", testInfo);
  actores.push(persona);
  const salidas = await vigilarSalidas(persona);
  await persona.page.goto("/");
  await registerOwner(sql, persona, tracker, "Persona Redirección");
  const origen = new URL(baseURL!).origin;

  for (const payload of MALICIOSOS) {
    await ingresarCon(persona.page, persona, payload);
    await esperarDestino(persona.page, salidas, origen, payload);
  }
});

test("ingresar con `siguiente=/invitacion/x` vuelve a esa invitación", async ({ browser, baseURL }, testInfo) => {
  const persona = await nuevaPersona(browser, baseURL!, "sig-ok", testInfo);
  actores.push(persona);
  await persona.page.goto("/");
  await registerOwner(sql, persona, tracker, "Persona Invitada");

  await ingresarCon(persona.page, persona, "/invitacion/x");
  await expect(persona.page).toHaveURL(`${new URL(baseURL!).origin}/invitacion/x`);
});

test("/panel/elegir con `siguiente` malicioso abre /panel al elegir negocio", async ({ browser, baseURL }, testInfo) => {
  const dueno = await nuevaPersona(browser, baseURL!, "sig-elegir", testInfo);
  actores.push(dueno);
  const salidas = await vigilarSalidas(dueno);
  await dueno.page.goto("/");
  await registerOwner(sql, dueno, tracker, "Dueño Dos Locales");
  for (const [n, nombre] of [
    [1, "Ombú Barbería"],
    [2, "Ombú Palermo"],
  ] as const) {
    const b = await dueno.post("/api/v1/panel/business", { name: nombre, slug: `fe-sig${n}-${RUN}`, category: "barberia", phone: "11 4444-0000" });
    expect(b.status).toBe(201);
    tracker.businessIds.push(b.json.id);
  }

  await dueno.page.goto(`/panel/elegir?siguiente=${encodeURIComponent("/..//evil.example/robo")}`);
  await dueno.page.getByRole("button", { name: /Ombú Palermo/ }).click();
  await esperarDestino(dueno.page, salidas, new URL(baseURL!).origin, "/panel/elegir?siguiente=/..//evil.example/robo");
});
