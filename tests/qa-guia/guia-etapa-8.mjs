// Recorre docs/PROBAR-EN-TU-PC.md (etapa 8) en Chromium real contra la copia limpia (puerto 3135).
// Uso: node guia-etapa-8.mjs <repo> <copia> <capturas>, con la app levantada y `admin:crear` hecho.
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
    await friend?.screenshot({ path: path.join(shots, `falla-${failures.length}.png`) }).catch(() => {});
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
  await friend.screenshot({ path: path.join(shots, "etapa-8-qa-guia-invitacion.png") });
});
await step("Continuar, nombre y contraseña, llegar al alta (datos precargados)", async () => {
  await friend.getByRole("button", { name: "Continuar" }).click();
  await friend.getByLabel("Elegí una contraseña").fill("clave-del-amigo-qa-5521");
  await friend.getByLabel("Repetí la contraseña").fill("clave-del-amigo-qa-5521");
  await friend.getByRole("button", { name: "Activar mi cuenta" }).click();
  await friend.waitForURL(/\/panel\/alta$/);
  // En npm run dev el efecto que precarga el alta corre dos veces: se espera antes de escribir.
  await friend.waitForLoadState("networkidle");
  const name = await friend.getByLabel("Nombre del negocio").inputValue();
  await friend.getByLabel("Dirección de tu página").fill("la-navaja-qa");
  await friend.getByText("la-navaja-qa está libre.").waitFor();
  await friend.getByLabel("WhatsApp").fill("11 5555-0000");
  await friend.getByRole("button", { name: "Crear mi negocio" }).click();
  await friend.waitForURL(/\/panel\/agenda/);
  return `precargado "${name}"`;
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

/* ---------- La agenda del negocio (etapa 8) ---------- */
const shot = (p, n) => p.screenshot({ path: path.join(shots, `etapa-8-qa-guia-${n}.png`), fullPage: true });
const psql = (q) => {
  const r = spawnSync("docker", ["exec", "beni-qa-guia-db-1", "psql", "-U", "beni", "-d", "beni", "-tAc", q], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const turnos = () => friend.locator("[data-agenda-lista] [data-turno]").filter({ visible: true });
let dia = "";
const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

await step("Agenda: el día del turno reservado y la semana", async () => {
  dia = psql("select to_char(starts_at at time zone 'America/Argentina/Buenos_Aires','YYYY-MM-DD') from appointment a join business b on b.id=a.business_id where b.slug='la-navaja-qa' limit 1");
  await friend.goto(`/panel/agenda?dia=${dia}`);
  await turnos().first().waitFor();
  await shot(friend, "agenda-dia");
  await friend.getByRole("link", { name: "Semana", exact: true }).click();
  await friend.waitForURL(/vista=semana/);
  await friend.waitForLoadState("networkidle");
  await shot(friend, "agenda-semana");
  return dia;
});
await step("Agenda en celular emulado: los días se deslizan con el dedo", async () => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, storageState: await friend.context().storageState() });
  const m = await context.newPage();
  await m.goto(`/panel/agenda?dia=${dia}`);
  const tira = m.locator(".tira-dias");
  await tira.waitFor();
  const antes = await tira.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, sl: e.scrollLeft }));
  const caja = await tira.boundingBox();
  const cdp = await context.newCDPSession(m);
  const y = caja.y + 25;
  const toque = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  await toque("touchStart", caja.x + caja.width - 20);
  for (let i = 1; i <= 10; i++) await toque("touchMove", caja.x + caja.width - 20 - i * 20);
  await toque("touchEnd");
  await m.waitForTimeout(800);
  const despues = await tira.evaluate((e) => e.scrollLeft);
  await m.screenshot({ path: path.join(shots, "etapa-8-qa-guia-agenda-celular.png") });
  await context.close();
  if (antes.sw <= antes.cw || despues === antes.sl) throw new Error(JSON.stringify({ ...antes, despues }));
  return `ancho ${antes.sw}/${antes.cw}, desplazamiento ${antes.sl} -> ${despues}`;
});
async function manual({ buscar, nuevo, dia: d, hora, minutos }) {
  await friend.goto(`/panel/agenda?dia=${d < hoy ? hoy : d}`);
  await friend.getByRole("link", { name: "Nuevo turno" }).filter({ visible: true }).first().click();
  await friend.getByRole("heading", { name: "Nuevo turno", level: 1 }).waitFor();
  await friend.getByLabel("Buscar por nombre o teléfono").fill(buscar);
  if (nuevo) {
    await friend.getByRole("button", { name: "Cliente nuevo" }).click();
    await friend.getByLabel("Nombre").fill(nuevo.nombre);
    await friend.getByLabel("Teléfono", { exact: true }).fill(nuevo.tel);
    await friend.getByLabel("Email").fill(nuevo.email);
  } else {
    await friend.getByRole("list", { name: "Clientes encontrados" }).getByRole("button").first().click();
  }
  await friend.getByLabel("Servicio").selectOption({ label: "Corte Navaja" });
  await friend.getByLabel("Quién lo hace").selectOption({ index: 0 });
  await friend.getByLabel("Día", { exact: true }).fill(d);
  await friend.getByLabel("Horas").selectOption(hora);
  await friend.getByLabel("Minutos").selectOption(minutos);
  await friend.getByRole("button", { name: "Guardar turno" }).click();
  const hoja = friend.getByRole("dialog");
  const confirmar = friend.getByRole("button", { name: "Sí, cargarlo igual" });
  await hoja.or(confirmar).first().waitFor();
  if (await confirmar.isVisible()) await confirmar.click();
  await hoja.getByText("Turno cargado.").waitFor();
  return hoja;
}
let idManual = "";
await step("Nuevo turno: crear un cliente", async () => {
  await manual({ buscar: "Marta", nuevo: { nombre: "Marta Inventada", tel: "11 5555-9876", email: "marta.guia@example.com" }, dia, hora: "17", minutos: "00" });
  await shot(friend, "turno-cargado");
  idManual = new URL(friend.url()).searchParams.get("turno");
});
await step("Nuevo turno: buscar un cliente que ya existe", async () => {
  await manual({ buscar: "Cliente Inv", dia, hora: "18", minutos: "00" });
});
const abrir = async (id, d) => {
  await friend.goto(`/panel/agenda?dia=${d}`);
  await friend.locator(`[data-turno="${id}"]`).filter({ visible: true }).first().click();
  const hoja = friend.getByRole("dialog");
  await hoja.getByRole("heading", { name: "Emails al cliente" }).waitFor();
  return hoja;
};
await step("Email no enviado: la tarjeta lo marca y en el detalle se puede Reenviar (falla simulada en la base de la copia)", async () => {
  psql(`update notification set status='fallido', last_error='simulado QA' where appointment_id='${idManual}' and kind='confirmacion'`);
  await friend.goto(`/panel/agenda?dia=${dia}`);
  await friend.locator(`[data-turno="${idManual}"]`).filter({ visible: true }).getByText("Email no enviado").waitFor();
  const hoja = await abrir(idManual, dia);
  await hoja.getByRole("button", { name: "Reenviar" }).click();
  await hoja.getByText("Lo estamos enviando.").waitFor();
});
await step("Detalle: mover a otro horario", async () => {
  const hoja = await abrir(idManual, dia);
  await hoja.getByRole("button", { name: "Mover" }).click();
  await hoja.getByLabel("Horas").selectOption("16");
  await hoja.getByLabel("Minutos").selectOption("00");
  await hoja.getByRole("button", { name: "Guardar cambio" }).click();
  const confirmar = hoja.getByRole("button", { name: /^Sí, / });
  await hoja.getByText("Turno movido.").or(confirmar).first().waitFor();
  if (await confirmar.isVisible()) await confirmar.click();
  await hoja.getByText("Turno movido.").waitFor();
});
await step("Detalle: cancelar con motivo", async () => {
  const hoja = await abrir(idManual, dia);
  await hoja.getByRole("button", { name: "Cancelar turno" }).click();
  await hoja.getByLabel("Motivo (opcional, solo lo ve tu equipo)").fill("Prueba de la guia");
  await hoja.getByRole("button", { name: "Cancelar turno" }).click();
  await hoja.getByText("Turno cancelado.").waitFor();
});
await step("Detalle: marcar Vino y No vino en turnos ya empezados (hoy a las 00:05)", async () => {
  const hoja = await manual({ buscar: "Marta", dia: hoy, hora: "00", minutos: "05" });
  await hoja.getByRole("button", { name: "Vino", exact: true }).click();
  await hoja.getByText("Marcado: vino.").waitFor();
  await hoja.getByRole("button", { name: "Quitar la marca" }).click();
  await hoja.getByRole("button", { name: "No vino", exact: true }).click();
  await hoja.getByText("Marcado: no vino.").waitFor();
});
await step("Clientes: buscar por nombre y por teléfono, abrir la ficha y escribir una nota", async () => {
  await nav("Clientes");
  const buscador = friend.getByLabel("Buscar por nombre o teléfono");
  await buscador.fill("5555-9876");
  await friend.getByRole("link", { name: /Marta Inventada/ }).waitFor();
  await buscador.fill("Cliente Inv");
  await friend.getByRole("link", { name: /Cliente Inventado/ }).click();
  await friend.getByRole("heading", { name: "Cliente Inventado", level: 1 }).waitFor();
  await friend.getByLabel("Solo la ve el dueño").fill("Nota de la guia");
  await friend.getByRole("button", { name: "Guardar nota" }).click();
  await friend.getByText("Nota guardada.").waitFor();
  await shot(friend, "ficha");
});
await step("Clientes: cancelar sus turnos futuros", async () => {
  await friend.getByRole("region", { name: "Próximos" }).getByRole("button", { name: "Cancelar turnos futuros" }).click();
  await friend.getByRole("button", { name: /^Cancelar \d+ turnos?$/ }).click();
  await friend.getByText(/^Cancelamos /).waitFor();
});
await step("Clientes: borrar sus datos (pide la casilla)", async () => {
  await friend.getByRole("button", { name: "Borrar datos del cliente" }).click();
  await friend.getByRole("button", { name: "Borrar datos del cliente" }).click();
  await friend.getByText("Marcá la casilla para confirmar.").waitFor();
  await friend.getByRole("checkbox", { name: "Entiendo que no se puede deshacer" }).check();
  await friend.getByRole("button", { name: "Borrar datos del cliente" }).click();
  await friend.getByRole("heading", { name: "Cliente eliminado", level: 1 }).waitFor();
});
await step("Invitar a un profesional desde Equipo y ver que solo ve su agenda", async () => {
  await nav("Equipo");
  await friend.getByRole("main").getByRole("link", { name: /Caro QA/ }).click();
  await friend.getByLabel("Email").fill("caro.guia@example.com");
  await friend.getByRole("button", { name: "Mandar invitación" }).click();
  await friend.getByText("Le mandamos la invitación a caro.guia@example.com").waitFor();
  const r = ultimo(" -- caro.guia@example.com");
  const url = r.stdout.split(/\r?\n/).find((l) => l.startsWith("http://"));
  const pro = await (await browser.newContext({ baseURL: BASE })).newPage();
  await pro.goto(url);
  await pro.locator("main h1").first().waitFor();
  await shot(pro, "profesional-invitacion");
  await pro.getByRole("button", { name: "Continuar" }).click();
  await pro.getByLabel("Elegí una contraseña").fill("clave-de-caro-qa-8812");
  await pro.getByLabel("Repetí la contraseña").fill("clave-de-caro-qa-8812");
  await pro.getByRole("button", { name: /^Activar/ }).click();
  await pro.waitForURL(/\/panel/);
  await pro.goto(`/panel/agenda?dia=${dia}`);
  await pro.locator("[data-agenda-lista], main h1").first().waitFor();
  await pro.waitForLoadState("networkidle");
  if (await pro.getByRole("link", { name: "Clientes" }).count()) throw new Error("el profesional ve Clientes");
  await shot(pro, "profesional");
  await pro.context().close();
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
