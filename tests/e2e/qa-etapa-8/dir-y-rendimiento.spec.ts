import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { openSql, Tracker, type Sql } from "../support/db";
import { createAccount, E2E_PASSWORD, totpFromUri } from "../support/owners";
import { aHora, armarNegocio, capturar, cargar, CRON, diaAR, limpiarOutbox, persona, RUN } from "./ayuda";

/** DIR-06, DIR-07, DIR-08, QAI-03 y rendimiento (spec §5.2, D-69). */
const tracker = new Tracker();
let sql: Sql;

test.beforeAll(() => {
  sql = openSql();
});
test.afterAll(async () => {
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await limpiarOutbox();
  await sql.end();
});

/**
 * DIR-06. Con QA_JSQR=<ruta a jsqr> el QR se decodifica desde una captura de pantalla, como lo haría
 * la cámara (jsqr no es dependencia del proyecto); sin la variable la prueba se marca como salteada.
 */
test("DIR-06: el QR escaneado trae la misma clave que se muestra para escribir a mano", async ({ browser }, info) => {
  test.skip(!process.env.QA_JSQR, "sin QA_JSQR no hay decodificador");
  const jsQR = createRequire(__filename)(process.env.QA_JSQR!) as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
  const admin = await persona(browser, info, "admin");
  tracker.userIds.push(await createAccount(sql, { email: admin.email, name: "Director Q8", isSuperAdmin: true, canOwnBusiness: false }));
  const p = admin.page;
  const fugas: string[] = [];
  p.on("request", (r) => {
    if (`${r.url()} ${r.postData() ?? ""}`.includes("otpauth") || !r.url().startsWith(info.project.use.baseURL!)) fugas.push(r.url().slice(0, 80));
  });
  await p.goto("/admin");
  await p.getByLabel("Email").fill(admin.email);
  await p.getByLabel("Contraseña", { exact: true }).fill(E2E_PASSWORD);
  await p.getByRole("button", { name: "Ingresar", exact: true }).click();
  await p.getByLabel("Tu contraseña").fill(E2E_PASSWORD);
  const respuesta = p.waitForResponse((r) => r.url().endsWith("/two-factor/enable"));
  await p.getByRole("button", { name: "Continuar" }).click();
  const enable = await respuesta;
  expect(enable.headers()["cache-control"], "SEG-E8-P1").toContain("no-store");
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const qr = p.getByRole("img", { name: "Código QR para agregar BENi a tu app de autenticación" });
  await expect(qr).toBeVisible();
  await qr.scrollIntoViewIfNeeded();
  // Margen blanco alrededor, como ve la cámara.
  const caja = (await qr.boundingBox())!;
  const png = await p.screenshot({ clip: { x: caja.x - 8, y: caja.y - 8, width: caja.width + 16, height: caja.height + 16 } });
  const { data, info: meta } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const leido = jsQR(new Uint8ClampedArray(data), meta.width, meta.height);
  expect(leido, "el QR se tiene que poder leer").not.toBeNull();
  expect(leido!.data).toBe(totpURI);
  const manual = (await p.locator(".clave-totp").textContent())!.replace(/\s/g, "");
  const uri = new URL(leido!.data);
  expect(uri.protocol).toBe("otpauth:");
  expect(uri.searchParams.get("secret")).toBe(manual);
  console.log(`[medicion] ${info.project.name} QR de ${Math.round(caja.width)} px decodificado: otpauth://totp/${uri.pathname.slice(1).split(":")[0]}:<email> issuer=${uri.searchParams.get("issuer")}; secreto igual a la clave a mano (no se escribe)`);
  await p.getByLabel("Código de 6 números que muestra la app").fill(totpFromUri(leido!.data));
  await p.getByRole("button", { name: "Verificar y activar" }).click();
  await expect(p.getByRole("heading", { name: "Guardá tus códigos de respaldo" })).toBeVisible();
  expect(fugas, "nada sale a otro origen ni lleva otpauth").toEqual([]);
});

