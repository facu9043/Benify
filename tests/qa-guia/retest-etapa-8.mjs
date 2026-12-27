// Re-test de QA de la etapa 8 en `npm run dev`, con Chromium real, sobre la copia de la guía ya recorrida
// (guia-etapa-8.mjs deja el negocio "la-navaja-qa"). QA8-01..05, semana con medianoche, búsqueda y celular.
// Uso: node retest-etapa-8.mjs <repo> <capturas> [url base]. Usa el contenedor beni-qa-guia-db-1.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";

const [repo, shots, BASE = "http://127.0.0.1:3135"] = process.argv.slice(2);
const require = createRequire(path.join(repo, "package.json"));
const { chromium, devices } = require("@playwright/test");
const out = (...a) => console.log(...a);
const failures = [];
const zona = "America/Argentina/Buenos_Aires";
const diaAR = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: zona });
const iso = (d, h) => `${d}T${h}:00-03:00`;
const psql = (q) => {
  const r = spawnSync("docker", ["exec", "beni-qa-guia-db-1", "psql", "-U", "beni", "-d", "beni", "-tAc", q], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const check = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const browser = await chromium.launch();
const contexto = (opts) => browser.newContext({ baseURL: BASE, locale: "es-AR", timezoneId: zona, ...opts });
const base = await contexto({ viewport: { width: 1280, height: 800 } });
const desk = await base.newPage();
desk.setDefaultTimeout(30_000);
await desk.goto("/ingresar");
await desk.waitForLoadState("networkidle");
await desk.getByLabel("Email").fill("amigo@example.com");
await desk.getByLabel("Contraseña", { exact: true }).fill("clave-del-amigo-qa-5521");
await desk.getByRole("button", { name: "Ingresar", exact: true }).click();
await desk.waitForURL(/\/panel/);
const storageState = await base.storageState();
const movil = await (await contexto({ ...devices["Pixel 7"], storageState })).newPage();
const chico = await (await contexto({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState })).newPage();
movil.setDefaultTimeout(30_000);
chico.setDefaultTimeout(30_000);
const errores = [];
for (const p of [desk, movil, chico]) p.on("pageerror", (e) => errores.push(e.message));

async function step(name, fn, page = desk) {
  if (process.env.SOLO && !new RegExp(process.env.SOLO).test(name)) return;
  try {
    const d = await fn();
    out(`OK    ${name}${d ? ` -> ${d}` : ""}`);
  } catch (error) {
    failures.push(name);
    await page.screenshot({ path: path.join(shots, `retest-falla-${failures.length}.png`) }).catch(() => {});
    out(`FALLA ${name}\n      ${String(error.message).split("\n").slice(0, 8).join("\n      ")}`);
  }
}
const api = (method, url, body) =>
  desk.evaluate(
    async ([method, url, body]) => {
      const r = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    [method, url, body],
  );
const ok = async (method, url, body) => {
  const r = await api(method, url, body);
  check(r.status < 300, `${method} ${url}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};

const negocio = psql("select id from business where slug='la-navaja-qa'");
const pros = await ok("GET", "/api/v1/panel/professionals");
const servicio = (await ok("GET", "/api/v1/panel/services"))[0];
const caro = pros.find((p) => p.displayName === "Caro QA");
const yo = pros.find((p) => p.id !== caro.id);
let serie = 0;
async function cargar(nombre, dia, hora, extra = {}, pro = yo.id) {
  serie += 1;
  const body = { client: { name: nombre, phone: `11 4321-${String(1000 + serie)}`, email: extra.email ?? null }, serviceId: servicio.id, professionalId: pro, startsAt: iso(dia, hora), comment: null };
  let r = await api("POST", "/api/v1/panel/appointments", body);
  if (r.status === 409) r = await api("POST", "/api/v1/panel/appointments", { ...body, allowOutsideHours: true, allowOverTimeOff: true });
  check(r.status === 201 || r.status === 200, `alta ${nombre}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.appointment;
}
const tarjeta = (page, id) => page.locator(`[data-agenda-lista] [data-turno="${id}"]`).filter({ visible: true }).first();
const lista = (page) => page.locator("[data-agenda-lista]");
const ir = async (page, q) => {
  await page.goto(`/panel/agenda?${q}`);
  await page.locator("[data-agenda-lista]").first().waitFor({ state: "attached" });
  await page.waitForLoadState("networkidle");
};
async function quedaAbierto(page, id, etiqueta) {
  await page.getByRole("dialog").waitFor();
  await page.waitForTimeout(3000);
  check((await page.getByRole("dialog").count()) === 1, `${etiqueta}: el detalle no está a los 3 s`);
  check(page.url().includes(`turno=${id}`), `${etiqueta}: URL ${page.url()}`);
}
async function quedaCerrado(page, etiqueta) {
  await page.waitForTimeout(1200);
  check((await page.getByRole("dialog").count()) === 0, `${etiqueta}: el diálogo sigue`);
  check(!page.url().includes("turno="), `${etiqueta}: URL ${page.url()}`);
}

const d4 = diaAR(4);
const t1 = await cargar("Retest Detalle", d4, "10:00", { email: "retest.detalle@example.com" });

for (const [nombre, page] of [["1280", desk], ["390", chico], ["Pixel 7", movil]]) {
  await step(`QA8-01 (${nombre}, npm run dev): toque, Cerrar, reabrir, Esc, atrás, adelante, recargar, doble clic`, async () => {
    await ir(page, `dia=${d4}`);
    await tarjeta(page, t1.id).click();
    await quedaAbierto(page, t1.id, "toque");
    await page.screenshot({ path: path.join(shots, `retest-detalle-${nombre.replace(" ", "")}.png`) });
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await quedaCerrado(page, "Cerrar");
    await tarjeta(page, t1.id).click();
    await quedaAbierto(page, t1.id, "reabrir");
    await page.keyboard.press("Escape");
    await quedaCerrado(page, "Esc");
    await tarjeta(page, t1.id).click();
    await quedaAbierto(page, t1.id, "tercera");
    await page.goBack();
    await quedaCerrado(page, "atrás");
    await page.goForward();
    await quedaAbierto(page, t1.id, "adelante");
    await page.reload();
    await quedaAbierto(page, t1.id, "recargar (URL directa)");
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await quedaCerrado(page, "Cerrar tras recargar");
    await ir(page, `dia=${d4}`);
    await tarjeta(page, t1.id).dblclick();
    await quedaAbierto(page, t1.id, "doble clic");
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await quedaCerrado(page, "Cerrar tras doble clic");
    return "9 caminos";
  }, page);
}

await step("QA8-02: feriado en un día sin turnos (escritorio y celular)", async () => {
  const libre = diaAR(12);
  await ok("POST", "/api/v1/panel/time-off", { professionalId: null, startsAt: iso(libre, "00:00"), endsAt: iso(diaAR(13), "00:00"), kind: "feriado", reason: null });
  for (const [n, page] of [["1280", desk], ["pixel", movil]]) {
    await ir(page, `dia=${libre}`);
    await lista(page).getByRole("list", { name: "Bloqueos del día" }).filter({ visible: true }).getByText("Feriado", { exact: true }).waitFor({ timeout: 8000 });
    await lista(page).getByText("No hay turnos para este día").filter({ visible: true }).waitFor();
    await page.screenshot({ path: path.join(shots, `retest-feriado-${n}.png`) });
  }
});

await step("QA8-05: el email No enviado muestra tipo, fecha y estado", async () => {
  psql(`update notification set status='fallido', last_error='simulado QA' where appointment_id='${t1.id}' and kind='confirmacion'`);
  await ir(desk, `dia=${d4}&turno=${t1.id}`);
  const item = desk.getByRole("dialog").locator("li.email-fallido");
  await item.waitFor();
  const texto = (await item.innerText()).replace(/\s+/g, " ");
  check(/No enviado: .+\./.test(texto) && /\d{1,2}[:/ ].*\d/.test(texto) && /\d{1,2}:\d{2}/.test(texto), texto);
  await desk.screenshot({ path: path.join(shots, "retest-email-no-enviado.png") });
  return texto;
});

await step("Semana que cruza la medianoche: 23:45 aparece en los dos días (escritorio y celular)", async () => {
  const offset = [2, 3, 5, 6, 7].find((o) => new Date(`${diaAR(o)}T12:00:00Z`).getUTCDay() !== 0);
  const dia = diaAR(offset);
  const sig = diaAR(offset + 1);
  const t = await cargar("Noa Trasnoche", dia, "23:45");
  await ir(desk, `dia=${dia}&vista=semana&pro=${yo.id}`);
  const piezas = desk.locator(`[data-agenda-lista] [data-turno="${t.id}"]`).filter({ visible: true });
  await piezas.first().waitFor();
  const textos = (await piezas.allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
  await desk.screenshot({ path: path.join(shots, "retest-medianoche-1280.png"), fullPage: true });
  check(textos.length === 2 && textos[0].includes("23:45") && textos[1].includes("Viene de ayer, hasta 00:15"), JSON.stringify(textos));
  await ir(movil, `dia=${dia}&vista=semana&pro=${yo.id}`);
  const fila = movil.locator("section.solo-movil ol > li").filter({ has: movil.locator(`a[href*="dia=${sig}"]`) });
  const filaTexto = (await fila.innerText()).replace(/\s+/g, " ");
  await movil.screenshot({ path: path.join(shots, "retest-medianoche-pixel.png"), fullPage: true });
  check(filaTexto.includes("00:00 Noa Trasnoche"), filaTexto);
  // Vista de día del día siguiente: también se ve.
  await ir(desk, `dia=${sig}`);
  await tarjeta(desk, t.id).waitFor();
  return `${textos.join(" | ")} | celular: ${filaTexto}`;
});

await step("Búsqueda sin acentos: lista de clientes y buscador del turno manual", async () => {
  await cargar("Zúñiga Peña", diaAR(6), "11:00");
  await cargar("Begoña Müller", diaAR(6), "12:00");
  const casos = [["zuniga", "Zúñiga Peña"], ["ZUÑIGA", "Zúñiga Peña"], ["zúñiga", "Zúñiga Peña"], ["pena", "Zúñiga Peña"], ["peña", "Zúñiga Peña"], ["begona muller", "Begoña Müller"], ["MÜLLER", "Begoña Müller"]];
  await desk.goto("/panel/clientes");
  await desk.waitForLoadState("networkidle");
  const buscar = desk.getByLabel("Buscar por nombre o teléfono");
  const filas = desk.locator("a.fila-cliente");
  for (const [q, esperado] of casos) {
    await buscar.fill("zzz-nadie");
    await desk.getByText("No encontramos a nadie con «zzz-nadie»").waitFor();
    await buscar.fill(q);
    await filas.filter({ hasText: esperado }).waitFor({ timeout: 8000 });
    check((await filas.count()) === 1, `${q}: ${await filas.count()} resultados`);
  }
  await buscar.fill("zunigax");
  await desk.getByText("No encontramos a nadie con «zunigax»").waitFor();
  await desk.goto(`/panel/agenda/nuevo?dia=${diaAR(6)}`);
  await desk.waitForLoadState("networkidle");
  for (const [q, esperado] of casos.slice(0, 2).concat([casos[5]])) {
    await desk.getByLabel("Buscar por nombre o teléfono").fill(q);
    await desk.getByRole("list", { name: "Clientes encontrados" }).getByRole("button", { name: new RegExp(esperado) }).waitFor({ timeout: 8000 });
  }
  return `${casos.length} textos en la lista, 3 en el turno manual, 1 control negativo`;
});

await step("QA8-04: profesional desactivado rotulado Inactivo (celular y escritorio)", async () => {
  const ids = (await ok("GET", "/api/v1/panel/professionals")).map((p) => p.id);
  await ok("PUT", `/api/v1/panel/services/${servicio.id}/professionals`, { professionalIds: ids });
  const t = await cargar("Lía Inactiva", diaAR(8), "10:00", {}, caro.id);
  await ok("PATCH", `/api/v1/panel/professionals/${caro.id}`, { active: false });
  for (const [n, page] of [["1280", desk], ["pixel", movil], ["390", chico]]) {
    await ir(page, `dia=${diaAR(8)}`);
    await tarjeta(page, t.id).waitFor();
    await lista(page).getByText("Inactivo").filter({ visible: true }).first().waitFor({ timeout: 8000 });
    if (n !== "1280") await page.getByRole("button", { name: "Caro QA Inactivo" }).waitFor({ timeout: 8000 });
    await page.screenshot({ path: path.join(shots, `retest-inactivo-${n}.png`) });
  }
});

await step("Regresión rápida en celular (Pixel 7): día, semana, detalle (mover y cancelar), clientes; sin scroll horizontal", async () => {
  const sinScroll = async (n) => {
    const px = await movil.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(px <= 0, `${n}: scroll horizontal ${px} px`);
  };
  const t = await cargar("Regresion Celular", diaAR(11), "10:00");
  await ir(movil, `dia=${diaAR(11)}`);
  await sinScroll("día");
  await tarjeta(movil, t.id).tap();
  await quedaAbierto(movil, t.id, "tap");
  const hoja = movil.getByRole("dialog");
  await hoja.getByRole("button", { name: "Mover" }).tap();
  await hoja.getByLabel("Horas").selectOption("15");
  await hoja.getByLabel("Minutos").selectOption("00");
  await hoja.getByRole("button", { name: "Guardar cambio" }).tap();
  const confirmar = hoja.getByRole("button", { name: "Sí, moverlo igual" });
  await hoja.getByText("Turno movido.").or(confirmar).first().waitFor();
  if (await confirmar.isVisible()) await confirmar.tap();
  await hoja.getByText("Turno movido.").waitFor();
  await hoja.getByRole("button", { name: "Cancelar turno" }).tap();
  await hoja.getByRole("button", { name: "Cancelar turno" }).tap();
  await hoja.getByText("Turno cancelado.").waitFor();
  await movil.screenshot({ path: path.join(shots, "retest-celular-cancelado.png") });
  await hoja.getByRole("button", { name: "Cerrar" }).tap();
  await quedaCerrado(movil, "Cerrar");
  await movil.getByRole("link", { name: "Semana", exact: true }).tap();
  await movil.waitForURL(/vista=semana/);
  await movil.waitForLoadState("networkidle");
  await sinScroll("semana");
  await movil.goto("/panel/clientes");
  await movil.locator("a.fila-cliente").first().tap();
  await movil.locator("main h1").first().waitFor();
  await sinScroll("ficha");
}, movil);

await step("QA8-03: suspensión con Nuevo turno abierto: queda en solo lectura", async () => {
  await desk.goto(`/panel/agenda/nuevo?dia=${diaAR(10)}`);
  await desk.waitForLoadState("networkidle");
  await desk.getByRole("button", { name: "Cliente nuevo" }).click();
  await desk.getByLabel("Nombre").fill("No Debe Guardarse");
  await desk.getByLabel("Teléfono", { exact: true }).fill("11 4999-0001");
  await desk.getByLabel("Horas").selectOption("10");
  await desk.getByLabel("Minutos").selectOption("00");
  const antes = psql(`select status from subscription where business_id='${negocio}'`);
  psql(`update subscription set status='suspendida' where business_id='${negocio}'`);
  try {
    await desk.getByRole("button", { name: "Guardar turno" }).click();
    await desk.getByRole("button", { name: "Guardar turno" }).waitFor({ state: "detached", timeout: 10_000 });
    await desk.getByRole("alert").filter({ hasText: /lectura|suspend/i }).first().waitFor();
    const texto = (await desk.locator("main").innerText()).replace(/\s+/g, " ");
    await desk.screenshot({ path: path.join(shots, "retest-solo-lectura.png"), fullPage: true });
    check(psql(`select count(*) from client where business_id='${negocio}' and name='No Debe Guardarse'`) === "0", "se guardó");
    return texto.slice(0, 300);
  } finally {
    psql(`update subscription set status='${antes}' where business_id='${negocio}'`);
  }
});

out(`\nErrores de página: ${errores.length ? errores.join(" | ") : "ninguno"}`);
await browser.close();
out(`Pasos con falla: ${failures.length}${failures.length ? `: ${failures.join(" | ")}` : ""}`);
