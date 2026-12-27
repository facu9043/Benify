import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openSql, Tracker, type Sql } from "../support/db";
import { waitForMessage } from "../support/outbox";
import type { Actor } from "../support/actor";
import { objetivos44, revisarAxe, sinDesborde } from "../frontend/ayuda";
import {
  aHora, armarNegocio, capturar, cargar, cerrarPersonas, detalle, diaAR, iso, limpiarOutbox, minutosAhora, profesionalConLogin, RUN, suscripcion, telefono,
  type Negocio,
} from "./ayuda";

/** HU-PAN-01/05/07/08 y HU-PRF-01 en pantalla: escritorio y celulares emulados. */
const tracker = new Tracker();
let sql: Sql;

test.beforeAll(() => {
  sql = openSql();
});
test.afterEach(cerrarPersonas);
test.afterAll(async () => {
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await limpiarOutbox();
  await sql.end();
});

const esMovil = (info: TestInfo) => info.project.name.startsWith("movil");
const lista = (page: Page) => page.locator("[data-agenda-lista]");
const tarjeta = (page: Page, id: string) => page.locator(`[data-agenda-lista] [data-turno="${id}"]`).filter({ visible: true }).first();
async function ver(page: Page, query: string) {
  await page.goto(`/panel/agenda?${query}`);
  await expect(lista(page)).toBeVisible();
}

test("01.1/01.2/01.4/01.7 y E8-01: hoy, navegación, recarga, atrás, resumen, cancelados y medianoche", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const n = await armarNegocio(browser, info, sql, tracker, "agenda");
  const page = n.dueno.page;
  const d = diaAR(3);
  const noche = await cargar(n, { dia: d, hora: "23:30", servicio: "color", nombre: `Noche ${RUN}` });
  const libre = await cargar(n, { dia: d, hora: "10:00", nombre: `Libre ${RUN}` });
  const tapado = await cargar(n, { dia: d, hora: "12:00", nombre: `Tapado ${RUN}` });
  for (const t of [libre, tapado]) expect((await n.dueno.post(`/api/v1/panel/appointments/${t.id}/cancel`, { version: t.version })).status).toBe(200);
  const nuevo = await cargar(n, { dia: d, hora: "12:00", nombre: `Reemplazo ${RUN}` });

  await page.goto("/panel/agenda");
  await expect(page.getByRole("button", { name: "Hoy" })).toHaveAttribute("aria-current", "date");

  await test.step("elegir fecha, recargar, detalle y volver, atrás y Hoy", async () => {
    await page.getByLabel("Elegir fecha").fill(d);
    await expect(page).toHaveURL(new RegExp(`dia=${d}`));
    await page.reload();
    await expect(page.getByLabel("Elegir fecha")).toHaveValue(d);
    await tarjeta(page, nuevo.id).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByLabel("Elegir fecha")).toHaveValue(d);
    await tarjeta(page, nuevo.id).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(tarjeta(page, nuevo.id)).toBeFocused();
    await expect(page.getByLabel("Elegir fecha")).toHaveValue(d);
    await page.getByRole("button", { name: "Día anterior" }).click();
    await expect(page.getByLabel("Elegir fecha")).toHaveValue(diaAR(2));
  });

  await ver(page, `dia=${d}`);
  await expect(page.locator(".resumen-dia")).toHaveText("2 turnos · 2 cancelados");
  await expect(tarjeta(page, libre.id)).toHaveClass(/turno--cancelado/);
  const aparte = page.getByRole("region", { name: "Cancelados del día" });
  await expect(aparte.locator(`[data-turno="${tapado.id}"]`)).toBeVisible();
  await expect(aparte.locator(`[data-turno="${libre.id}"]`)).toHaveCount(0);

  await test.step("E8-01: medianoche", async () => {
    await expect(tarjeta(page, noche.id)).toContainText(esMovil(info) ? "hasta 00:30 (día siguiente)" : "23:30 – 00:30 (día siguiente)");
    await capturar(page, "qa8-medianoche-dia1");
    await ver(page, `dia=${diaAR(4)}`);
    await expect(tarjeta(page, noche.id)).toContainText(esMovil(info) ? "viene de ayer, hasta 00:30" : "Viene de ayer, hasta 00:30");
    await expect(page.locator(".resumen-dia")).toHaveText("0 turnos · 0 cancelados");
    await capturar(page, "qa8-medianoche-dia2");
  });

  await test.step("E8-08: celular o PC en otra zona horaria", async () => {
    const use = info.project.use;
    const tokio = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, userAgent: use.userAgent, isMobile: use.isMobile, hasTouch: use.hasTouch, timezoneId: "Asia/Tokyo", locale: "ja-JP", storageState: await n.dueno.context.storageState() });
    const p = await tokio.newPage();
    await ver(p, `dia=${d}`);
    await expect(tarjeta(p, nuevo.id)).toContainText("12:");
    await p.goto("/panel/agenda");
    await expect(p.getByLabel("Elegir fecha")).toHaveValue(diaAR(0));
    await tokio.close();
  });

  await test.step("01.4: resumen de hoy con el próximo", async () => {
    const m = Math.ceil((minutosAhora() + 30) / 5) * 5;
    if (m >= 1400) return;
    await cargar(n, { dia: diaAR(0), hora: aHora(m), pro: 1, nombre: `Proximo ${RUN}` });
    await ver(page, `dia=${diaAR(0)}`);
    await expect(page.locator(".resumen-dia")).toHaveText(`1 turno · 0 cancelados · próximo: ${aHora(m)}, Proximo ${RUN} con ${n.pros[1]!.nombre}`);
  });

  await test.step("01.8: día sin turnos, con y sin filtro", async () => {
    await ver(page, `dia=${diaAR(20)}`);
    await expect(lista(page).getByText("No hay turnos para este día").filter({ visible: true })).toBeVisible();
    await expect(lista(page).getByRole("link", { name: "Nuevo turno" }).filter({ visible: true }).first()).toBeVisible();
    if (esMovil(info)) {
      await page.getByRole("group", { name: "Profesional" }).getByRole("button", { name: new RegExp(`^${n.pros[1]!.nombre}`) }).click();
      await expect(lista(page).getByText(`${n.pros[1]!.nombre} no tiene turnos este día`).filter({ visible: true })).toBeVisible();
    }
    await ver(page, `dia=${diaAR(-1)}`);
    await expect(lista(page).getByRole("link", { name: "Nuevo turno" })).toHaveCount(0);
  });

  await test.step("E8-12: error al cargar, con Reintentar y sin decir que no hay turnos", async () => {
    await page.route("**/api/v1/panel/agenda**", (r) => r.abort());
    await page.goto(`/panel/agenda?dia=${d}`);
    await expect(page.getByText("No pudimos cargar la agenda")).toBeVisible();
    await expect(page.getByText("No hay turnos")).toHaveCount(0);
    await page.unroute("**/api/v1/panel/agenda**");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(tarjeta(page, nuevo.id)).toBeVisible();
  });

  await test.step("01.11: al volver a la pestaña aparece lo nuevo sin recargar", async () => {
    await ver(page, `dia=${d}`);
    await page.evaluate(() => ((window as unknown as { marca: number }).marca = 1));
    const otro = await cargar(n, { dia: d, hora: "17:00", pro: 1, nombre: `Aparece ${RUN}` });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(tarjeta(page, otro.id)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { marca?: number }).marca)).toBe(1);
  });
});

