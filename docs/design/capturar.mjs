// Capturas y verificaciones de las maquetas estáticas (etapa 3).
// Uso: node docs/design/capturar.mjs
// Abre cada HTML con file://, bloquea toda petición que no sea file://, mide scroll
// horizontal, tamaño de fuente de los campos públicos, objetivos táctiles, corre axe-core
// y guarda capturas PNG en docs/design/capturas/ y el informe en docs/evidencia/.
// En la captura de página completa las barras fijas inferiores se dibujan al final de la
// página (en pantalla quedan fijas); las páginas públicas tienen además una captura
// "-pantalla" con lo que se ve al abrirlas en un celular.
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "../..");
const maquetas = path.join(aqui, "maquetas");
const capturas = path.join(aqui, "capturas");
const informe = path.join(raiz, "docs/evidencia/etapa-3-fe-maquetas.txt");
fs.mkdirSync(capturas, { recursive: true });

const MOVIL = 375;
const ESCRITORIO = 1280;
const objetivos = [
  ["index.html", "", [MOVIL, ESCRITORIO]],
  ["componentes.html", "", [MOVIL, ESCRITORIO]],
  ["publica-barberia.html", "", [MOVIL]],
  ["publica-unas.html", "", [MOVIL]],
  ["publica-pestanas.html", "", [MOVIL]],
  ["estados.html", "", [MOVIL]],
  ...["paso-servicio", "paso-profesional", "paso-hora", "paso-sin-horarios", "paso-datos", "paso-tomado", "paso-confirmado"].map((h) => ["reserva.html", h, [MOVIL]]),
  ...["turno", "cancelar", "cancelado", "reprogramar", "reprogramado", "fuera-de-plazo"].map((h) => ["gestion.html", h, [MOVIL]]),
  ["panel-agenda-dia.html", "", [MOVIL, ESCRITORIO]],
  ["panel-agenda-semana.html", "", [MOVIL, ESCRITORIO]],
  ["panel-servicios-horarios.html", "", [MOVIL, ESCRITORIO]],
  ["admin-negocios.html", "", [MOVIL, ESCRITORIO]],
  ["admin-negocio.html", "", [MOVIL, ESCRITORIO]],
  ["admin-auditoria.html", "", [MOVIL, ESCRITORIO]],
];

const lineas = [];
const log = (s) => { lineas.push(s); console.log(s); };
let problemas = 0;

const navegador = await chromium.launch();
log(`Maquetas BENi etapa 3 — ${new Date().toISOString()}`);
log(`Chromium ${navegador.version()} · axe-core con etiquetas wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`);
log("");