test("DIR-07: el cron de mantenimiento borra a los 6 meses, con los bordes", async ({ browser }, info) => {
  test.skip(info.project.name !== "escritorio", "regla del servidor");
  const n = await armarNegocio(browser, info, sql, tracker, "retencion", { pros: [] });
  const pasado = await cargar(n, { dia: diaAR(3), hora: "10:00" });
  const futuro = await cargar(n, { dia: diaAR(4), hora: "10:00" });
  await sql`update appointment set starts_at = now() - interval '8 months', ends_at = now() - interval '8 months' + interval '30 minutes', occupied_until = now() - interval '8 months' + interval '30 minutes' where id = ${pasado.id}`;
  const casos: [string, string | null, string, string, boolean][] = [
    // [nombre, turno, estado, antigüedad, se conserva]
    ["enviado-6m+1d", pasado.id, "enviado", "6 months 1 day", false],
    ["fallido-6m+1d", pasado.id, "fallido", "6 months 1 day", false],
    ["cancelado-6m+1d", pasado.id, "cancelado", "6 months 1 day", false],
    ["sin-turno-6m+1d", null, "enviado", "6 months 1 day", false],
    ["enviado-6m-1d", pasado.id, "enviado", "6 months -1 day", true],
    ["pendiente-viejo", pasado.id, "pendiente", "8 months", true],
    ["viejo-de-turno-futuro", futuro.id, "enviado", "8 months", true],
  ];
  for (const [nombre, turno, estado, edad] of casos) {
    await sql`insert into notification (business_id, appointment_id, kind, to_email, status, scheduled_for, next_attempt_at, dedupe_key, created_at)
      values (${n.id}, ${turno}, 'confirmacion', 'q8-ret@example.com', ${estado}::notification_status, now() - ${edad}::interval, ${estado === "pendiente" ? new Date(Date.now() + 86_400_000) : null}, ${`q8-${RUN}-${nombre}`}, now() - ${edad}::interval)`;
  }
  const pedidos: [string, string, string, boolean][] = [
    ["descartado-6m+1d", "descartado", "6 months 1 day", false],
    ["descartado-6m-1d", "descartado", "6 months -1 day", true],
    ["nuevo-viejo", "nuevo", "8 months", true],
  ];
  for (const [nombre, estado, edad] of pedidos) {
    await sql`insert into access_request (name, email, business_name, category, status, resolved_at, created_at, discard_reason)
      values ('Q8', ${`q8-ret-${RUN}-${nombre}@example.com`}, 'Q8', 'barberia', ${estado}::access_request_status, ${estado === "descartado" ? sql`now() - ${edad}::interval` : null}, now() - interval '9 months', ${estado === "descartado" ? "QA" : null})`;
  }
  const auditoria = async () => (await sql<{ t: number }[]>`select count(*)::int as t from admin_audit_log`)[0]!.t;
  const antes = await auditoria();
  try {
    const cli = await persona(browser, info, "cron");
    expect((await cli.api("POST", "/api/cron/maintenance", { headers: { authorization: "Bearer incorrecto" } })).status).toBe(401);
    expect((await cli.api("POST", "/api/cron/maintenance", { headers: { authorization: `Bearer ${CRON}` } })).status).toBe(200);
    const quedan = (await sql<{ k: string }[]>`select dedupe_key as k from notification where dedupe_key like ${`q8-${RUN}-%`}`).map((f) => f.k.replace(`q8-${RUN}-`, "")).sort();
    expect(quedan).toEqual(casos.filter((c) => c[4]).map((c) => c[0]).sort());
    const pq = (await sql<{ e: string }[]>`select email as e from access_request where email like ${`q8-ret-${RUN}-%`}`).map((f) => f.e.split(`${RUN}-`)[1]!.split("@")[0]!).sort();
    expect(pq).toEqual(pedidos.filter((c) => c[3]).map((c) => c[0]).sort());
    expect(await auditoria(), "no toca la auditoría").toBe(antes);
    // 06.6: lo borrado por retención no aparece en el detalle ni da error.
    await sql`delete from notification where appointment_id = ${pasado.id}`;
    expect((await n.dueno.get(`/api/v1/panel/appointments/${pasado.id}`)).json.notifications).toEqual([]);
    console.log(`[medicion] DIR-07: quedaron ${quedan.join(", ")}; pedidos ${pq.join(", ")}; auditoría ${antes} filas sin cambios`);
  } finally {
    await sql`delete from access_request where email like ${`q8-ret-${RUN}-%`}`;
  }
});

test("QAI-03: la tarjeta '¿Quiénes lo hacen?' tiene margen interior", async ({ browser }, info) => {
  const n = await armarNegocio(browser, info, sql, tracker, "margen", { pros: ["Bruno Paz"] });
  const page = n.dueno.page;
  await page.goto("/panel/servicios/nuevo");
  const titulo = page.getByText("¿Quiénes lo hacen?");
  await expect(titulo).toBeVisible();
  const m = await titulo.evaluate((el) => {
    let tarjeta = el.parentElement!;
    while (tarjeta && parseFloat(getComputedStyle(tarjeta).borderTopWidth) === 0 && !tarjeta.classList.contains("tarjeta")) tarjeta = tarjeta.parentElement!;
    const c = tarjeta.getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(el);
    const t = r.getBoundingClientRect();
    const casilla = tarjeta.querySelector("input[type=checkbox]")!.closest("label")!.getBoundingClientRect();
    return { titulo: t.left - c.left, casillaIzq: casilla.left - c.left, casillaDer: c.right - casilla.right, abajo: c.bottom - casilla.bottom };
  });
  console.log(`[medicion] ${info.project.name} QAI-03 márgenes px: ${JSON.stringify(m)}`);
  await titulo.scrollIntoViewIfNeeded();
  await capturar(page, "qa8-margen");
  expect(m.titulo).toBeGreaterThanOrEqual(12);
  expect(m.casillaIzq).toBeGreaterThanOrEqual(12);
  expect(m.casillaDer).toBeGreaterThanOrEqual(12);
});

