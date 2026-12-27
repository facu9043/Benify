import { expect, test } from "@playwright/test";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { idDeUsuario, limpiarInvitaciones, nuevaPersona, registrarseYEntrar, RUN } from "./ayuda";

const tracker = new Tracker();
let sql: Sql;
let actor: Actor | undefined;

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  await actor?.context.close();
  await limpiarInvitaciones(sql, tracker, actor ? [actor.email] : []);
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

test("registro, verificación, alta, marca, servicio, horario, bloqueo y equipo por pantalla", async ({ browser, baseURL }, testInfo) => {
  const sufijo = testInfo.project.name.startsWith("movil") ? "m" : "d";
  actor = await nuevaPersona(browser, baseURL!, `flujo-${sufijo}`, testInfo);
  const page = actor.page;

  await test.step("alta de la cuenta desde la invitación", async () => {
    await registrarseYEntrar(page, actor!, tracker, "Nadia Ombú", sql);
    await expect(page).toHaveURL(/\/panel\/alta$/);
    tracker.userIds.push(await idDeUsuario(actor!));
  });

  const slug = `fe-ombu-${RUN}-${sufijo}`;
  await test.step("alta del negocio con chequeo de dirección y teléfonos (D-38)", async () => {
    await expect(page.getByRole("heading", { name: "Contanos de tu negocio" })).toBeVisible();
    await page.getByLabel("Nombre del negocio").fill("Barbería Ombú");
    await expect(page.getByLabel("Dirección de tu página")).toHaveValue("barberia-ombu");

    await page.getByLabel("Dirección de tu página").fill("panel");
    await expect(page.getByText("Esa dirección está reservada")).toBeVisible();
    await page.getByLabel("Dirección de tu página").fill("ab");
    await expect(page.getByText("Usá de 3 a 40 letras minúsculas")).toBeVisible();
    await page.getByLabel("Dirección de tu página").fill(slug);
    await expect(page.getByText(`${slug} está libre.`)).toBeVisible();

    await page.getByRole("radio", { name: "Barbería" }).check();
    await page.getByLabel("WhatsApp").fill("+54 11 4555-1234");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page.getByText("WhatsApp necesita un número de celular")).toBeVisible();
    await expect(page.getByLabel("WhatsApp")).toHaveAttribute("aria-invalid", "true");

    await page.getByLabel("WhatsApp").fill("");
    await page.getByLabel("Teléfono").fill("5555-0000");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page.getByText("Escribí el número con el código de área")).toBeVisible();

    await page.getByLabel("Teléfono").fill("+54 11 4555-1234");
    await page.getByLabel("WhatsApp").fill("11 5555-0000");
    await page.getByRole("button", { name: "Crear mi negocio" }).click();
    await expect(page).toHaveURL(/\/panel\/agenda\?bienvenida=1/);
    await expect(page.getByText("Barbería Ombú ya tiene su página")).toBeVisible();
    await expect(page.getByText("Para cargar turnos, primero creá un servicio y asignale quién lo hace.")).toBeVisible();

    const business = await actor!.get("/api/v1/panel/business");
    expect(business.status).toBe(200);
    tracker.businessIds.push(business.json.id);
    expect(business.json).toMatchObject({ slug, whatsapp: "+5491155550000", phone: "+541145551234", category: "barberia" });
  });

  await test.step("marca: vista previa con ajuste automático y guardado", async () => {
    await page.goto("/panel/pagina");
    await page.getByLabel("Color", { exact: true }).fill("#f5e642");
    await expect(page.getByText("Ajustamos tu color para que se lea bien")).toBeVisible();
    await expect(page.getByText("No llega.")).toBeVisible();
    const boton = page.locator(".vista-previa .btn--marca");
    await expect.poll(() => boton.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(245, 230, 66)");
    await page.getByRole("button", { name: "Guardar color" }).click();
    await expect(page.getByText("Guardamos tu color")).toBeVisible();
    const business = await actor!.get("/api/v1/panel/business");
    expect(business.json.brand.brandColor).toBe("#f5e642");
    expect(business.json.brand.brandForeground).toBe("#0a0a0a");
  });

  await test.step("servicio: errores por campo y alta", async () => {
    await page.goto("/panel/servicios");
    await expect(page.getByText("Todavía no cargaste servicios")).toBeVisible();
    await page.getByRole("link", { name: "Nuevo servicio" }).first().click();
    await expect(page.getByRole("heading", { name: "Nuevo servicio" })).toBeVisible();
    await page.getByLabel("Nombre", { exact: true }).fill("Corte y barba");
    await page.getByLabel("Duración").fill("47");
    await page.getByLabel("Precio").fill("13.500");
    await expect(page.getByText("Se ve así: $ 13.500")).toBeVisible();
    await page.getByRole("button", { name: "Crear servicio" }).click();
    await expect(page.getByText("de 5 en 5").first()).toBeVisible();
    await expect(page.getByLabel("Duración")).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("Duración").fill("45");
    await expect(page.getByRole("checkbox", { name: "Nadia Ombú" })).toBeChecked();
    await page.getByRole("button", { name: "Crear servicio" }).click();
    await expect(page).toHaveURL(/\/panel\/servicios$/);
    await expect(page.getByText("Corte y barba")).toBeVisible();
    await expect(page.getByText("45 min · $ 13.500")).toBeVisible();
  });

  await test.step("horario semanal: varios tramos y error por tramo", async () => {
    await page.goto("/panel/horarios");
    await page.getByRole("button", { name: "Agregar tramo el lunes" }).click();
    await page.getByRole("button", { name: "Agregar tramo el lunes" }).click();
    await page.getByLabel("Lunes, tramo 2: desde").selectOption("12:00");
    await page.getByRole("button", { name: /Guardar horario de/ }).click();
    const tramo2 = page.getByRole("group", { name: "Lunes, tramo 2" });
    await expect(tramo2.getByText("Se superpone con el tramo de 09:00 a 13:00.")).toBeVisible();
    await expect(page.getByLabel("Lunes, tramo 2: desde")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Lunes, tramo 1: desde")).not.toHaveAttribute("aria-invalid", "true");

    await page.getByLabel("Lunes, tramo 2: desde").selectOption("15:00");
    await page.getByLabel("Lunes, tramo 2: hasta").selectOption("20:00");
    await page.getByRole("button", { name: /Guardar horario de/ }).click();
    await expect(page.getByText("Guardamos el horario de Nadia Ombú")).toBeVisible();

    const pros = await actor!.get("/api/v1/panel/professionals");
    const schedule = await actor!.get(`/api/v1/panel/professionals/${pros.json[0].id}/schedule`);
    expect(schedule.json.weekly).toEqual([
      { weekday: 1, start: "09:00", end: "13:00" },
      { weekday: 1, start: "15:00", end: "20:00" },
    ]);
  });

  await test.step("bloqueo de día completo", async () => {
    await page.goto("/panel/bloqueos");
    await expect(page.getByText("No hay bloqueos cargados")).toBeVisible();
    await page.getByRole("radio", { name: "Un día entero" }).check();
    await page.getByLabel("Fecha").fill("2027-03-10");
    await page.getByLabel("Motivo").fill("Trámite");
    await page.getByRole("button", { name: "Bloquear" }).click();
    await expect(page.getByText("queda bloqueado")).toBeVisible();
    await expect(page.getByText("mié 10 mar, todo el día", { exact: true })).toBeVisible();
  });

  await test.step("equipo: sumar e invitar", async () => {
    await page.goto("/panel/equipo");
    await page.getByLabel("Nombre que ven tus clientes").fill("Caro");
    await page.getByRole("button", { name: "Sumar al equipo" }).click();
    await expect(page).toHaveURL(/\/panel\/equipo\/[0-9a-f-]{36}\?nuevo=1/);
    await expect(page.getByRole("heading", { name: "Caro" })).toBeVisible();
    const invitada = `fe-caro-${RUN}-${sufijo}@example.com`;
    await page.getByLabel("Email").fill(invitada);
    await page.getByRole("button", { name: "Mandar invitación" }).click();
    await expect(page.getByText(`Le mandamos la invitación a ${invitada}`)).toBeVisible();
    const mail = await waitForMessage(invitada, "Te invitaron");
    tracker.files.push(mail.file);
    expect(linkIn(mail)).toContain("/invitacion/");
  });
});