test("01.11: refresco cada 60 s sin perder el día, el filtro ni lo que se está escribiendo", async ({ browser }, info) => {
  test.skip(info.project.name !== "movil-pixel", "espera real de 60 s: una sola vez");
  test.setTimeout(180_000);
  const n = await armarNegocio(browser, info, sql, tracker, "refresco");
  const page = n.dueno.page;
  const d = diaAR(3);
  const t = await cargar(n, { dia: d, hora: "10:00" });
  await ver(page, `dia=${d}&pro=${n.pros[0]!.id}`);
  await tarjeta(page, t.id).click();
  const hoja = page.getByRole("dialog");
  await hoja.getByRole("button", { name: "Cancelar turno" }).click();
  await hoja.getByLabel("Motivo (opcional, solo lo ve tu equipo)").fill("escribiendo...");
  const otro = await cargar(n, { dia: d, hora: "11:00", nombre: `Tarde ${RUN}` });
  const inicio = Date.now();
  await page.waitForResponse((r) => r.url().includes("/api/v1/panel/agenda?"), { timeout: 65_000 });
  console.log(`[medicion] refresco automático a los ${Math.round((Date.now() - inicio) / 1000)} s de escribir`);
  await expect(hoja.getByLabel("Motivo (opcional, solo lo ve tu equipo)")).toHaveValue("escribiendo...");
  await hoja.getByRole("button", { name: "Cerrar" }).click();
  await expect(tarjeta(page, otro.id)).toBeVisible();
  expect(page.url()).toContain(`dia=${d}`);
  expect(page.url()).toContain(`pro=${n.pros[0]!.id}`);
});

test("01.5: un feriado o bloqueo se ve en un día sin turnos", async ({ browser }, info) => {
  const n = await armarNegocio(browser, info, sql, tracker, "feriado");
  const d = diaAR(5);
  const r = await n.dueno.post("/api/v1/panel/time-off", { professionalId: null, startsAt: iso(d, "00:00"), endsAt: iso(diaAR(6), "00:00"), kind: "feriado", reason: "QA" });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  const page = n.dueno.page;
  await ver(page, `dia=${d}`);
  await capturar(page, "qa8-feriado-sin-turnos");
  await expect(lista(page).getByText(/feriado/i).filter({ visible: true }).first(), "01.5: el feriado tiene que verse").toBeVisible({ timeout: 5000 });
});