test("Rendimiento: día con 50 turnos, semana de un profesional y búsqueda entre 2.000 clientes", async ({ browser }, info) => {
  test.skip(info.project.name === "movil-iphone", "mismo motor que Pixel");
  test.setTimeout(240_000);
  const n = await armarNegocio(browser, info, sql, tracker, "perf", { pros: ["B Dos", "C Tres", "D Cuatro", "E Cinco"], horario: ["08:00", "20:00"] });
  const d = diaAR(3);
  for (let p = 0; p < 5; p++) for (let i = 0; i < 10; i++) await cargar(n, { dia: d, hora: aHora(9 * 60 + i * 45), pro: p, nombre: `Cliente ${p}-${i}` });
  // Semana de un profesional: 10 turnos por día. 2.000 clientes para la búsqueda.
  await sql`insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, source, status)
    select business_id, client_id, client_name, professional_id, service_id, starts_at + make_interval(days => i), ends_at + make_interval(days => i), occupied_until + make_interval(days => i), duration_min, price_cents, source, status
    from appointment, generate_series(1, 6) i where business_id = ${n.id} and professional_id = ${n.pros[0]!.id}`;
  await sql`insert into client (business_id, name, phone_e164) select ${n.id}, 'Persona ' || md5(i::text), '+54911' || (60000000 + i)::text from generate_series(1, 2000) i`;
  const page = n.dueno.page;

  const hasta = async (p: Page, url: string, selector: string, cuantas: number) => {
    const tiempos: number[] = [];
    for (let v = 0; v < 6; v++) {
      await p.goto(url);
      await p.waitForFunction(([s, min]) => [...document.querySelectorAll<HTMLElement>(`[data-agenda-lista] ${s}`)].filter((e) => e.checkVisibility()).length >= (min as number), [selector, cuantas] as const, { polling: "raf", timeout: 20_000 });
      tiempos.push(Math.round(await p.evaluate(() => performance.now())));
    }
    const orden = tiempos.slice(1).sort((a, b) => a - b);
    return { tiempos, mediana: orden[2]!, peor: orden[4]! };
  };
  const dia = await hasta(page, `/panel/agenda?dia=${d}`, "[data-turno]", 50);
  console.log(`[medicion] ${info.project.name} día con 50 turnos/5 profesionales, navegación→50 tarjetas visibles: ${dia.tiempos.join("/")} ms; mediana(5) ${dia.mediana}, peor ${dia.peor}`);
  expect(dia.peor).toBeLessThan(2000);
  const visibles = await page.locator("[data-agenda-lista] [data-turno]").filter({ visible: true }).count();
  expect(visibles).toBe(50);
  // En el celular la semana son 7 tarjetas de día (sin `data-turno`); en escritorio, los turnos.
  const movil = info.project.name.startsWith("movil");
  const semana = await hasta(page, `/panel/agenda?dia=${d}&vista=semana&pro=${n.pros[0]!.id}`, movil ? "section.solo-movil ol > li" : "[data-turno]", movil ? 7 : 30);
  console.log(`[medicion] ${info.project.name} semana de un profesional, navegación→tarjetas: ${semana.tiempos.join("/")} ms; mediana(5) ${semana.mediana}, peor ${semana.peor}`);
  expect(semana.peor).toBeLessThan(2000);

  await page.goto("/panel/clientes");
  await expect(page.locator("a.fila-cliente").first()).toBeVisible();
  const busquedas: number[] = [];
  const nombres = (await sql<{ name: string }[]>`select name from client where business_id = ${n.id} and name like 'Persona %' order by name desc limit 5`).map((r) => r.name);
  for (const nombre of nombres) {
    const t0 = Date.now();
    await page.getByLabel("Buscar por nombre o teléfono").fill(nombre);
    await expect(page.locator("a.fila-cliente")).toHaveCount(1);
    await expect(page.locator("a.fila-cliente").first()).toContainText(nombre);
    busquedas.push(Date.now() - t0);
  }
  console.log(`[medicion] ${info.project.name} buscar entre 2.000+ clientes, tecleo→resultado (incluye 250 ms de espera propia): ${busquedas.join("/")} ms`);
  expect(Math.max(...busquedas)).toBeLessThan(1000);
});
