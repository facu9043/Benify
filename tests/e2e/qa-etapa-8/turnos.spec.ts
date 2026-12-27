import { rename, writeFile, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { openSql, Tracker, type Sql } from "../support/db";
import { linkIn, messagesTo, waitForMessage } from "../support/outbox";
import type { Actor } from "../support/actor";
import {
  aHora, armarNegocio, cargar, detalle, diaAR, horaAR, iso, limpiarOutbox, minutosAhora, OUTBOX, pedirAlta, persona, profesionalConLogin, RUN, suscripcion, telefono,
  type Negocio,
} from "./ayuda";

/** HU-PAN-02/03/04, HU-PRF-02, E8-*, D-66, D-68, D-70, BE-2 contra el servidor real (una sola vez, escritorio). */
test.beforeEach(({}, info) => test.skip(info.project.name !== "escritorio", "reglas del servidor: una sola vez"));

const tracker = new Tracker();
let sql: Sql;
let n: Negocio;
let pro: Actor;
const mail = (quien: string) => `q8-${quien}-${RUN}@example.com`;

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(120_000);
  if (info.project.name !== "escritorio") return;
  sql = openSql();
  n = await armarNegocio(browser, info, sql, tracker, "turnos");
  pro = await profesionalConLogin(browser, info, sql, tracker, n, 1);
});

test.afterAll(async ({}, info) => {
  if (info.project.name !== "escritorio" || !sql) return;
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await limpiarOutbox();
  await sql.end();
});

const dispon = async (actor: Actor, dia: string, proId: string) => {
  const r = await actor.get(`/api/v1/public/${n.slug}/availability?serviceId=${n.servicios.corte}&professionalId=${proId}&from=${dia}&days=1`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json.days[0]?.slots ?? []).map((s: { startsAt: string }) => horaAR(s.startsAt)) as string[];
};

