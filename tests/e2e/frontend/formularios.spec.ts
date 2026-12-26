import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import {
  creadorDeInvitaciones,
  idDeUsuario,
  invitacionDeDueno,
  limpiarInvitaciones,
  nuevaPersona,
  PASSWORD,
  registrarseYEntrar,
  revisarAxe,
} from "./ayuda";

/**
 * QAI-02 (§5.3): al enviar con errores, el foco va al primer campo inválido, el error queda asociado
 * (aria-invalid y aria-describedby) y una región viva anuncia cuántos campos hay que revisar.
 * Lo resuelve `Formulario` (src/ui/components.tsx) para todos los formularios.
 */

const tracker = new Tracker();
let sql: Sql;
const actores: Actor[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  await limpiarInvitaciones(
    sql,
    tracker,
    actores.map((a) => a.email),
  );
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

function anuncio(page: Page) {
  return page.getByRole("status").filter({ hasText: /para revisar\.$/ });
}

async function errorAsociado(campo: Locator, texto: string | RegExp) {
  await expect(campo).toHaveAttribute("aria-invalid", "true");
  const ids = (await campo.getAttribute("aria-describedby"))?.split(" ") ?? [];
  expect(ids.length, "aria-describedby").toBeGreaterThan(0);
  const textos = await Promise.all(ids.map((id) => campo.page().locator(`[id="${id}"]`).innerText()));
  expect(textos.join(" | ")).toMatch(texto);
}

test("cuenta: Solicitar acceso enfoca el primer error, lo asocia y lo anuncia; también un grupo de opciones", async ({ browser, baseURL }, testInfo) => {
  const v = await nuevaPersona(browser, baseURL!, "form-pedido", testInfo);
  actores.push(v);
  const page = v.page;
  await page.goto("/registro");
  await expect(anuncio(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByLabel("Nombre y apellido")).toBeFocused();
  await expect(anuncio(page)).toHaveText("Hay 4 campos para revisar.");
  await errorAsociado(page.getByLabel("Nombre y apellido"), /nombre y apellido/);
  await errorAsociado(page.getByLabel("Email"), "Ingresá un email válido.");
  await errorAsociado(page.getByRole("group", { name: "Rubro" }), "Elegí un rubro.");
  await revisarAxe(page, "solicitar acceso con errores");

  await page.getByLabel("Nombre y apellido").fill("Mariela Ríos");
  await page.getByLabel("Email").fill(v.email);
  await page.getByLabel("Nombre del negocio").fill("Barbería Ríos");
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByRole("group", { name: "Rubro" }).getByRole("radio").first()).toBeFocused();
  await expect(anuncio(page)).toHaveText("Hay 1 campo para revisar.");
  await expect(page.getByLabel("Nombre y apellido")).not.toHaveAttribute("aria-invalid", "true");
});

test("cuenta: crear la cuenta desde la invitación anuncia el error que vuelve del servidor", async ({ browser, baseURL }, testInfo) => {
  const v = await nuevaPersona(browser, baseURL!, "form-cuenta", testInfo);
  actores.push(v);
  const page = v.page;
  const creador = await creadorDeInvitaciones(sql, tracker);
  const invitacion = await invitacionDeDueno(sql, { email: v.email, creadorId: creador, name: "Ana Paz" });
  await page.goto(invitacion.path);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Creá tu cuenta" })).toBeVisible();

  await page.getByLabel("Nombre y apellido").fill("");
  await page.getByRole("button", { name: "Activar mi cuenta" }).click();
  await expect(page.getByLabel("Nombre y apellido")).toBeFocused();
  await expect(anuncio(page)).toHaveText("Hay 2 campos para revisar.");
  await errorAsociado(page.getByLabel("Nombre y apellido"), /nombre y apellido/);
  await errorAsociado(page.getByLabel("Elegí una contraseña"), "Usá 10 caracteres o más.");
  await revisarAxe(page, "crear cuenta con errores");

  await page.getByLabel("Nombre y apellido").fill("Ana Paz");
  await page.getByLabel("Elegí una contraseña").fill("clave-filtrada-qa-0001");
  await page.getByLabel("Repetí la contraseña").fill("clave-filtrada-qa-0001");
  await page.getByRole("button", { name: "Activar mi cuenta" }).click();
  await expect(page.getByLabel("Elegí una contraseña")).toBeFocused();
  await expect(anuncio(page)).toHaveText("Hay 1 campo para revisar.");
  await expect(page.getByLabel("Elegí una contraseña")).toHaveAttribute("aria-invalid", "true");

  await page.getByLabel("Elegí una contraseña").fill(PASSWORD);
  await page.getByLabel("Repetí la contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Activar mi cuenta" }).click();
  await expect(page).toHaveURL(/\/panel\/alta$/);
  tracker.userIds.push(await idDeUsuario(v));
});

test("panel: el alta del negocio enfoca el primer error y lo anuncia", async ({ browser, baseURL }, testInfo) => {
  const v = await nuevaPersona(browser, baseURL!, "form-alta", testInfo);
  actores.push(v);
  const page = v.page;
  await registrarseYEntrar(page, v, tracker, "Bruno Sosa", sql);
  await expect(page).toHaveURL(/\/panel\/alta$/);
  tracker.userIds.push(await idDeUsuario(v));
  await expect(page.getByRole("heading", { name: "Contanos de tu negocio" })).toBeVisible();

  await page.getByRole("button", { name: "Crear mi negocio" }).click();
  await expect(page.getByLabel("Nombre del negocio")).toBeFocused();
  await expect(anuncio(page)).toHaveText(/^Hay [2-9] campos para revisar\.$/);
  await errorAsociado(page.getByLabel("Nombre del negocio"), /.+/);
  await errorAsociado(page.getByRole("group", { name: "Rubro" }), /rubro/i);
  await revisarAxe(page, "alta del negocio con errores");

  await page.getByLabel("Nombre del negocio").fill("Barbería Sosa");
  await page.getByRole("button", { name: "Crear mi negocio" }).click();
  await expect(page.getByRole("group", { name: "Rubro" }).getByRole("radio").first()).toBeFocused();
  await expect(anuncio(page)).toHaveText("Hay 1 campo para revisar.");
  await revisarAxe(page, "alta del negocio, falta el rubro");
});