test("01.12-01.14: nombres sin cortes con 1 y 3 profesionales, turnos de 5 a 60 min, a 360/375/1280", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const servicios = [
    { clave: "s5", min: 5, nombre: "Retoque exprés de flequillo y patillas!!" },
    { clave: "s15", min: 15, nombre: "Perfilado de barba con toalla caliente y aceites esenciales de argán y coco nutr" },
    { clave: "s30", min: 30, nombre: "Corte de pelo clásico con lavado incluido" },
    { clave: "s45", min: 45, nombre: "Otorrinolaringologíaelectroencefalografista supercalifragilístico 💈 xxxxxxxxxxx" },
    { clave: "s60", min: 60, nombre: "Coloración completa con baño de crema final" },
  ];
  const n = await armarNegocio(browser, info, sql, tracker, "cortes", { pros: [], servicios });
  const page = n.dueno.page;
  const d = diaAR(3);
  const cargarJuego = async (pro: number) => {
    let min = 10 * 60;
    for (const s of servicios) {
      await cargar(n, { dia: d, hora: aHora(min), pro, servicio: s.clave, nombre: `Maximiliano Bartolomé de la Santísima Trinidad Echeverría ${s.min}` });
      min += s.min;
    }
  };
  const medir = async (etiqueta: string, cantidad: number) => {
    await ver(page, `dia=${d}`);
    await expect(lista(page).locator("[data-turno]").filter({ visible: true })).toHaveCount(cantidad);
    const r = await page.evaluate((nombres) => {
      const tarjetas = [...document.querySelectorAll<HTMLElement>("[data-agenda-lista] [data-turno]")].filter((e) => e.checkVisibility());
      const problemas: string[] = [];
      let minAlto = 999;
      const cajas = tarjetas.map((t) => t.getBoundingClientRect());
      tarjetas.forEach((t, i) => {
        const c = cajas[i]!;
        minAlto = Math.min(minAlto, c.height);
        if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) problemas.push(`recorta ${t.textContent?.slice(0, 40)}`);
        for (const el of t.querySelectorAll<HTMLElement>("span")) {
          if (el.closest(".sr-only") || !el.textContent?.trim()) continue;
          const cs = getComputedStyle(el);
          if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") problemas.push(`ellipsis ${el.textContent.slice(0, 40)}`);
          for (const rect of el.getClientRects()) if (rect.width > 1 && (rect.right > c.right + 1 || rect.bottom > c.bottom + 1)) problemas.push(`se sale ${el.textContent.slice(0, 40)}`);
        }
        for (let j = i + 1; j < cajas.length; j++) {
          const b = cajas[j]!;
          if (c.left < b.right - 1 && b.left < c.right - 1 && c.top < b.bottom - 1 && b.top < c.bottom - 1) problemas.push(`se tapan ${i}-${j}`);
        }
      });
      const texto = tarjetas.map((t) => t.innerText.replace(/\s+/g, " ")).join("|");
      return { problemas, faltan: nombres.filter((x) => !texto.includes(x)), minAlto, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    }, servicios.map((s) => s.nombre));
    console.log(`[medicion] ${info.project.name} ${etiqueta}: ${cantidad} tarjetas, alto mínimo ${Math.round(r.minAlto)} px, problemas ${r.problemas.length}, scroll horizontal ${r.doc} px`);
    await capturar(page, `qa8-cortes-${etiqueta}`);
    expect.soft(r.problemas, etiqueta).toEqual([]);
    expect.soft(r.faltan, `${etiqueta}: nombres completos`).toEqual([]);
    expect.soft(r.minAlto, `${etiqueta}: 44 px`).toBeGreaterThanOrEqual(44);
    expect.soft(r.doc, `${etiqueta}: sin scroll horizontal`).toBeLessThanOrEqual(0);
  };
  await cargarJuego(0);
  const anchos = esMovil(info) ? [360, 375] : [1280];
  for (const ancho of anchos) {
    if (esMovil(info)) await page.setViewportSize({ width: ancho, height: 800 });
    await medir(`1pro-${ancho}`, 5);
  }
  for (const nombre of ["Segunda", "Tercero"]) {
    const r = await n.dueno.post("/api/v1/panel/professionals", { displayName: nombre });
    n.pros.push({ id: r.json.id, nombre });
  }
  for (const s of servicios) {
    const r = await n.dueno.put(`/api/v1/panel/services/${n.servicios[s.clave]}/professionals`, { professionalIds: n.pros.map((p) => p.id) });
    expect(r.status, JSON.stringify(r.json)).toBeLessThan(300);
  }
  await cargarJuego(1);
  await cargarJuego(2);
  for (const ancho of anchos) {
    if (esMovil(info)) await page.setViewportSize({ width: ancho, height: 800 });
    await medir(`3pro-${ancho}`, 15);
  }
  await page.getByRole("link", { name: "Semana", exact: true }).click();
  await expect(lista(page)).toBeVisible();
  await sinDesborde(page, "semana");
  await capturar(page, "qa8-semana-cortes");
});

