// Re-test de QAI-01 y QAI-02 y teclado en formularios del panel, contra la copia de la guia (puerto 3135).
// Requiere haber corrido guia.mjs y el super-admin sin segundo factor. Uso: node teclado.mjs <repo> <carpeta-de-capturas>
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import path from "node:path";

const [repo, shots] = process.argv.slice(2);
const require = createRequire(path.join(repo, "package.json"));
const { chromium } = require("@playwright/test");
const BASE = "http://127.0.0.1:3135";
const out = (...a) => console.log(...a);
const failures = [];

async function step(name, fn) {
  try {
    const detail = await fn();
    out(`OK    ${name}${detail ? ` -> ${detail}` : ""}`);
  } catch (error) {
    failures.push(name);
    out(`FALLA ${name}\n      ${String(error.message).split("\n").slice(0, 12).join("\n      ")}`);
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
// Guarda cada texto que pasa por las regiones vivas.
const record = () => {
  window.__anuncios = [];
  new MutationObserver(() => {
    for (const n of document.querySelectorAll("[role=status],[role=alert],[aria-live]")) {
      const t = n.textContent.trim();
      if (/campos? para revisar/.test(t) && window.__anuncios.at(-1) !== t) window.__anuncios.push(t);
      if (t === "" && window.__anuncios.length && window.__anuncios.at(-1) !== "(vacío)" && n.tagName === "P") window.__anuncios.push("(vacío)");
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
};
const focused = (page) =>
  page.evaluate(() => {
    const e = document.activeElement;
    const label = e.labels?.[0]?.textContent || e.getAttribute("aria-label") || e.textContent || "";
    return { label: label.trim().slice(0, 40), invalid: e.getAttribute("aria-invalid"), tag: e.tagName };
  });
const announced = (page) => page.evaluate(() => window.__anuncios.join(" / "));
async function tabTo(page, locator, max = 80) {
  for (let i = 0; i < max; i += 1) {
    if (await locator.evaluate((n) => n === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("con Tab no se llega al control");
}
async function expectFocus(page, pattern) {
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true", null, { timeout: 8000 }).catch(() => {});
  const f = await focused(page);
  const said = await announced(page);
  if (f.invalid !== "true" || !pattern.test(f.label)) throw new Error(`foco en ${JSON.stringify(f)}; anuncios "${said}"`);
  if (!/para revisar/.test(said)) throw new Error(`foco bien (${f.label}) pero sin anuncio`);
  return `foco en "${f.label}" (aria-invalid); anuncio "${said}"`;
}

const browser = await chromium.launch();
async function newPage(width = 1280, height = 800) {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height } });
  await context.addInitScript(record);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  return page;
}

const anon = await newPage(360, 700);
await step("QAI-02 /registro: Enter en 'Enviar pedido' vacío", async () => {
  await anon.goto("/registro");
  await anon.waitForLoadState("networkidle");
  await tabTo(anon, anon.getByRole("button", { name: "Enviar pedido" }));
  await anon.keyboard.press("Enter");
  return expectFocus(anon, /Nombre y apellido/);
});
await step("QAI-02 /registro: segundo envío, el foco va al siguiente campo con error", async () => {
  await anon.keyboard.type("Persona Teclado");
  await anon.evaluate(() => (window.__anuncios = []));
  await tabTo(anon, anon.getByRole("button", { name: "Enviar pedido" }));
  await anon.keyboard.press("Enter");
  return expectFocus(anon, /Email/);
});

const admin = await newPage(360, 700);
const sufijo = Date.now().toString(36);
const largos = [
  `maria.fernanda.gonzalez.barberia.${sufijo}@gmail.example.com`,
  `${"a".repeat(55)}${sufijo}@${"subdominio".repeat(4)}.example.com`,
];
const sinDesborde = async (page, donde) => {
  const size = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
  if (size.doc > size.win) throw new Error(`${donde}: documento ${size.doc} px, ventana ${size.win} px`);
  return `${donde} ${size.doc}/${size.win}`;
};
await step("Ingresar como administración", async () => {
  await admin.goto("/ingresar");
  await admin.getByLabel("Email").fill("director.qa@example.com");
  await admin.getByLabel("Contraseña", { exact: true }).fill("clave-de-guia-qa-7731-x");
  await admin.getByRole("button", { name: "Ingresar", exact: true }).click();
  await admin.getByLabel("Tu contraseña").fill("clave-de-guia-qa-7731-x");
  await admin.getByRole("button", { name: "Continuar" }).click();
  const secret = (await admin.locator(".clave-totp").textContent()).replace(/\s/g, "");
  await admin.getByLabel("Código de 6 números que muestra la app").fill(totp(secret));
  await admin.getByRole("button", { name: "Verificar y activar" }).click();
  await admin.getByRole("button", { name: "Ya los guardé, entrar" }).click();
  await admin.getByRole("heading", { name: "Pedidos de acceso", level: 1 }).waitFor();
});
await step("QAI-02 administración: diálogo 'Invitar por email' vacío, con teclado", async () => {
  await admin.goto("/admin/invitaciones");
  await admin.getByRole("button", { name: "Invitar por email" }).click();
  const send = admin.getByRole("dialog").getByRole("button", { name: "Enviar invitación" });
  await tabTo(admin, send);
  await admin.keyboard.press("Enter");
  const detail = await expectFocus(admin, /Email/);
  await admin.keyboard.press("Escape");
  return detail;
});
for (const email of largos) {
  await step(`QAI-01: invitar a un email de ${email.length} caracteres a 360 px`, async () => {
    await admin.goto("/admin/invitaciones");
    await admin.getByRole("button", { name: "Invitar por email" }).click();
    await admin.getByRole("dialog").getByLabel("Email").fill(email);
    await admin.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
    await admin.getByText(`Invitación enviada a ${email}.`).waitFor();
    await admin.screenshot({ path: path.join(shots, `invitaciones-qa-retest-qai01-${email.length}.png`) });
    return sinDesborde(admin, "aviso y lista");
  });
}
await step("QAI-01: pedido con email largo, 'Invitar' desde /admin a 360 px", async () => {
  const email = `pedido.con.un.email.muy.largo.${sufijo}@barberia-del-barrio.example.com`;
  await anon.goto("/registro");
  await anon.getByLabel("Nombre y apellido").fill("Pedido Largo");
  await anon.getByRole("textbox", { name: "Email" }).fill(email);
  await anon.getByLabel("Nombre del negocio").fill("Barberia Larga");
  await anon.getByRole("radio", { name: "Barbería" }).check();
  await anon.getByRole("button", { name: "Enviar pedido" }).click();
  await anon.getByText("Recibimos tu pedido.").waitFor();
  await sinDesborde(anon, "confirmación del pedido");
  await admin.goto("/admin");
  await admin.locator(".fila-admin:visible", { hasText: email }).getByRole("button", { name: /^Invitar/ }).click();
  await sinDesborde(admin, "diálogo");
  await admin.getByRole("dialog").getByRole("button", { name: "Enviar invitación" }).click();
  await admin.getByText(`Invitación enviada a ${email}.`).waitFor();
  return sinDesborde(admin, "aviso en pedidos");
});

const owner = await newPage();
await step("Ingresar como dueño con teclado (Enter)", async () => {
  await owner.goto("/ingresar");
  await owner.waitForLoadState("networkidle");
  await tabTo(owner, owner.getByLabel("Email"));
  await owner.keyboard.type("amigo@example.com");
  await tabTo(owner, owner.getByLabel("Contraseña", { exact: true }));
  await owner.keyboard.type("clave-del-amigo-qa-5521");
  await owner.keyboard.press("Enter");
  await owner.waitForURL(/\/panel/);
});
await step("Panel, Equipo: 'Sumar al equipo' vacío", async () => {
  await owner.goto("/panel/equipo");
  await owner.waitForLoadState("networkidle");
  await tabTo(owner, owner.getByRole("button", { name: "Sumar al equipo" }));
  await owner.keyboard.press("Enter");
  return expectFocus(owner, /Nombre que ven tus clientes/);
});
await step("Panel, Servicios: 'Crear servicio' vacío", async () => {
  await owner.goto("/panel/servicios/nuevo");
  await owner.waitForLoadState("networkidle");
  await tabTo(owner, owner.getByRole("button", { name: "Crear servicio" }));
  await owner.keyboard.press("Enter");
  const detail = await expectFocus(owner, /Nombre/);
  await owner.screenshot({ path: path.join(shots, "invitaciones-qa-retest-teclado-servicio.png"), fullPage: true });
  return detail;
});
await step("Panel, Servicios: completar y crear solo con teclado", async () => {
  await owner.keyboard.type("Servicio Teclado");
  await owner.keyboard.press("Tab");
  await owner.keyboard.type("45");
  await owner.keyboard.press("Tab");
  await owner.keyboard.type("7000");
  await owner.keyboard.press("Enter");
  await owner.waitForURL(/\/panel\/servicios$/);
  await owner.getByText("Servicio Teclado").first().waitFor();
});
await step("Panel, Bloqueos: hora de fin anterior a la de inicio", async () => {
  await owner.goto("/panel/bloqueos");
  const box = owner.getByRole("region", { name: "Nuevo bloqueo" });
  await box.getByLabel("Desde").selectOption("15:00");
  await box.getByLabel("Hasta").selectOption("10:00");
  await tabTo(owner, box.locator("button[type=submit]"));
  await owner.keyboard.press("Enter");
  return expectFocus(owner, /Hasta/);
});
await step("Panel, Bloqueos: el radio se elige con un clic real sobre el texto del chip", async () => {
  const chip = owner.getByRole("region", { name: "Nuevo bloqueo" }).locator("label.opcion-chip", { hasText: "Un día entero" });
  await chip.scrollIntoViewIfNeeded();
  const b = await chip.locator("span").first().boundingBox();
  await owner.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  if (!(await chip.locator("input").isChecked())) throw new Error("no quedó elegido");
});
await step("Panel, Configuración: nombre vacío", async () => {
  await owner.goto("/panel/configuracion");
  await owner.waitForLoadState("networkidle");
  await owner.getByLabel("Nombre", { exact: true }).fill("");
  await owner.keyboard.press("Enter");
  return expectFocus(owner, /Nombre/);
});

const client = await newPage(390, 844);
await step("Reserva: 'Seguir' sin elegir servicio (se ve y se anuncia el error)", async () => {
  await client.goto("/demo-barberia/reservar");
  await client.waitForLoadState("networkidle");
  await client.getByRole("button", { name: "Seguir", exact: true }).click();
  await client.waitForTimeout(800);
  const state = await client.evaluate(() => ({
    error: document.querySelector("#servicio-error")?.textContent?.trim() ?? "",
    role: document.querySelector("#servicio-error")?.closest("[role=alert],[aria-live]")?.getAttribute("role") ?? "",
    live: [...document.querySelectorAll("[role=alert],[role=status],[aria-live]")].map((n) => n.textContent.trim()).filter(Boolean),
    focus: document.activeElement?.tagName + " " + (document.activeElement?.getAttribute("aria-describedby") ?? ""),
  }));
  out(`      ${JSON.stringify(state)}`);
  if (!state.error) throw new Error("no hay mensaje de error");
});

await browser.close();
out(`\nPasos con falla: ${failures.length}${failures.length ? `: ${failures.join(" | ")}` : ""}`);