for (const ancho of [MOVIL, ESCRITORIO]) {
  const contexto = await navegador.newContext({
    viewport: { width: ancho, height: ancho === MOVIL ? 812 : 800 },
    deviceScaleFactor: 1,
    isMobile: ancho === MOVIL,
    hasTouch: ancho === MOVIL,
    locale: "es-AR",
  });
  const bloqueadas = [];
  let archivos = 0;
  await contexto.route("**/*", (ruta) => {
    const url = ruta.request().url();
    if (url.startsWith("file:")) { archivos++; return ruta.continue(); }
    bloqueadas.push(url);
    return ruta.abort();
  });

  for (const [archivo, ancla, anchos] of objetivos) {
    if (!anchos.includes(ancho)) continue;
    const pagina = await contexto.newPage();
    const url = pathToFileURL(path.join(maquetas, archivo)).href + (ancla ? `#${ancla}` : "");
    await pagina.goto(url, { waitUntil: "load" });
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)));
    const datos = await pagina.evaluate(() => {
      const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden"; };
      const campos = [...document.querySelectorAll("input:not([type=radio]):not([type=checkbox]), textarea, select")].filter(visible);
      const controles = [...document.querySelectorAll("a, button, label.hora, label.dia, label.opcion, label.casilla, label.interruptor")]
        .filter(visible)
        .filter((el) => !el.closest("p, td, li.indice-lista > p, .t-small") || el.matches(".btn, .enlace-acento"))
        .filter((el) => !el.classList.contains("enlace") && !el.classList.contains("saltar") && !el.classList.contains("fila-link"));
      const chicos = controles.map((el) => { const r = el.getBoundingClientRect(); return { el: (el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((c) => c.h < 44 || c.w < 44);
      return {
        anchoVentana: window.innerWidth,
        anchoDocumento: document.documentElement.scrollWidth,
        geist: document.fonts.check("16px Geist"),
        publica: document.body.classList.contains("publica"),
        fuentesCampos: [...new Set(campos.map((c) => getComputedStyle(c).fontSize))],
        chicos,
      };
    });
    const axe = await new AxeBuilder({ page: pagina }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    const graves = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    const otras = axe.violations.filter((v) => !(v.impact === "serious" || v.impact === "critical"));
    await pagina.evaluate(() => window.scrollTo(0, 0));
    const nombre = `${archivo.replace(/\.html$/, "")}${ancla ? `--${ancla}` : ""}-${ancho}.png`;
    if (archivo.startsWith("publica-")) await pagina.screenshot({ path: path.join(capturas, nombre.replace(/\.png$/, "-pantalla.png")) });
    await pagina.addStyleTag({ content: ".barra-reserva, .app-tabs { position: static !important; }" });
    await pagina.screenshot({ path: path.join(capturas, nombre), fullPage: true });

    const scrollOk = datos.anchoVentana === ancho && datos.anchoDocumento <= ancho;
    const camposOk = !datos.publica || datos.fuentesCampos.every((f) => f === "16px");
    if (!scrollOk || !camposOk || graves.length || !datos.geist) problemas++;
    log(`${archivo}${ancla ? `#${ancla}` : ""} @${ancho}px -> ${nombre}`);
    log(`  pedido ${ancho} / ventana ${datos.anchoVentana} / documento ${datos.anchoDocumento}: ${scrollOk ? "sin scroll horizontal" : "SCROLL HORIZONTAL"}`);
    log(`  Geist cargada: ${datos.geist ? "sí" : "NO"}`);
    if (datos.publica) log(`  fuente de campos visibles: ${datos.fuentesCampos.length ? datos.fuentesCampos.join(", ") : "(sin campos visibles)"} ${camposOk ? "OK" : "NO CUMPLE 16px"}`);
    log(`  axe: ${axe.passes.length} reglas pasan, ${graves.length} violaciones serias/críticas, ${otras.length} menores`);
    for (const v of axe.violations) log(`    [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodos) ej.: ${v.nodes[0]?.target.join(" ")}`);
    if (datos.chicos.length) log(`  controles de menos de 44px (${datos.chicos.length}): ${datos.chicos.slice(0, 8).map((c) => `"${c.el}" ${c.w}x${c.h}`).join("; ")}${datos.chicos.length > 8 ? " ..." : ""}`);
    else log("  controles de menos de 44px: ninguno");
    await pagina.close();
  }
  log("");
  log(`Red @${ancho}px: ${archivos} peticiones file:// servidas, ${bloqueadas.length} peticiones no-file bloqueadas${bloqueadas.length ? `: ${[...new Set(bloqueadas)].join(", ")}` : ""}`);
  if (bloqueadas.length) problemas++;
  log("");
  await contexto.close();
}
await navegador.close();

const pesos = fs.readdirSync(capturas).filter((f) => f.endsWith(".png")).map((f) => fs.statSync(path.join(capturas, f)).size);
log(`Capturas: ${pesos.length} PNG, ${(pesos.reduce((a, b) => a + b, 0) / 1024).toFixed(0)} KB en total, la mayor ${(Math.max(...pesos) / 1024).toFixed(0)} KB`);
log(problemas ? `RESULTADO: ${problemas} página(s) con problemas` : "RESULTADO: sin problemas (scroll, fuente, axe serio/crítico, red)");
fs.mkdirSync(path.dirname(informe), { recursive: true });
fs.writeFileSync(informe, lineas.join("\n") + "\n");
process.exitCode = problemas ? 1 : 0;