test("01.6, 01.9, 01.10 y E8-02: marcas, sin servicios, semana y profesional inactivo", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const vacio = await armarNegocio(browser, info, sql, tracker, "sinserv", { pros: [], servicios: [] });
  await ver(vacio.dueno.page, `dia=${diaAR(1)}`);
  await expect(vacio.dueno.page.getByText("Para cargar turnos, primero creá un servicio y asignale quién lo hace.")).toBeVisible();
  await expect(vacio.dueno.page.getByRole("link", { name: "Ir a Servicios" })).toHaveAttribute("href", "/panel/servicios");
  await expect(vacio.dueno.page.getByRole("link", { name: "Nuevo turno" })).toHaveCount(0);

  const n = await armarNegocio(browser, info, sql, tracker, "marcas");
  const page = n.dueno.page;
  const d = diaAR(3);
  const fuera = await cargar(n, { dia: d, hora: "21:00" });
  const bloq = await cargar(n, { dia: d, hora: "10:00" });
  expect((await n.dueno.post("/api/v1/panel/time-off", { professionalId: n.pros[0]!.id, startsAt: iso(d, "09:30"), endsAt: iso(d, "11:00"), kind: "vacaciones", reason: "QA" })).status).toBe(201);
  await ver(page, `dia=${d}`);
  await expect(tarjeta(page, fuera.id)).toContainText("Fuera de horario");
  await expect(tarjeta(page, bloq.id)).toContainText("Sobre un bloqueo");
  expect((await detalle(n.dueno, bloq.id)).status, "no se cancela solo").toBe("confirmado");

  await test.step("semana: un profesional a la vez, lunes a domingo, tocar el día abre el día", async () => {
    await ver(page, `dia=${d}&vista=semana&pro=${n.pros[0]!.id}`);
    await capturar(page, "qa8-semana-marcas");
    console.log(`[observacion] semana: ${(await lista(page).innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
    await expect(page.getByRole("group", { name: "Profesional" }).getByRole("button")).toHaveCount(3);
    await expect(page.locator("p.fecha")).toHaveText(/^Semana del /);
    if (esMovil(info)) {
      const dias = page.locator("section.solo-movil ol > li");
      await expect(dias).toHaveCount(7);
      await expect(dias.first()).toContainText(/^lun/i);
      await dias.filter({ hasText: "2 turnos" }).getByRole("link").click();
      await expect(page).toHaveURL(new RegExp(`dia=${d}`));
      await expect(tarjeta(page, fuera.id)).toBeVisible();
    } else {
      await expect(page.locator(".grilla__cab.dia-cab")).toHaveCount(7);
      await expect(page.locator(".grilla__cab.dia-cab").first()).toContainText(/lun/i);
      await expect(tarjeta(page, fuera.id)).toContainText("21:00");
    }
  });

  await test.step("E8-02: inactivo con turnos se rotula", async () => {
    await cargar(n, { dia: d, hora: "15:00", pro: 2 });
    expect((await n.dueno.patch(`/api/v1/panel/professionals/${n.pros[2]!.id}`, { active: false })).status).toBe(200);
    await ver(page, `dia=${d}`);
    await capturar(page, "qa8-inactivo");
    await expect.soft(lista(page).getByText("Inactivo").filter({ visible: true }).first(), "E8-02: rotulado Inactivo").toBeVisible({ timeout: 4000 });
    await ver(page, `dia=${diaAR(9)}`);
    await expect(lista(page).getByText(n.pros[2]!.nombre)).toHaveCount(0);
  });
});

test("HU-PAN-05/07/08: búsqueda, ficha, nota, edición, lote y anonimizado sin rastro", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const n = await armarNegocio(browser, info, sql, tracker, "clientes");
  const page = n.dueno.page;
  await page.goto("/panel/clientes");
  await expect(page.getByText("Todavía no tenés clientes", { exact: false })).toBeVisible();
  await expect(page.getByText("Aparecen acá cuando alguien reserva o cuando cargás un turno.")).toBeVisible();

  const sufijo = `${info.project.name.slice(-4)}${RUN}`;
  const secreto = {
    nombre: `Zúñiga Peñaloza ${sufijo}`,
    email: `q8-borrar-${sufijo}@example.com`,
    tel: telefono(),
    comentario: `COMENTARIO-${sufijo}`,
    nota: `NOTA-${sufijo}`,
    motivo: `MOTIVO-${sufijo}`,
  };
  const c1 = await cargar(n, { dia: diaAR(3), hora: "10:00", nombre: secreto.nombre, telefono: secreto.tel, email: secreto.email, comentario: secreto.comentario });
  const manage = /\/gestion\/[\w-]{43}/.exec((await waitForMessage(secreto.email, "")).text)![0];
  const c2 = await cargar(n, { dia: diaAR(4), hora: "11:00", nombre: secreto.nombre, telefono: secreto.tel, email: secreto.email });
  const c3 = await cargar(n, { dia: diaAR(5), hora: "12:00", nombre: secreto.nombre, telefono: secreto.tel, email: secreto.email });
  const viejo = await cargar(n, { dia: diaAR(6), hora: "12:00", nombre: secreto.nombre, telefono: secreto.tel, email: secreto.email });
  expect((await n.dueno.post(`/api/v1/panel/appointments/${viejo.id}/cancel`, { version: viejo.version, reason: secreto.motivo })).status).toBe(200);
  await sql`update appointment set starts_at = now() - interval '2 days', ends_at = now() - interval '2 days' + interval '30 minutes', occupied_until = now() - interval '2 days' + interval '30 minutes' where id = ${viejo.id}`;
  const otroTel = telefono();
  const otro = await cargar(n, { dia: diaAR(3), hora: "15:00", nombre: `Álvaro Otro ${sufijo}`, telefono: otroTel });

  await test.step("05.1/05.2: orden, búsqueda sin tildes ni mayúsculas y por parte del teléfono", async () => {
    await page.goto("/panel/clientes");
    const filas = page.locator("a.fila-cliente");
    await expect(filas).toHaveCount(2);
    await expect(filas.first()).toContainText("Álvaro Otro");
    const buscar = page.getByLabel("Buscar por nombre o teléfono");
    for (const q of ["zuniga penal", "ZÚÑIGA", secreto.tel.slice(-6), secreto.tel]) {
      await buscar.fill(q);
      if (q === "zuniga penal") {
        // La ñ es otra letra (05.1 habla de tildes): se informa, no se exige.
        await page.waitForTimeout(800);
        console.log(`[observacion] búsqueda "zuniga penal" (sin ñ): ${await filas.count()} resultado(s)`);
        continue;
      }
      await expect(filas, q).toHaveCount(1);
      await expect(filas.first()).toContainText(secreto.nombre);
    }
    await buscar.fill("zzz-nadie");
    await expect(page.getByText("No encontramos a nadie con «zzz-nadie»")).toBeVisible();
  });

  await test.step("05.3/05.4: ficha, conteos y nota", async () => {
    await page.goto(`/panel/clientes/${c1.clientId}`);
    const num = (et: string) => page.locator("dl.contadores > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${et}$`) }) }).locator("dd");
    await expect(num("Turnos")).toHaveText("4");
    await expect(num("Cancelados por el negocio")).toHaveText("1");
    await expect(num("Canceló el cliente")).toHaveText("0");
    await expect(page.getByRole("region", { name: "Próximos" }).locator("li")).toHaveCount(3);
    await expect(page.getByRole("region", { name: "Historial" }).locator("li")).toHaveCount(1);
    await page.getByLabel("Solo la ve el dueño").fill(secreto.nota);
    await page.getByRole("button", { name: "Guardar nota" }).click();
    await expect(page.getByText("Nota guardada.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Solo la ve el dueño")).toHaveValue(secreto.nota);
    await page.getByRole("button", { name: "Borrar nota" }).click();
    await expect(page.getByText("Nota borrada.")).toBeVisible();
    expect((await n.dueno.patch(`/api/v1/panel/clients/${c1.clientId}`, { internalNote: "x".repeat(501) })).status).toBe(400);
    expect((await n.dueno.patch(`/api/v1/panel/clients/${c1.clientId}`, { internalNote: secreto.nota })).status).toBe(200);
  });

  await test.step("05.5/05.6: teléfono duplicado no guarda nada; editar no toca los turnos", async () => {
    const r = await n.dueno.patch(`/api/v1/panel/clients/${c1.clientId}`, { name: "No Debe Guardarse", phone: otroTel });
    expect([r.status, r.json.error.code, r.json.clientId]).toEqual([409, "PHONE_TAKEN", otro.clientId]);
    expect((await n.dueno.get(`/api/v1/panel/clients/${c1.clientId}`)).json.client.name).toBe(secreto.nombre);
    expect((await n.dueno.patch(`/api/v1/panel/clients/${c1.clientId}`, { name: "Nombre Editado" })).status).toBe(200);
    expect((await detalle(n.dueno, c1.id)).client.name, "D-47").toBe(secreto.nombre);
  });

  await test.step("08.1: con turnos futuros no se puede", async () => {
    const r = await n.dueno.post(`/api/v1/panel/clients/${c1.clientId}/anonymize`, { confirm: true });
    expect([r.status, r.json.error.code]).toEqual([409, "HAS_FUTURE_APPOINTMENTS"]);
    await page.reload();
    await expect(page.getByRole("region", { name: "Borrar datos del cliente" }).getByText("Primero cancelá sus turnos futuros.")).toBeVisible();
  });

  await test.step("HU-PAN-07: lista marcada, desmarcar uno, otro cambia mientras tanto", async () => {
    await page.getByRole("region", { name: "Próximos" }).getByRole("button", { name: "Cancelar turnos futuros" }).click();
    const casillas = page.locator("label.casilla--turno input");
    await expect(casillas).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(casillas.nth(i)).toBeChecked();
    await expect(page.locator("label.casilla--turno").first()).toContainText(secreto.email);
    await casillas.nth(2).uncheck();
    expect((await n.dueno.post(`/api/v1/panel/appointments/${c2.id}/move`, { version: c2.version, startsAt: iso(diaAR(4), "16:00"), professionalId: n.pros[0]!.id })).status).toBe(200);
    await page.getByRole("button", { name: "Cancelar 2 turnos" }).click();
    await expect(page.getByText("Cancelamos 1 de 2.")).toBeVisible();
    await expect(page.getByText(/^No se canceló el del .+: cambió mientras tanto$/)).toBeVisible();
    expect((await detalle(n.dueno, c1.id)).status).toBe("cancelado_por_negocio");
    expect((await detalle(n.dueno, c2.id)).status).toBe("confirmado");
    expect((await detalle(n.dueno, c3.id)).status, "07.5").toBe("confirmado");
  });

  for (const t of [c2, c3]) {
    const v = (await detalle(n.dueno, t.id)).version;
    expect((await n.dueno.post(`/api/v1/panel/appointments/${t.id}/cancel`, { version: v, reason: secreto.motivo })).status).toBe(200);
  }
  await sql`update notification set status = 'pendiente', next_attempt_at = now() + interval '1 day' where appointment_id = ${c3.id} and kind = 'cancelacion'`;

  const agujas = [secreto.nombre, "Nombre Editado", secreto.email, secreto.tel.replace(/\D/g, "").slice(-8), secreto.comentario, secreto.nota, secreto.motivo];
  const rastro = async () => {
    const tablas = await sql<{ t: string }[]>`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`;
    const hallado: string[] = [];
    for (const { t } of tablas) {
      for (const aguja of agujas) {
        const [{ total }] = await sql.unsafe<{ total: number }[]>(`select count(*)::int as total from "${t}" x where x::text ilike $1`, [`%${aguja}%`]);
        if (total > 0) hallado.push(`${t}: ${aguja} x${total}`);
      }
    }
    return { tablas: tablas.length, hallado };
  };

  await test.step("HU-PAN-08: borrar datos con la casilla; no queda nada en la base", async () => {
    const antes = await rastro();
    expect(antes.hallado.length, "control: la búsqueda encuentra los datos antes de borrar").toBeGreaterThan(5);
    const conservado = () => sql`select starts_at, ends_at, service_id, professional_id, duration_min, price_cents, status::text, source::text from appointment where client_id = ${c1.clientId} order by id`;
    const previo = await conservado();
    await page.goto(`/panel/clientes/${c1.clientId}`);
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByText("Los emails que ya se enviaron siguen en las casillas de quienes los recibieron.")).toBeVisible();
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByText("Marcá la casilla para confirmar.")).toBeVisible();
    await page.getByRole("checkbox", { name: "Entiendo que no se puede deshacer" }).check();
    await page.getByRole("button", { name: "Borrar datos del cliente" }).click();
    await expect(page.getByRole("heading", { name: "Cliente eliminado", level: 1 })).toBeVisible();
    await expect(page.getByText(/^Datos borrados el /)).toBeVisible();
    const despues = await rastro();
    console.log(`[medicion] anonimizar: ${despues.tablas} tablas revisadas; antes ${antes.hallado.join("; ")}; después ${despues.hallado.join("; ") || "nada"}`);
    expect(despues.hallado).toEqual([]);
    expect(await conservado(), "08.4").toEqual(previo);
    const [ficha] = await sql`select phone_e164, phone_key, email, internal_note, anonymized_by, anonymized_at is not null as hecho from client where id = ${c1.clientId}`;
    expect(ficha).toMatchObject({ phone_e164: null, phone_key: null, email: null, internal_note: null, hecho: true });
    expect(ficha!.anonymized_by).toBeTruthy();
    expect((await n.dueno.post(`/api/v1/panel/clients/${c1.clientId}/anonymize`, { confirm: true })).status, "08.8").toBe(200);
  });

  await test.step("08.3/08.5/08.6 y E8-16: link, búsqueda, turno viejo y ficha nueva", async () => {
    await page.goto(manage);
    await expect(page.locator("main h1")).toHaveText("Este link no es válido");
    await page.goto("/panel/clientes");
    await expect(page.locator("a.fila-cliente")).toHaveCount(1);
    await ver(page, `dia=${diaAR(3)}&turno=${c1.id}`);
    const hoja = page.getByRole("dialog");
    await expect(hoja.locator("#detalle-titulo")).toHaveText("Cliente eliminado");
    await expect(hoja.getByRole("link", { name: /Llamar|WhatsApp/ })).toHaveCount(0);
    await expect(hoja.getByRole("button", { name: "Reenviar" })).toHaveCount(0);
    const v = await detalle(n.dueno, viejo.id);
    expect([v.client.name, v.client.phone, v.client.email, v.client.comment, v.cancelReason]).toEqual(["Cliente eliminado", null, null, null, null]);
    const nuevo = await cargar(n, { dia: diaAR(8), hora: "10:00", telefono: secreto.tel, nombre: `Vuelve ${sufijo}` });
    expect(nuevo.clientId).not.toBe(c1.clientId);
  });
});