test("02.3-02.5 y PP-3/5: anticipación, fuera de horario, múltiplos de 5, superposición y descanso", async () => {
  const d = diaAR(2);
  await test.step("02.3: hoy a ~15 min con anticipación mínima de 2 h se crea (P20)", async () => {
    const m = Math.ceil((minutosAhora() + 15) / 5) * 5;
    test.skip(m >= 1440, "cerca de la medianoche");
    const r = await pedirAlta(n, { dia: diaAR(0), hora: aHora(m), pro: 2 });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
  });
  await test.step("02.4: fuera de horario avisa y, al confirmar, crea", async () => {
    const r = await pedirAlta(n, { dia: d, hora: "20:00", extra: { allowOutsideHours: false } });
    expect([r.status, r.json.error?.code, r.json.canConfirm]).toEqual([409, "OUTSIDE_WORKING_HOURS", true]);
    expect(r.json.error.message).toBe(`Está fuera del horario de atención de ${n.pros[0]!.nombre}. ¿Cargarlo igual?`);
    expect((await pedirAlta(n, { dia: d, hora: "20:00" })).status).toBe(201);
  });
  await test.step("PP-5: 10:07 se rechaza; 10:05 se acepta", async () => {
    const r = await pedirAlta(n, { dia: d, hora: "10:07" });
    expect([400, 422], JSON.stringify(r.json)).toContain(r.status);
    expect((await pedirAlta(n, { dia: d, hora: "10:05" })).status).toBe(201);
  });
  await test.step("02.5: superposición con nombre, no se puede forzar; empezar al terminar sí", async () => {
    const r = await pedirAlta(n, { dia: d, hora: "10:20", extra: { allowOverTimeOff: true, allowOutsideHours: true } });
    expect([r.status, r.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(r.json.error.message).toMatch(new RegExp(`^Ese horario se pisa con el turno de Cliente ${RUN}, de 10:05 a 10:35\\. Elegí otro\\.$`));
    expect((await pedirAlta(n, { dia: d, hora: "10:35" })).status).toBe(201);
  });
  await test.step("02.5: con descanso de 10 min no entra pegado", async () => {
    expect((await n.dueno.patch("/api/v1/panel/business", { bufferMin: 10 })).status).toBe(200);
    try {
      await cargar(n, { dia: d, hora: "14:00" });
      expect((await pedirAlta(n, { dia: d, hora: "14:30" })).status).toBe(409);
      expect((await pedirAlta(n, { dia: d, hora: "13:30" })).status, "tampoco antes").toBe(409);
      expect((await pedirAlta(n, { dia: d, hora: "14:40" })).status).toBe(201);
    } finally {
      expect((await n.dueno.patch("/api/v1/panel/business", { bufferMin: 0 })).status).toBe(200);
    }
  });
});

test("PP-6/7/11, 02.9, 02.11: ventana, límite por teléfono, ficha sin cambios y emails", async () => {
  expect([400, 409, 422]).toContain((await pedirAlta(n, { dia: diaAR(-1), hora: "10:00" })).status);
  expect((await pedirAlta(n, { dia: diaAR(0), hora: "00:00", pro: 2 })).status, "desde el inicio de hoy").toBe(201);
  expect((await pedirAlta(n, { dia: diaAR(365), hora: "10:00" })).status, "365 días").toBe(201);
  expect([400, 409, 422]).toContain((await pedirAlta(n, { dia: diaAR(366), hora: "10:00" })).status);

  expect((await n.dueno.patch("/api/v1/panel/business", { maxFuturePerPhone: 1 })).status).toBe(200);
  const tel = telefono();
  const a = await cargar(n, { dia: diaAR(3), hora: "09:00", nombre: `Original ${RUN}`, telefono: tel, email: mail("orig") });
  await cargar(n, { dia: diaAR(3), hora: "10:00", nombre: `Otro nombre ${RUN}`, telefono: tel });
  const c = await cargar(n, { dia: diaAR(3), hora: "11:00", nombre: `Tercero ${RUN}`, telefono: tel, email: mail("tercero") });
  expect(c.clientId, "02.9: mismo teléfono, misma ficha").toBe(a.clientId);
  const ficha = (await n.dueno.get(`/api/v1/panel/clients/${a.clientId}`)).json;
  expect([ficha.client.name, ficha.client.email]).toEqual([`Original ${RUN}`, mail("orig")]);
  const det = await detalle(n.dueno, c.id);
  expect([det.client.name, det.client.fileName, det.source, det.status]).toEqual([`Tercero ${RUN}`, `Original ${RUN}`, "manual", "confirmado"]);
  expect((await n.dueno.patch("/api/v1/panel/business", { maxFuturePerPhone: 3 })).status).toBe(200);

  const conf = await waitForMessage(mail("orig"), "");
  expect(conf.text).toContain("/gestion/");
  const tipos = (await sql<{ kind: string; status: string }[]>`select kind::text, status::text from notification where appointment_id = ${a.id} order by kind`).map((f) => `${f.kind}:${f.status}`);
  expect(tipos.sort()).toEqual(["confirmacion:enviado", "recordatorio:pendiente"]);

  const sin = await pedirAlta(n, { dia: diaAR(3), hora: "12:00", pro: 1, nombre: `Sin Email ${RUN}` });
  expect([sin.status, sin.json.emailSent]).toEqual([201, null]);
  expect(await sql`select 1 from notification where appointment_id = ${sin.json.appointment.id}`).toHaveLength(0);
  expect(await messagesTo(n.contacto), "PP-13: sin aviso al negocio").toHaveLength(0);
  expect((await messagesTo(pro.email)).filter((m) => m.text.includes("Sin Email")), "PP-13: sin aviso al profesional").toHaveLength(0);
});

test("02.6/02.12/02.13: concurrencia, reintento y página pública", async ({ browser }, info) => {
  const d = diaAR(4);
  await test.step("02.13: el hueco deja de ofrecerse", async () => {
    expect(await dispon(n.dueno, d, n.pros[0]!.id)).toContain("15:00");
    await cargar(n, { dia: d, hora: "15:00" });
    expect(await dispon(n.dueno, d, n.pros[0]!.id)).not.toContain("15:00");
  });
  await test.step("dos cargas al mismo hueco: una sola", async () => {
    const [a, b] = await Promise.all([pedirAlta(n, { dia: d, hora: "16:00", nombre: `Uno ${RUN}` }), pedirAlta(n, { dia: d, hora: "16:00", nombre: `Dos ${RUN}` })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const perdedor = a.status === 409 ? a : b;
    console.log(`[observacion] 02.12 carga simultánea: la que pierde recibe "${perdedor.json.error.message}"`);
  });
  await test.step("doble toque / reintento del mismo pedido: un solo turno", async () => {
    const pedido = { dia: d, hora: "17:00", nombre: `Doble ${RUN}`, telefono: telefono(), email: mail("doble") };
    const rs = await Promise.all([pedirAlta(n, pedido), pedirAlta(n, pedido)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 201]);
    expect((await pedirAlta(n, pedido)).status).toBe(200);
    const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from appointment where business_id = ${n.id} and client_name = ${pedido.nombre}`;
    expect(total).toBe(1);
    expect((await messagesTo(mail("doble"))).length, "una sola confirmación").toBe(1);
  });
  await test.step("panel contra reserva online al mismo hueco: exactamente uno", async () => {
    const cli = await persona(browser, info, "carrera");
    const [a, b] = await Promise.all([
      pedirAlta(n, { dia: d, hora: "18:00" }),
      cli.post(`/api/v1/public/${n.slug}/appointments`, {
        serviceId: n.servicios.corte, professionalId: n.pros[0]!.id, startsAt: iso(d, "18:00"),
        client: { name: `Online ${RUN}`, phone: telefono(), email: null }, comment: null, acceptPrivacy: true, website: "",
      }),
    ]);
    expect([a.status, b.status].sort(), JSON.stringify([a.json, b.json])).toEqual([201, 409]);
    await cli.context.close();
  });
});

test("02.8 / PP-4: bloqueos y quién puede pasar por encima", async () => {
  const d = diaAR(5);
  const bloquear = async (actor: Actor, proId: string | null, desde: string, hasta: string, kind = "bloqueo") => {
    const r = await actor.post("/api/v1/panel/time-off", { professionalId: proId, startsAt: iso(d, desde), endsAt: iso(d, hasta), kind, reason: "QA" });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
  };
  await bloquear(n.dueno, n.pros[1]!.id, "10:00", "11:00");
  await bloquear(pro, n.pros[1]!.id, "12:00", "13:00");
  await bloquear(n.dueno, null, "15:00", "16:00", "feriado");

  for (const hora of ["10:00", "15:00"]) {
    const o = await pedirAlta(n, { dia: d, hora, pro: 1 });
    expect([o.status, o.json.error.code, o.json.canConfirm], `dueño ${hora}`).toEqual([409, "OVER_TIME_OFF", true]);
    const p = await pedirAlta(n, { dia: d, hora, pro: 1, actor: pro, extra: { allowOverTimeOff: true } });
    expect([p.status, p.json.error.code, p.json.canConfirm], `profesional ${hora}`).toEqual([409, "OVER_TIME_OFF", false]);
  }
  const propio = await pedirAlta(n, { dia: d, hora: "12:00", pro: 1, actor: pro });
  expect([propio.status, propio.json.canConfirm], "bloqueo propio: confirma").toEqual([409, true]);
  expect((await pedirAlta(n, { dia: d, hora: "12:00", pro: 1, actor: pro, extra: { allowOverTimeOff: true } })).status).toBe(201);
  expect((await pedirAlta(n, { dia: d, hora: "10:00", pro: 1, extra: { allowOverTimeOff: true } })).status).toBe(201);
});

test("03.1-03.6: cancelar (email sin motivo, recordatorio, página pública, link, repetido, sin email)", async ({ browser }, info) => {
  const d = diaAR(6);
  const motivo = `MOTIVO-SECRETO-${RUN}`;
  const t = await cargar(n, { dia: d, hora: "10:00", email: mail("canc"), nombre: `Cancelada ${RUN}` });
  const link = linkIn(await waitForMessage(mail("canc"), ""));
  expect(await dispon(n.dueno, d, n.pros[0]!.id)).not.toContain("10:00");

  const r = await n.dueno.post(`/api/v1/panel/appointments/${t.id}/cancel`, { version: t.version, reason: motivo });
  expect([r.status, r.json.changed, r.json.emailSent, r.json.appointment.status]).toEqual([200, true, true, "cancelado_por_negocio"]);
  expect(r.json.appointment.cancelReason).toBe(motivo);
  const emails = await messagesTo(mail("canc"));
  expect(emails).toHaveLength(2);
  expect(`${emails[1]!.subject} ${emails[1]!.text} ${emails[1]!.html}`).not.toContain(motivo);
  const filas = await sql<{ kind: string; status: string }[]>`select kind::text, status::text from notification where appointment_id = ${t.id}`;
  expect(filas.find((f) => f.kind === "recordatorio")!.status).toBe("cancelado");
  expect(filas.filter((f) => f.kind.includes("negocio")), "sin aviso al negocio").toHaveLength(0);
  expect(await dispon(n.dueno, d, n.pros[0]!.id), "03.3").toContain("10:00");

  const cli = await persona(browser, info, "link-canc");
  await cli.page.goto(link);
  await expect(cli.page.locator(".badge")).toHaveText("Cancelado por el negocio");
  await expect(cli.page.getByRole("button", { name: /Cancelar turno|Cambiar día/ })).toHaveCount(0);
  await expect(cli.page.getByText(motivo)).toHaveCount(0);
  await cli.context.close();

  const rep = await n.dueno.post(`/api/v1/panel/appointments/${t.id}/cancel`, { version: t.version });
  expect([rep.status, rep.json.changed]).toEqual([200, false]);
  expect(await messagesTo(mail("canc"))).toHaveLength(2);

  const sin = await cargar(n, { dia: d, hora: "11:00" });
  const rs = await n.dueno.post(`/api/v1/panel/appointments/${sin.id}/cancel`, { version: sin.version });
  expect([rs.status, rs.json.emailSent]).toEqual([200, null]);
});

test("03.7-03.11 y D-68: mover (email, link vigente, destino ocupado, mismo horario, sin email, solo dueño)", async ({ browser }, info) => {
  const d = diaAR(7);
  const t = await cargar(n, { dia: d, hora: "10:00", email: mail("mover"), nombre: `Movida ${RUN}` });
  const link = linkIn(await waitForMessage(mail("mover"), ""));
  await cargar(n, { dia: d, hora: "12:00", pro: 2, nombre: `Ocupa ${RUN}` });
  const mover = (actor: Actor, body: object) => actor.post(`/api/v1/panel/appointments/${t.id}/move`, body);

  const igual = await mover(n.dueno, { version: t.version, startsAt: iso(d, "10:00"), professionalId: n.pros[0]!.id });
  expect([igual.status, igual.json.changed]).toEqual([200, false]);
  const ocupado = await mover(n.dueno, { version: t.version, startsAt: iso(d, "12:00"), professionalId: n.pros[2]!.id });
  expect([ocupado.status, ocupado.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
  expect(horaAR((await detalle(n.dueno, t.id)).startsAt)).toBe("10:00");
  expect(await messagesTo(mail("mover"))).toHaveLength(1);
  expect((await mover(pro, { version: t.version, startsAt: iso(d, "13:00"), professionalId: n.pros[1]!.id })).status).toBe(403);

  const ok = await mover(n.dueno, { version: t.version, startsAt: iso(d, "13:00"), professionalId: n.pros[2]!.id });
  expect([ok.status, ok.json.changed, ok.json.emailSent], JSON.stringify(ok.json)).toEqual([200, true, true]);
  expect([ok.json.appointment.client.name, ok.json.appointment.durationMin, ok.json.appointment.priceCents]).toEqual([`Movida ${RUN}`, 30, 900_000]);
  expect(ok.json.appointment.changes.at(-1).changedBy).toBe("negocio");
  const emails = await messagesTo(mail("mover"));
  expect(emails).toHaveLength(2);
  expect(emails[1]!.text).toContain("10:00");
  expect(emails[1]!.text).toContain("13:00");
  const nuevo = linkIn(emails[1]!);
  expect(nuevo).not.toBe(link);
  const recordatorios = await sql<{ status: string; h: Date }[]>`select status::text, appointment_starts_at as h from notification where appointment_id = ${t.id} and kind = 'recordatorio' order by created_at`;
  expect(recordatorios.map((x) => `${x.status}:${horaAR(x.h)}`)).toEqual(["cancelado:10:00", "pendiente:13:00"]);

  const cli = await persona(browser, info, "link-mover");
  for (const l of [link, nuevo]) {
    await cli.page.goto(l);
    await expect(cli.page.locator(".talon__hora"), "D-68: el link anterior muestra el horario nuevo").toHaveText("13:00");
  }
  await cli.context.close();
  expect(await dispon(n.dueno, d, n.pros[0]!.id)).toContain("10:00");

  const sin = await cargar(n, { dia: d, hora: "15:00" });
  const rs = await n.dueno.post(`/api/v1/panel/appointments/${sin.id}/move`, { version: sin.version, startsAt: iso(d, "15:30"), professionalId: n.pros[0]!.id });
  expect([rs.status, rs.json.changed, rs.json.emailSent]).toEqual([200, true, null]);
});

test("04.1-04.6 y D-66: Vino / No vino, hueco liberado, corrección con el hueco tomado", async () => {
  const ahora = minutosAhora();
  test.skip(ahora < 40, "necesita un turno empezado hoy");
  const hora = aHora(Math.floor((ahora - 35) / 5) * 5);
  const d = diaAR(0);
  const marcar = async (id: string, value: string | null, actor = n.dueno) =>
    actor.post(`/api/v1/panel/appointments/${id}/attendance`, { version: (await detalle(n.dueno, id)).version, value });

  const futuro = await cargar(n, { dia: diaAR(8), hora: "10:00" });
  const f = await n.dueno.post(`/api/v1/panel/appointments/${futuro.id}/attendance`, { version: futuro.version, value: "asistio" });
  expect([f.status, f.json.reason]).toEqual([409, "not_started"]);

  const t = await cargar(n, { dia: d, hora, nombre: `Marcas ${RUN}` });
  expect((await detalle(n.dueno, t.id)).status, "04.6").toBe("confirmado");
  expect((await marcar(t.id, "asistio")).json.appointment.status).toBe("asistio");
  expect((await pedirAlta(n, { dia: d, hora })).status, "02.6: Vino ocupa").toBe(409);
  expect((await marcar(t.id, "no_vino")).json.appointment.status).toBe("no_vino");
  expect((await marcar(t.id, null)).json.appointment.status).toBe("confirmado");
  expect((await marcar(t.id, "no_vino")).status).toBe(200);
  const ficha = (await n.dueno.get(`/api/v1/panel/clients/${t.clientId}`)).json;
  expect(ficha.counts.noShow).toBe(1);

  const encima = await cargar(n, { dia: d, hora, nombre: `Encima ${RUN}` });
  for (const value of ["asistio", null]) {
    const r = await marcar(t.id, value);
    expect([r.status, r.json.error?.code], `corregir a ${value}`).toEqual([409, "SLOT_TAKEN"]);
  }
  expect((await detalle(n.dueno, t.id)).status).toBe("no_vino");
  expect((await detalle(n.dueno, encima.id)).status).toBe("confirmado");

  const terminado = await marcar(encima.id, "asistio");
  expect(terminado.status).toBe(200);
  const c = await n.dueno.post(`/api/v1/panel/appointments/${encima.id}/cancel`, { version: terminado.json.appointment.version });
  expect([c.status, c.json.error.code], "03.5").toEqual([409, "ACTION_NOT_ALLOWED"]);
});

test("E8-05/06 y BE-2: el turno cambió mientras se miraba", async ({ browser }, info) => {
  const d = diaAR(9);
  const t = await cargar(n, { dia: d, hora: "10:00", email: mail("cambio") });
  const link = linkIn(await waitForMessage(mail("cambio"), ""));
  const token = link.split("/").at(-1)!;
  const cli = await persona(browser, info, "be2");
  const visto = (await cli.get(`/api/v1/manage/${token}`)).json.appointment.startsAt as string;
  expect((await n.dueno.post(`/api/v1/panel/appointments/${t.id}/move`, { version: t.version, startsAt: iso(d, "11:00"), professionalId: n.pros[0]!.id })).status).toBe(200);
  const antes = (await messagesTo(mail("cambio"))).length;

  for (const [ruta, body] of [
    ["cancel", {}],
    ["move", { startsAt: iso(d, "16:00"), professionalId: n.pros[0]!.id }],
    ["attendance", { value: "asistio" }],
  ] as const) {
    const r = await n.dueno.post(`/api/v1/panel/appointments/${t.id}/${ruta}`, { version: t.version, ...body });
    expect([r.status, r.json.error?.code, r.json.error?.message], ruta).toEqual([409, "APPOINTMENT_CHANGED", "Este turno cambió mientras lo mirabas. Revisá los datos y probá de nuevo."]);
  }
  const viejo = await cli.post(`/api/v1/manage/${token}/reschedule`, { expectedStartsAt: visto, startsAt: iso(d, "17:00"), professionalId: n.pros[0]!.id });
  expect([viejo.status, viejo.json.error.code]).toEqual([409, "APPOINTMENT_CHANGED"]);
  const sinCampo = await cli.post(`/api/v1/manage/${token}/reschedule`, { startsAt: iso(d, "17:00"), professionalId: n.pros[0]!.id });
  expect(sinCampo.status).toBe(400);
  expect((await messagesTo(mail("cambio"))).length, "sin emails").toBe(antes);
  expect(horaAR((await detalle(n.dueno, t.id)).startsAt)).toBe("11:00");
  await cli.context.close();
});

test("06.5/06.7 y 03.6: email no enviado, reenviar con tope de 3 y doble toque", async () => {
  const d = diaAR(10);
  const apartado = `${OUTBOX}-apartado-${RUN}`;
  await rename(OUTBOX, apartado);
  await writeFile(OUTBOX, "x");
  let id = "";
  try {
    const r = await pedirAlta(n, { dia: d, hora: "10:00", email: mail("falla") });
    expect([r.status, r.json.emailSent]).toEqual([201, false]);
    id = r.json.appointment.id;
    const det = await detalle(n.dueno, id);
    const c = await n.dueno.post(`/api/v1/panel/appointments/${id}/cancel`, { version: det.version });
    expect([c.status, c.json.appointment.status], "03.6").toEqual([200, "cancelado_por_negocio"]);
  } finally {
    await rm(OUTBOX, { force: true });
    await rename(apartado, OUTBOX);
  }
  // La cola reintenta antes de darlo por fallido: se fija el estado final por id.
  await sql`update notification set status = 'fallido' where appointment_id = ${id} and kind = 'cancelacion'`;
  const det = await detalle(n.dueno, id);
  const fila = det.notifications.find((x: { kind: string }) => x.kind === "cancelacion");
  expect([fila.status, fila.canResend]).toEqual(["no_enviado", true]);
  const agenda = (await n.dueno.get(`/api/v1/panel/agenda?from=${d}&days=1`)).json;
  expect(agenda.cancelled.find((x: { id: string }) => x.id === id).emailIssue).toBe(true);
  const reenviar = () => n.dueno.post(`/api/v1/panel/notifications/${fila.id}/resend`, { version: det.version });

  const dobles = await Promise.all([reenviar(), reenviar()]);
  expect(dobles.map((x) => x.status)).toEqual([200, 200]);
  expect((await messagesTo(mail("falla"))).length, "doble toque: un solo envío").toBe(1);
  for (let i = 2; i <= 3; i++) {
    await sql`update notification set status = 'fallido' where id = ${fila.id}`;
    expect((await reenviar()).status, `reenvío ${i}`).toBe(200);
  }
  await sql`update notification set status = 'fallido' where id = ${fila.id}`;
  const cuarto = await reenviar();
  expect([cuarto.status, cuarto.json.error.code]).toEqual([429, "RATE_LIMITED"]);
});

test("HU-PRF-02 y S-2/S-3: el profesional, lo ajeno y otro negocio", async ({ browser }, info) => {
  const d = diaAR(11);
  const email = mail("ajeno");
  const tel = telefono();
  const ajeno = await cargar(n, { dia: d, hora: "10:00", pro: 2, nombre: `Ajena Secreta ${RUN}`, telefono: tel, email });
  const suyo = await cargar(n, { dia: d, hora: "10:00", pro: 1, nombre: `Propia ${RUN}` });
  expect((await n.dueno.patch(`/api/v1/panel/clients/${ajeno.clientId}`, { internalNote: `NOTA-${RUN}` })).status).toBe(200);
  await sql`update notification set status = 'fallido' where appointment_id = ${ajeno.id} and kind = 'confirmacion'`;
  const aviso = (await detalle(n.dueno, ajeno.id)).notifications.find((x: { kind: string }) => x.kind === "confirmacion");

  const agenda = await pro.get(`/api/v1/panel/agenda?from=${d}&days=1`);
  expect(agenda.status).toBe(200);
  expect(agenda.json.professionals.map((p: { id: string }) => p.id)).toEqual([n.pros[1]!.id]);
  expect(JSON.stringify(agenda.json)).not.toContain("Ajena Secreta");
  expect((await pro.get(`/api/v1/panel/agenda?from=${d}&days=1&professionalId=${n.pros[2]!.id}`)).status).toBe(403);

  const casos: [string, () => ReturnType<Actor["get"]>][] = [
    ["ver", () => pro.get(`/api/v1/panel/appointments/${ajeno.id}`)],
    ["cancelar", () => pro.post(`/api/v1/panel/appointments/${ajeno.id}/cancel`, { version: ajeno.version })],
    ["marcar", () => pro.post(`/api/v1/panel/appointments/${ajeno.id}/attendance`, { version: ajeno.version, value: "asistio" })],
    ["mover", () => pro.post(`/api/v1/panel/appointments/${ajeno.id}/move`, { version: ajeno.version, startsAt: iso(d, "15:00"), professionalId: n.pros[1]!.id })],
    ["reenviar", () => pro.post(`/api/v1/panel/notifications/${aviso.id}/resend`, { version: ajeno.version })],
    ["crear en agenda ajena", () => pedirAlta(n, { dia: d, hora: "16:00", pro: 2, actor: pro })],
    ["lista de clientes", () => pro.get("/api/v1/panel/clients")],
    ["ficha", () => pro.get(`/api/v1/panel/clients/${ajeno.clientId}`)],
    ["editar/nota", () => pro.patch(`/api/v1/panel/clients/${ajeno.clientId}`, { internalNote: "x" })],
    ["cancelar en lote", () => pro.post(`/api/v1/panel/clients/${ajeno.clientId}/cancel-future`, { appointments: [{ id: ajeno.id, version: ajeno.version }] })],
    ["anonimizar", () => pro.post(`/api/v1/panel/clients/${ajeno.clientId}/anonymize`, { confirm: true })],
  ];
  for (const [nombre, pedir] of casos) expect((await pedir()).status, nombre).toBe(403);
  expect((await detalle(n.dueno, ajeno.id)).status).toBe("confirmado");

  const lookup = await pro.get(`/api/v1/panel/client-lookup?q=${encodeURIComponent("Ajena")}`);
  expect(lookup.json.clients).toHaveLength(0);
  const det = await detalle(pro, suyo.id);
  expect(det.clientHistory).toHaveLength(1);
  expect(JSON.stringify(det)).not.toContain("internalNote");

  // PRF-02.2: con el teléfono de un cliente de otro, el turno va a esa ficha sin mostrar nada de ella.
  const alta = await pedirAlta(n, { dia: d, hora: "17:00", pro: 1, actor: pro, nombre: `Nombre escrito ${RUN}`, telefono: tel });
  expect(alta.status, JSON.stringify(alta.json)).toBe(201);
  expect(alta.json.appointment.client.id).toBe(ajeno.clientId);
  const texto = JSON.stringify(alta.json);
  for (const dato of ["Ajena Secreta", email, `NOTA-${RUN}`]) expect(texto, dato).not.toContain(dato);

  const otro = await armarNegocio(browser, info, sql, tracker, "otro", { pros: [] });
  const gemelo = await cargar(otro, { dia: d, hora: "10:00", telefono: tel, nombre: `Gemela ${RUN}` });
  expect(gemelo.clientId, "05.7").not.toBe(ajeno.clientId);
  for (const [nombre, r] of [
    ["detalle", await otro.dueno.get(`/api/v1/panel/appointments/${ajeno.id}`)],
    ["cancelar", await otro.dueno.post(`/api/v1/panel/appointments/${ajeno.id}/cancel`, { version: ajeno.version })],
    ["mover", await otro.dueno.post(`/api/v1/panel/appointments/${ajeno.id}/move`, { version: ajeno.version, startsAt: iso(d, "15:00"), professionalId: otro.pros[0]!.id })],
    ["marcar", await otro.dueno.post(`/api/v1/panel/appointments/${ajeno.id}/attendance`, { version: ajeno.version, value: null })],
    ["reenviar", await otro.dueno.post(`/api/v1/panel/notifications/${aviso.id}/resend`, { version: ajeno.version })],
    ["ficha", await otro.dueno.get(`/api/v1/panel/clients/${ajeno.clientId}`)],
    ["editar", await otro.dueno.patch(`/api/v1/panel/clients/${ajeno.clientId}`, { internalNote: "x" })],
    ["anonimizar", await otro.dueno.post(`/api/v1/panel/clients/${ajeno.clientId}/anonymize`, { confirm: true })],
    ["lote", await otro.dueno.post(`/api/v1/panel/clients/${ajeno.clientId}/cancel-future`, { appointments: [{ id: ajeno.id, version: ajeno.version }] })],
    ["agenda de su pro", await otro.dueno.get(`/api/v1/panel/agenda?from=${d}&days=1&professionalId=${n.pros[2]!.id}`)],
  ] as const) expect(r.status, `otro negocio: ${nombre}`).toBe(404);
  expect(JSON.stringify((await otro.dueno.get(`/api/v1/panel/agenda?from=${d}&days=1`)).json)).not.toContain("Ajena Secreta");
});

test("suspendido: toda escritura rechazada, sin cambios ni emails; el cliente puede cancelar (S-4, D-55)", async ({ browser }, info) => {
  const d = diaAR(12);
  const t = await cargar(n, { dia: d, hora: "10:00", email: mail("susp") });
  const link = linkIn(await waitForMessage(mail("susp"), ""));
  await sql`update notification set status = 'fallido' where appointment_id = ${t.id} and kind = 'confirmacion'`;
  const aviso = (await detalle(n.dueno, t.id)).notifications[0];
  await suscripcion(sql, n.id, "suspendida");
  try {
    const antes = await sql`select status::text, starts_at, updated_at from appointment where business_id = ${n.id} order by id`;
    for (const [nombre, r] of [
      ["crear", await pedirAlta(n, { dia: d, hora: "15:00" })],
      ["cancelar", await n.dueno.post(`/api/v1/panel/appointments/${t.id}/cancel`, { version: t.version })],
      ["mover", await n.dueno.post(`/api/v1/panel/appointments/${t.id}/move`, { version: t.version, startsAt: iso(d, "15:00"), professionalId: n.pros[0]!.id })],
      ["marcar", await n.dueno.post(`/api/v1/panel/appointments/${t.id}/attendance`, { version: t.version, value: "asistio" })],
      ["reenviar", await n.dueno.post(`/api/v1/panel/notifications/${aviso.id}/resend`, { version: t.version })],
      ["editar ficha", await n.dueno.patch(`/api/v1/panel/clients/${t.clientId}`, { internalNote: "x" })],
      ["lote", await n.dueno.post(`/api/v1/panel/clients/${t.clientId}/cancel-future`, { appointments: [{ id: t.id, version: t.version }] })],
      ["anonimizar", await n.dueno.post(`/api/v1/panel/clients/${t.clientId}/anonymize`, { confirm: true })],
      ["profesional crea", await pedirAlta(n, { dia: d, hora: "15:00", pro: 1, actor: pro })],
    ] as const) expect([r.status, r.json.error?.code], nombre).toEqual([403, "READ_ONLY"]);
    expect(await sql`select status::text, starts_at, updated_at from appointment where business_id = ${n.id} order by id`).toEqual(antes);
    expect((await messagesTo(mail("susp"))).length).toBe(1);
    for (const ruta of [`agenda?from=${d}&days=1`, `appointments/${t.id}`, "clients", `clients/${t.clientId}`]) {
      expect((await n.dueno.get(`/api/v1/panel/${ruta}`)).status, ruta).toBe(200);
    }
    const cli = await persona(browser, info, "susp-cli");
    expect((await cli.post(`/api/v1/manage/${link.split("/").at(-1)}/cancel`)).status).toBe(200);
    await cli.context.close();
  } finally {
    await suscripcion(sql, n.id, "activa");
  }
});

test("PP-22 / E8-02..04: profesional inactivo y servicio desactivado con turnos futuros", async () => {
  const d = diaAR(13);
  const t = await cargar(n, { dia: d, hora: "10:00", pro: 2, servicio: "color" });
  const u = await cargar(n, { dia: d, hora: "12:00", pro: 2, servicio: "color" });
  expect((await n.dueno.patch(`/api/v1/panel/professionals/${n.pros[2]!.id}`, { active: false })).status).toBe(200);
  try {
    expect((await pedirAlta(n, { dia: d, hora: "15:00", pro: 2 })).status).toBe(422);
    const agenda = (await n.dueno.get(`/api/v1/panel/agenda?from=${d}&days=1`)).json;
    expect(agenda.professionals.find((p: { id: string }) => p.id === n.pros[2]!.id)).toMatchObject({ active: false, canCreate: false });
    const movido = await n.dueno.post(`/api/v1/panel/appointments/${t.id}/move`, { version: t.version, startsAt: iso(d, "11:00"), professionalId: n.pros[0]!.id });
    expect(movido.status, JSON.stringify(movido.json)).toBe(200);
    expect((await n.dueno.post(`/api/v1/panel/appointments/${u.id}/cancel`, { version: u.version })).status).toBe(200);
  } finally {
    await n.dueno.patch(`/api/v1/panel/professionals/${n.pros[2]!.id}`, { active: true });
  }
});

test("D-70: 60 turnos manuales por hora; el 61 responde 429 con Retry-After y no guarda nada", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const t = await armarNegocio(browser, info, sql, tracker, "tope", { pros: [] });
  for (let i = 0; i < 60; i++) await cargar(t, { dia: diaAR(2 + Math.floor(i / 20)), hora: aHora(8 * 60 + (i % 20) * 30) });
  const r = await pedirAlta(t, { dia: diaAR(20), hora: "10:00", email: mail("tope") });
  expect([r.status, r.json.error.code]).toEqual([429, "RATE_LIMITED"]);
  expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from appointment where business_id = ${t.id}`;
  expect(total).toBe(60);
  expect(await messagesTo(mail("tope"))).toHaveLength(0);
});
