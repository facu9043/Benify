// Recorre docs/PROBAR-EN-TU-PC.md en Chromium real contra la copia limpia (puerto 3135).
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";

const [repo, copy, shots] = process.argv.slice(2);
const require = createRequire(path.join(repo, "package.json"));
const { chromium } = require("@playwright/test");
const BASE = "http://127.0.0.1:3135";
const ADMIN = "director.qa@example.com";
const ADMIN_PASS = "clave-de-guia-qa-7731-x";
const out = (...a) => console.log(...a);
const failures = [];

async function step(name, fn) {
  try {
    const detail = await fn();
    out(`OK    ${name}${detail ? ` -> ${detail}` : ""}`);
  } catch (error) {
    failures.push(name);
    out(`FALLA ${name}\n      ${String(error.message).split("\n").slice(0, 6).join("\n      ")}`);
  }
}
const totp = (secret) => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.toUpperCase()) bits += abc.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const d = createHmac("sha1", key).update(counter).digest();
  const o = d.at(-1) & 15;
  return String((d.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};

const browser = await chromium.launch();
const admin = await (await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } })).newPage();
const friend = await (await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } })).newPage();
const customer = await (await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
for (const p of [admin, friend, customer]) p.setDefaultTimeout(30_000);

async function book(page, slug, service) {
  await page.goto(`/${slug}/reservar`);
  const option = (name) => page.locator("label.opcion").filter({ has: page.locator(".opcion__titulo", { hasText: name }) });
  await option(service).first().click();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  const days = page.locator(".dia input:not([disabled])");
  const anyone = option("Cualquiera con lugar");
  await days.first().or(anyone).first().waitFor({ state: "attached" });
  if (await anyone.count()) {
    await anyone.click();
    await page.getByRole("button", { name: "Seguir", exact: true }).click();
  }
  await days.nth(2).click({ force: true });
  await page.locator(".hora input").first().check({ force: true });
  await page.getByRole("button", { name: /^Seguir con el / }).click();
  await page.getByLabel("Nombre y apellido").fill("Cliente Inventado");
  await page.getByLabel("Teléfono").fill("11 5555-1234");
  await page.getByLabel(/Email/).fill("cliente.guia@example.com");
  await page.getByLabel(/^Acepto que /).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await page.getByRole("link", { name: /Ver, cancelar o reprogramar/ }).waitFor();
}

await step("Abrir http://127.0.0.1:PUERTO", async () => {
  const r = await admin.goto("/");
  return `${r.status()} "${await admin.title()}"`;
});
await step("Ingresar y configurar la verificación en dos pasos (clave escrita a mano)", async () => {
  await admin.goto("/ingresar");
  await admin.getByLabel("Email").fill(ADMIN);
  await admin.getByLabel("Contraseña", { exact: true }).fill(ADMIN_PASS);
  await admin.getByRole("button", { name: "Ingresar", exact: true }).click();
  await admin.getByRole("heading", { name: "Configurá la verificación en dos pasos" }).waitFor();
  await admin.getByLabel("Tu contraseña").fill(ADMIN_PASS);
  await admin.getByRole("button", { name: "Continuar" }).click();
  const secret = (await admin.locator(".clave-totp").textContent()).replace(/\s/g, "");
  await admin.getByLabel("Código de 6 números que muestra la app").fill(totp(secret));
  await admin.getByRole("button", { name: "Verificar y activar" }).click();
  const codes = admin.getByRole("list", { name: "Códigos de respaldo" }).getByRole("listitem");
  await codes.first().waitFor();
  const n = await codes.count();
  await admin.getByRole("button", { name: "Ya los guardé, entrar" }).click();
  await admin.getByRole("heading", { name: "Pedidos de acceso", level: 1 }).waitFor();
  await admin.getByRole("heading", { name: "No hay pedidos nuevos." }).waitFor();
  return `${n} códigos de respaldo; lista vacía "No hay pedidos nuevos."`;
});
for (const [slug, service] of [["demo-barberia", "Corte"], ["demo-unas", "Esmaltado semipermanente"], ["demo-pestanas", "Perfilado de cejas"]]) {
  await step(`Como cliente: reservar en /${slug} (celular emulado)`, async () => {
    await book(customer, slug, service);
  });
}
await step("El link de la confirmación permite ver y cancelar", async () => {
  await customer.getByRole("link", { name: /Ver, cancelar o reprogramar/ }).click();
  await customer.getByRole("button", { name: "Cancelar turno" }).click();
  await customer.getByRole("button", { name: "Sí, cancelar el turno" }).click();
  await customer.getByText(/cancelado/i).first().waitFor();
});
await step('/no-existe muestra "No encontramos este negocio"', async () => {
  await customer.goto("/no-existe");
  await customer.getByRole("heading", { name: "No encontramos este negocio" }).waitFor();
});
await step('Amigo: /registro muestra "Solicitar acceso" y envía amigo@example.com', async () => {
  await friend.goto("/registro");
  await friend.getByLabel("Nombre y apellido").fill("Amigo Guia");
  await friend.getByRole("textbox", { name: "Email" }).fill("amigo@example.com");
  await friend.getByLabel("Nombre del negocio").fill("La Navaja");
  await friend.getByRole("radio", { name: "Barbería" }).check();
  await friend.getByRole("button", { name: "Enviar pedido" }).click();
  await friend.getByText("Recibimos tu pedido.").waitFor();
});
await step('Admin: el pedido aparece y se toca "Invitar"', async () => {
  await admin.reload();
  await admin.locator(".fila-admin:visible", { hasText: "amigo@example.com" }).getByRole("button", { name: /^Invitar/ }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
  await admin.getByText("Invitación enviada a amigo@example.com.").waitFor();
});
await step('Existe "Invitaciones" -> "Invitar por email"', async () => {
  await admin.getByRole("link", { name: "Invitaciones" }).click();
  await admin.getByRole("button", { name: "Invitar por email" }).click();
  await admin.getByRole("dialog", { name: "Invitar por email" }).waitFor();
  await admin.keyboard.press("Escape");
});

let link = "";
const ultimo = (args) => spawnSync("powershell.exe", ["-NoProfile", "-Command", "npm run ultimo-link" + args + "; exit $LASTEXITCODE"], { cwd: copy, encoding: "utf8" });
const mask = (t) => t.replace(/(invitacion-negocio\/|gestion\/|token=)[A-Za-z0-9_-]{10,}/g, "$1…");
await step("npm run ultimo-link -- amigo@example.com (PowerShell) imprime una sola línea que empieza con http://", async () => {
  const r = ultimo(" -- amigo@example.com");
  out(mask(r.stdout + r.stderr).trim().replace(/^/gm, "      | "));
  const lines = r.stdout.split(/\r?\n/).filter((l) => l.startsWith("http://"));
  if (r.status !== 0 || lines.length !== 1) throw new Error("exit " + r.status + ", líneas http: " + lines.length);
  link = lines[0];
  return "exit 0, " + link.length + " caracteres";
});
await step("Pegar en incógnito la línea copiada, tal cual, y ver la invitación", async () => {
  await friend.goto(link);
  await friend.getByRole("heading", { name: "Te invitaron a BENi" }).waitFor();
  await friend.screenshot({ path: path.join(shots, "invitaciones-qa-retest-guia-invitacion.png") });
});
await step("Continuar, nombre y contraseña, llegar al alta (datos precargados)", async () => {
  await friend.getByRole("button", { name: "Continuar" }).click();
  await friend.getByLabel("Elegí una contraseña").fill("clave-del-amigo-qa-5521");
  await friend.getByLabel("Repetí la contraseña").fill("clave-del-amigo-qa-5521");
  await friend.getByRole("button", { name: "Activar mi cuenta" }).click();
  await friend.waitForURL(/\/panel\/alta$/);
  const name = await friend.getByLabel("Nombre del negocio").inputValue();
  await friend.getByLabel("Dirección de tu página").fill("la-navaja-qa");
  await friend.getByText("la-navaja-qa está libre.").waitFor();
  await friend.getByLabel("WhatsApp").fill("11 5555-0000");
  await friend.getByRole("button", { name: "Crear mi negocio" }).click();
  await friend.waitForURL(/\/panel\/agenda/);
  return `precargado "${name}"`;
});
await step("La agenda dice Próximamente", async () => {
  await friend.getByText(/Próximamente/i).first().waitFor();
});
const nav = async (label) => {
  await friend.goto("/panel/agenda");
  await friend.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: label }).click();
  await friend.locator("main h1").first().waitFor();
};
await step("Cargar un servicio desde la pantalla Servicios", async () => {
  await nav("Servicios");
  await friend.getByRole("link", { name: "Nuevo servicio" }).first().click();
  await friend.getByLabel("Nombre", { exact: true }).fill("Corte Navaja");
  await friend.getByLabel("Duración").fill("30");
  await friend.getByLabel("Precio").fill("5000");
  for (const box of await friend.getByRole("group", { name: "¿Quiénes lo hacen?" }).getByRole("checkbox").all()) await box.check();
  await friend.getByRole("button", { name: "Crear servicio" }).click();
  await friend.waitForURL(/\/panel\/servicios$/);
  await friend.getByText("Corte Navaja").first().waitFor();
});
await step("Cargar horarios desde la pantalla Horarios", async () => {
  await nav("Horarios");
  for (const day of ["sábado", "domingo", "lunes", "martes", "miércoles", "jueves", "viernes"]) {
    const add = friend.getByRole("button", { name: "Agregar tramo el " + day });
    await add.waitFor();
    if (await friend.locator("li").filter({ has: add }).getByText("No atiende").count()) await add.click();
  }
  const save = friend.getByRole("button", { name: /^Guardar (mi horario|horario de)/ });
  if (await save.isEnabled()) {
    await save.click();
    await friend.getByText(/Guardamos /).waitFor();
    return "guardado";
  }
  return "ya tenía los 7 días";
});
await step("Cargar un bloqueo desde la pantalla Bloqueos y feriados", async () => {
  await nav("Bloqueos y feriados");
  const box = friend.getByRole("region", { name: "Nuevo bloqueo" });
  await box.locator("label.opcion-chip", { hasText: "Un día entero" }).click();
  await box.getByLabel("Fecha").fill("2027-03-15");
  await box.locator("button[type=submit]").click();
  await box.getByText(/queda bloqueado/).waitFor();
});
await step("Sumar a alguien desde la pantalla Equipo", async () => {
  await nav("Equipo");
  await friend.getByLabel("Nombre que ven tus clientes").fill("Caro QA");
  await friend.getByRole("button", { name: "Sumar al equipo" }).click();
  await friend.getByRole("main").getByText("Caro QA").first().waitFor();
});
await step('Cambiar el color en "Mi página y color"', async () => {
  await nav("Mi página y color");
  await friend.locator("#color-hex").fill("#0f766e");
  await friend.getByRole("button", { name: "Guardar color" }).click();
  await friend.waitForLoadState("networkidle");
  await friend.reload();
  await friend.locator("#color-hex").waitFor();
  const v = await friend.locator("#color-hex").inputValue();
  if (v.toLowerCase() !== "#0f766e") throw new Error("quedó " + v);
});
await step("Abrir su página pública y reservar", async () => {
  await book(customer, "la-navaja-qa", "Corte Navaja");
});
await step("npm run ultimo-link sin email, con mayúsculas y con un email sin mensajes", async () => {
  const last = ultimo("");
  const upper = ultimo(" -- AMIGO@Example.com");
  const none = ultimo(" -- nadie@example.com");
  for (const r of [last, upper, none]) out(mask("[exit " + r.status + "] " + r.stdout + r.stderr).trim().replace(/^/gm, "      | "));
  if (last.status !== 0 || !upper.stderr.includes("para amigo@example.com") || none.status !== 1) throw new Error("salida inesperada");
});
await browser.close();
out(`\nPasos con falla: ${failures.length}${failures.length ? `: ${failures.join(" | ")}` : ""}`);