test("05.1/05.3: de a 50 clientes y 20 de historial", async ({ browser }, info) => {
  test.skip(info.project.name !== "movil-pixel", "una sola vez");
  test.setTimeout(150_000);
  const n = await armarNegocio(browser, info, sql, tracker, "paginas", { pros: [] });
  await sql`insert into client (business_id, name, phone_e164) select ${n.id}, 'Paginado ' || lpad(i::text, 3, '0'), '+54911' || (50000000 + i)::text from generate_series(1, 120) i`;
  const t = await cargar(n, { dia: diaAR(3), hora: "10:00", nombre: `Historial ${RUN}` });
  await sql`insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, source, status)
    select business_id, client_id, client_name, professional_id, service_id, now() - make_interval(days => i), now() - make_interval(days => i) + interval '30 minutes', now() - make_interval(days => i) + interval '30 minutes', duration_min, price_cents, source, 'asistio'
    from appointment, generate_series(1, 45) i where id = ${t.id}`;
  const page = n.dueno.page;
  await page.goto("/panel/clientes");
  const filas = page.locator("a.fila-cliente");
  await expect(filas).toHaveCount(50);
  await page.getByRole("button", { name: "Ver más" }).click();
  await expect(filas).toHaveCount(100);
  await page.getByRole("button", { name: "Ver más" }).click();
  await expect(filas).toHaveCount(121);
  await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);
  await page.goto(`/panel/clientes/${t.clientId}`);
  const hist = page.getByRole("region", { name: "Historial" });
  await expect(hist.locator("li")).toHaveCount(20);
  await hist.getByRole("button", { name: "Ver más" }).click();
  await expect(hist.locator("li")).toHaveCount(40);
  await hist.getByRole("button", { name: "Ver más" }).click();
  await expect(hist.locator("li")).toHaveCount(45);
});

