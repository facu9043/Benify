import { expect, test } from "@playwright/test";
import type { Actor } from "../support/actor";
import { createAccount, registerOwner } from "../support/owners";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, waitForMessage } from "../support/outbox";
import { nuevaPersona, PASSWORD, RUN } from "./ayuda";

const tracker = new Tracker();
let sql: Sql;
const actores: Actor[] = [];

test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "flujos de cuenta: una vez, en escritorio (el responsive lo cubre recorrido.spec.ts)");

test.beforeAll(() => {
  sql = openSql();
});

test.afterAll(async () => {
  for (const a of actores) await a.context.close();
  const left = await tracker.cleanup(sql);
  expect(left).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

test("ingresar: mensaje genérico, sin verificar y bloqueo de la cuenta (429)", async ({ browser, baseURL }, testInfo) => {
  const persona = await nuevaPersona(browser, baseURL!, "bloqueo", testInfo);
  actores.push(persona);
  const page = persona.page;

  // El registro está cerrado (D-61): la cuenta sin verificar se crea en la base, como una de antes (CA-14.3).
  tracker.userIds.push(await createAccount(sql, { email: persona.email, name: "Sin Verificar", emailVerified: false }));

  await page.goto("/ingresar");
  await page.getByLabel("Email").fill(persona.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByText("Falta confirmar tu email")).toBeVisible();

  // B15: desde el ingreso se puede pedir otra vez el link de verificación.
  await page.getByRole("button", { name: "Mandarme el link de nuevo" }).click();
  await expect(page.getByText("Te mandamos un link nuevo. Revisá tu email.")).toBeVisible();
  tracker.files.push((await waitForMessage(persona.email, "Confirmá tu email")).file);

  await page.getByLabel("Contraseña", { exact: true }).fill("otra-clave-incorrecta-1");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByText("El email o la contraseña no coinciden")).toBeVisible();

  // 10 fallos en 15 minutos bloquean la cuenta. Cada intento desde otra IP para no tocar el límite por IP.
  for (let i = 0; i < 10; i += 1) {
    await page.request.post("/api/auth/sign-in/email", {
      data: { email: persona.email, password: `incorrecta-${i}-xxxx` },
      headers: { origin: new URL(baseURL!).origin, "x-real-ip": `10.99.${i}.${(Date.now() % 200) + 1}` },
    });
  }
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByText(/Por seguridad, pausamos el ingreso con este email durante \d+ minutos?/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Restablecer contraseña" })).toBeVisible();
  const avisos = await waitForMessage(persona.email, "Bloqueamos");
  tracker.files.push(avisos.file);
});

test("restablecer la contraseña desde el link del email", async ({ browser, baseURL }, testInfo) => {
  const persona = await nuevaPersona(browser, baseURL!, "reset", testInfo);
  actores.push(persona);
  await persona.page.goto("/");
  await registerOwner(sql, persona, tracker, "Reseteo Pantalla");
  const page = persona.page;

  await page.goto("/ingresar/restablecer");
  await page.getByLabel("Email").fill(persona.email);
  await page.getByRole("button", { name: "Mandarme el link" }).click();
  await expect(page.getByText(`Si hay una cuenta con ${persona.email}`)).toBeVisible();

  const mail = await waitForMessage(persona.email, "Restablecé");
  tracker.files.push(mail.file);
  await page.goto(linkIn(mail));
  await expect(page).toHaveURL(/\/ingresar\/restablecer\?token=/);
  const nueva = `nueva-clave-de-prueba-${RUN}`;
  await page.getByLabel("Contraseña nueva").fill(nueva);
  await page.getByLabel("Repetila").fill(`${nueva}-distinta`);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByText("Las dos contraseñas no coinciden.")).toBeVisible();
  await page.getByLabel("Repetila").fill(nueva);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page).toHaveURL(/\/ingresar\?restablecida=1/);
  await expect(page.getByText("Listo, cambiaste tu contraseña")).toBeVisible();

  await page.goto("/ingresar/restablecer?error=INVALID_TOKEN");
  await expect(page.getByText("Ese link ya no sirve")).toBeVisible();
});

test("invitación: ingresar con la cuenta invitada, aceptar y ver solo lo propio; salir", async ({ browser, baseURL }, testInfo) => {
  const dueno = await nuevaPersona(browser, baseURL!, "inv-dueno", testInfo);
  const pro = await nuevaPersona(browser, baseURL!, "inv-pro", testInfo);
  actores.push(dueno, pro);
  await dueno.page.goto("/");
  await registerOwner(sql, dueno, tracker, "Dueña Invita");
  const b = await dueno.post("/api/v1/panel/business", { name: "Nácar Uñas", slug: `fe-inv-${RUN}`, category: "unas", phone: "11 3333-0000" });
  expect(b.status).toBe(201);
  tracker.businessIds.push(b.json.id);
  const caro = (await dueno.post("/api/v1/panel/professionals", { displayName: "Caro" })).json.id;
  expect((await dueno.post(`/api/v1/panel/professionals/${caro}/invite`, { email: pro.email })).status).toBe(201);
  const mail = await waitForMessage(pro.email, "Te invitaron");
  tracker.files.push(mail.file);
  const link = new URL(linkIn(mail));

  await pro.page.goto("/");
  await registerOwner(sql, pro, tracker, "Carolina Díaz", { canOwnBusiness: false });
  await pro.page.goto(link.pathname);
  await expect(pro.page.getByText(`Vas a aceptar con ${pro.email}`)).toBeVisible();
  await pro.page.getByRole("button", { name: "Aceptar la invitación" }).click();
  await expect(pro.page).toHaveURL(/\/panel\/horarios$/);
  await expect(pro.page.getByRole("heading", { name: "Mi horario" })).toBeVisible();
  await expect(pro.page.locator(".app-lateral").getByRole("link", { name: "Servicios" })).toHaveCount(0);

  await pro.page.goto(link.pathname);
  await pro.page.getByRole("button", { name: "Aceptar la invitación" }).click();
  await expect(pro.page.getByRole("heading", { name: "Esta invitación ya no sirve" })).toBeVisible();

  await pro.page.goto("/invitacion/no-es-un-token-valido");
  await pro.page.getByRole("button", { name: "Aceptar la invitación" }).click();
  await expect(pro.page.getByRole("heading", { name: "Este link no es válido" })).toBeVisible();

  await pro.page.goto("/panel/agenda");
  await pro.page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(pro.page).toHaveURL(/\/ingresar$/);
  await pro.page.goto("/panel/servicios");
  await expect(pro.page).toHaveURL(/\/ingresar\?siguiente=%2Fpanel%2Fservicios/);
});
