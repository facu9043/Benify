// Recorre docs/PROBAR-EN-TU-PC.md en Chromium real contra la copia limpia (puerto 3135).
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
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

const outbox = path.join(copy, ".data", "outbox");
let literal = "";
let link = "";
await step('El archivo más nuevo de .data\\outbox tiene la línea "text" con el link', async () => {
  const newest = readdirSync(outbox).map((f) => path.join(outbox, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const raw = readFileSync(newest, "utf8");
  const line = raw.split(/\r?\n/).find((l) => l.trim().startsWith('"text"'));
  if (!line) throw new Error("no hay línea que empiece con \"text\"");
  out(`      archivo: ${path.basename(newest)}`);
  out(`      línea:   ${line.trim().replace(/(invitacion-negocio\/)[A-Za-z0-9_-]{35}/, "$1…")}`);
  // Literal: "desde http://127.0.0.1:…/ hasta antes de las comillas".
  literal = line.slice(line.indexOf(BASE), line.indexOf('"', line.indexOf(BASE)));
  link = /https?:\/\/[^\s"\\]+/.exec(line)[0];
  return `lo que dice la guía que se copie tiene ${literal.length} caracteres; el link real tiene ${link.length}`;
});
await step("Pegar en incógnito lo copiado tal como dice la guía y ver la invitación", async () => {
  await friend.goto(literal);
  await friend.getByRole("heading", { name: /Te invitaron a BENi|Esta invitación venció o ya se usó/ }).waitFor();
  const h = await friend.locator("h1").first().innerText();
  await friend.screenshot({ path: path.join(shots, "invitaciones-qa-guia-link-literal.png") });
  if (!h.startsWith("Te invitaron")) throw new Error(`se ve "${h}" (URL: …${decodeURIComponent(friend.url()).slice(-60)})`);
});
await step("Con el link bien cortado: Continuar, nombre y contraseña, llegar al alta (datos precargados)", async () => {
  await friend.goto(link);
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
await step("Cargar servicios (pantalla Servicios)", async () => {
  await friend.goto("/panel/servicios");
  await friend.getByRole("button", { name: /servicio/i }).or(friend.getByRole("link", { name: /servicio/i })).filter({ hasText: /Nuevo|Agregar|Crear/ }).first().click();
  await friend.getByLabel("Nombre", { exact: false }).first().fill("Corte Navaja");
});
for (const [route, label] of [["/panel/horarios", "Horarios"], ["/panel/bloqueos", "Bloqueos y feriados"], ["/panel/equipo", "Equipo"], ["/panel/pagina", "Mi página y color"]]) {
  await step(`Existe la sección "${label}"`, async () => {
    await friend.goto("/panel/agenda");
    await friend.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: label }).click();
    await friend.waitForURL(new RegExp(route));
    await friend.locator("main h1").first().waitFor();
    return await friend.locator("main h1").first().innerText();
  });
}
await step("Cargar servicio y horario (por la API de la sesión) y reservar en la página propia", async () => {
  const api = async (method, url, body) =>
    friend.evaluate(async ({ method, url, body }) => {
      const r = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => null) };
    }, { method, url, body });
  const pro = (await api("GET", "/api/v1/panel/professionals")).json[0].id;
  const s = await api("POST", "/api/v1/panel/services", { name: "Corte Navaja", durationMin: 30, priceCents: 500000, professionalIds: [pro] });
  if (s.status !== 201) throw new Error(JSON.stringify(s));
  const w = await api("PUT", `/api/v1/panel/professionals/${pro}/schedule`, { weekly: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "20:00" })) });
  if (w.status !== 200) throw new Error(JSON.stringify(w));
  await book(customer, "la-navaja-qa", "Corte Navaja");
});
await browser.close();
out(`\nPasos con falla: ${failures.length}${failures.length ? `: ${failures.join(" | ")}` : ""}`);