test("HU-PRF-01 y suspendido en pantalla; E8-15 y E8-17", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const n = await armarNegocio(browser, info, sql, tracker, "roles");
  const pro = await profesionalConLogin(browser, info, sql, tracker, n, 1);
  const d = diaAR(3);
  const suyo = await cargar(n, { dia: d, hora: "10:00", pro: 1, nombre: `Propia ${RUN}`, comentario: "Trae foto" });
  const ajeno = await cargar(n, { dia: d, hora: "11:00", pro: 2, nombre: `Ajena ${RUN}` });
  expect((await n.dueno.patch(`/api/v1/panel/clients/${suyo.clientId}`, { internalNote: `NOTA-PRIVADA-${RUN}` })).status).toBe(200);
  const p = pro.page;

  await test.step("profesional", async () => {
    await ver(p, `dia=${d}`);
    await expect(p.getByRole("heading", { level: 1, name: "Mi agenda" })).toBeAttached();
    await expect(tarjeta(p, suyo.id)).toBeVisible();
    await expect(p.locator(`[data-turno="${ajeno.id}"]`)).toHaveCount(0);
    await expect(p.getByRole("group", { name: "Profesional" })).toHaveCount(0);
    await expect(p.getByRole("link", { name: "Clientes" })).toHaveCount(0);
    await tarjeta(p, suyo.id).click();
    const hoja = p.getByRole("dialog");
    await expect(hoja.getByText("Trae foto")).toBeVisible();
    await expect(hoja.getByRole("heading", { name: "Turnos de este cliente con vos" })).toBeVisible();
    await expect(hoja.getByRole("button", { name: "Cancelar turno" })).toBeVisible();
    await expect(hoja.getByRole("button", { name: "Mover" })).toHaveCount(0);
    await expect(p.getByText(`NOTA-PRIVADA-${RUN}`)).toHaveCount(0);
    for (const ruta of ["/panel/clientes", `/panel/clientes/${suyo.clientId}`]) {
      await p.goto(ruta);
      await expect(p.getByRole("heading", { name: "Esta sección es del dueño del negocio" })).toBeVisible();
    }
    await ver(p, `dia=${d}&turno=${ajeno.id}`);
    await expect(p.getByRole("dialog").getByText("No encontramos este turno.", { exact: false })).toBeVisible();
    await ver(p, `dia=${diaAR(9)}`);
    await expect(lista(p).getByText("No tenés turnos este día").filter({ visible: true })).toBeVisible();
  });

  const page = n.dueno.page;
  await test.step("E8-15: se suspende con el detalle abierto", async () => {
    await ver(page, `dia=${d}&turno=${suyo.id}`);
    const hoja = page.getByRole("dialog");
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await suscripcion(sql, n.id, "suspendida");
    await hoja.getByRole("button", { name: "Cancelar turno" }).click();
    await expect(hoja.getByText("Tu negocio está suspendido: podés ver todo, pero no guardar cambios.")).toBeVisible();
    await expect(hoja.getByRole("button", { name: /Cancelar turno|Mover/ })).toHaveCount(0);
  });

  await test.step("suspendido: sin botones y Escribinos con mailto (DIR-08)", async () => {
    await ver(page, `dia=${d}`);
    await expect(page.getByText(/^Tu negocio está suspendido/)).toBeVisible();
    const href = await page.getByRole("link", { name: "Escribinos" }).first().getAttribute("href");
    if (process.env.SUPPORT_EMAIL) expect(href).toBe(`mailto:${process.env.SUPPORT_EMAIL}`);
    else expect(href!.startsWith("mailto:")).toBe(true);
    await expect(page.getByRole("link", { name: "Nuevo turno" })).toHaveCount(0);
    await ver(pro.page, `dia=${d}&turno=${suyo.id}`);
    await expect(pro.page.getByRole("dialog").getByRole("heading", { name: "Acciones" })).toHaveCount(0);
    await suscripcion(sql, n.id, "activa");
  });

  await test.step("E8-15: se suspende con el formulario de turno nuevo abierto", async () => {
    await page.goto(`/panel/agenda/nuevo?dia=${d}`);
    await page.getByRole("button", { name: "Cliente nuevo" }).click();
    await page.getByLabel("Nombre").fill("Durante Suspension");
    await page.getByLabel("Teléfono", { exact: true }).fill(telefono());
    await suscripcion(sql, n.id, "suspendida");
    try {
      await page.getByRole("button", { name: "Guardar turno" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Tu negocio está suspendido" })).toBeVisible();
      await capturar(page, "qa8-suspendido-formulario");
      await expect.soft(page.getByRole("button", { name: "Guardar turno" }), "E8-15: la pantalla tiene que pasar a solo lectura").toHaveCount(0, { timeout: 4000 });
    } finally {
      await suscripcion(sql, n.id, "activa");
    }
  });

  await test.step("E8-17: con dos negocios, al cambiar no queda nada del anterior", async () => {
    const otro = await armarNegocio(browser, info, sql, tracker, "segundo", { pros: [] });
    await profesionalEnOtro(otro, pro);
    await ver(p, `dia=${d}`);
    await expect(tarjeta(p, suyo.id)).toHaveCount(0);
    await expect(p.getByText(`Propia ${RUN}`)).toHaveCount(0);
  });

  async function profesionalEnOtro(otro: Negocio, actor: Actor) {
    const r = await otro.dueno.post("/api/v1/panel/professionals", { displayName: "Invitada" });
    expect((await otro.dueno.post(`/api/v1/panel/professionals/${r.json.id}/invite`, { email: actor.email })).status).toBe(201);
    const mail = await waitForMessage(actor.email, "Te invitaron");
    const token = /\/(?:invitacion|invitation)[\w-]*\/([\w-]+)/.exec(mail.text)?.[1] ?? mail.text.match(/https?:\/\/\S+/)![0].split("/").at(-1)!;
    expect((await actor.post(`/api/v1/invitations/${token}/accept`)).status).toBe(200);
    expect((await actor.put("/api/v1/panel/active-business", { businessId: otro.id })).status).toBe(200);
  }
});

test("Accesibilidad: axe y teclado completo en la agenda y en el turno manual", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const n = await armarNegocio(browser, info, sql, tracker, "a11y", { pros: ["Bruno Paz"] });
  const page = n.dueno.page;
  const d = diaAR(3);
  const t = await cargar(n, { dia: d, hora: "10:00", nombre: `Teclado ${RUN}` });

  /** Tab hasta que el foco caiga en algo que cumpla; en cada parada se exige foco visible. */
  const sinFoco: string[] = [];
  const tabHasta = async (match: (x: { nombre: string; tag: string; id: string }) => boolean, max = 80) => {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press("Tab");
      const x = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        const marca = (el: Element | null) => !!el && ((getComputedStyle(el).outlineStyle !== "none" && parseFloat(getComputedStyle(el).outlineWidth) > 0) || getComputedStyle(el).boxShadow !== "none");
        return {
          nombre: (e.getAttribute("aria-label") ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? e.textContent ?? "").replace(/\s+/g, " ").trim(),
          tag: e.tagName,
          id: e.getAttribute("data-turno") ?? e.id,
          // El botón del calendario de un input date vive en el shadow DOM: el anfitrión no tiene :focus y Chromium
          // dibuja su propio aro (comprobado en captura).
          visible: marca(e) || marca(e.parentElement) || (e.matches("input[type=date]") && !e.matches(":focus")),
        };
      });
      if (!x.visible && x.tag !== "BODY") sinFoco.push(`${x.tag} ${x.nombre.slice(0, 30)}`);
      if (match(x)) return x;
    }
    throw new Error("No se llegó con Tab");
  };

  await ver(page, `dia=${d}`);
  await revisarAxe(page, "agenda día");
  const card = await tabHasta((x) => x.id === t.id);
  for (const parte of ["10:00", `Teclado ${RUN}`, "Corte Q8", "Confirmado"]) expect(card.nombre, "la tarjeta dice hora, cliente, servicio y estado").toContain(parte);
  await page.keyboard.press("Enter");
  const hoja = page.getByRole("dialog");
  await expect(hoja.locator("#detalle-titulo")).toBeFocused();
  await expect(hoja.getByRole("heading", { name: "Emails al cliente" })).toBeVisible();
  await revisarAxe(page, "detalle");
  await tabHasta((x) => x.nombre === "Cancelar turno");
  await page.keyboard.press("Enter");
  await expect(hoja.getByRole("heading", { name: /^¿Cancelar el turno/ })).toBeFocused();
  await revisarAxe(page, "cancelar");
  await tabHasta((x) => x.nombre === "Volver");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(hoja).toBeHidden();
  await expect(tarjeta(page, t.id), "el foco vuelve a la tarjeta").toBeFocused();

  await expect(page).not.toHaveURL(/turno=/);
  await page.getByRole("link", { name: "Semana", exact: true }).click();
  await expect(page).toHaveURL(/vista=semana/);
  await expect(lista(page)).toBeVisible();
  await revisarAxe(page, "agenda semana");

  await page.goto(`/panel/agenda/nuevo?dia=${d}`);
  await expect(page.getByRole("button", { name: "Guardar turno" })).toBeVisible();
  await revisarAxe(page, "turno manual");
  await tabHasta((x) => x.nombre === "Cliente nuevo");
  await page.keyboard.press("Enter");
  await tabHasta((x) => x.tag === "INPUT" && x.nombre.startsWith("Nombre"));
  await page.keyboard.type("Solo Teclado");
  await tabHasta((x) => x.tag === "INPUT" && x.nombre.startsWith("Teléfono"));
  await page.keyboard.type(telefono());
  await tabHasta((x) => x.id === "hora-h");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
  await expect(page.getByLabel("Horas")).toHaveValue("16");
  await tabHasta((x) => x.nombre === "Guardar turno");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/cargado=1/);
  await expect(page.getByRole("dialog").getByText("Turno cargado.")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Sin email: avisale vos.").first()).toBeVisible();
  await expect(page.getByRole("dialog").getByText(/, 16:00 a /)).toBeVisible();

  await test.step("errores anunciados en el formulario vacío", async () => {
    await page.goto(`/panel/agenda/nuevo?dia=${d}`);
    await page.getByRole("button", { name: "Cliente nuevo" }).click();
    await page.getByRole("button", { name: "Guardar turno" }).click();
    await expect(page.getByLabel("Nombre")).toBeFocused();
    await expect(page.getByLabel("Nombre")).toHaveAttribute("aria-invalid", "true");
    await revisarAxe(page, "turno manual con errores");
    if (esMovil(info)) await objetivos44(page, "turno manual");
    await sinDesborde(page, "turno manual");
  });
  expect(sinFoco, "foco visible en cada parada").toEqual([]);
});

test("E8-13: sin conexión al guardar se conserva lo escrito y reintentar no duplica", async ({ browser }, info) => {
  const n = await armarNegocio(browser, info, sql, tracker, "offline", { pros: [] });
  const page = n.dueno.page;
  const d = diaAR(3);
  await page.goto(`/panel/agenda/nuevo?dia=${d}`);
  await page.getByRole("button", { name: "Cliente nuevo" }).click();
  await page.getByLabel("Nombre").fill("Sin Conexion");
  await page.getByLabel("Teléfono", { exact: true }).fill(telefono());
  // El pedido llega al servidor y la respuesta se pierde.
  await page.route("**/api/v1/panel/appointments", async (route) => {
    await route.fetch({ headers: { ...route.request().headers(), "x-real-ip": n.dueno.ip } });
    await route.abort();
  });
  await page.getByRole("button", { name: "Guardar turno" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No pudimos guardar. Probá de nuevo." })).toBeVisible();
  await expect(page.getByLabel("Nombre")).toHaveValue("Sin Conexion");
  await page.unroute("**/api/v1/panel/appointments");
  await page.getByRole("button", { name: "Guardar turno" }).click();
  await expect(page.getByRole("dialog").getByText("Turno cargado.")).toBeVisible();
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from appointment where business_id = ${n.id}`;
  expect(total).toBe(1);
});
