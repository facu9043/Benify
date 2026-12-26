import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as pageRoute from "@/app/api/v1/public/[slug]/route";
import * as availabilityRoute from "@/app/api/v1/public/[slug]/availability/route";
import * as appointmentsRoute from "@/app/api/v1/public/[slug]/appointments/route";
import { addDays, dayInZone, zonedTime } from "@/domain/time";
import { emailSender, setEmailSender } from "@/server/email";
import { openSql, type Sql } from "../db/helpers";
import { call, outbox, resetLimits } from "./helpers";

const TZ = "America/Argentina/Buenos_Aires";
const today = () => dayInZone(new Date(), TZ);
/** Un día con margen: lejos de la anticipación mínima y dentro de la máxima. */
const DAY = addDays(today(), 3);
const at = (time: string, day = DAY) => `${day}T${time}:00-03:00`;

let sql: Sql;
beforeAll(async () => {
  sql = openSql(4);
  process.env.TRUSTED_IP_HEADER = "x-real-ip";
  const plans = await sql`select 1 from plan where active`;
  if (plans.length === 0) await sql`insert into plan (name) values ('BENi')`;
  await resetLimits(sql);
});
afterAll(async () => {
  delete process.env.TRUSTED_IP_HEADER;
  await sql.end();
});

let ipCounter = 0;
/** Cada pedido sale de una IP distinta, salvo que la prueba quiera lo contrario. */
const newIp = () => {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
};
let phoneCounter = 0;
const newPhone = () => `11 4000-${String(++phoneCounter).padStart(4, "0")}`;

interface Options {
  professionals?: string[];
  weekly?: [string, string][];
  business?: Record<string, string | number | boolean | null>;
  status?: string;
}

async function shop(options: Options = {}) {
  const slug = `be-${randomBytes(6).toString("hex")}`;
  const [biz] = await sql<{ id: string }[]>`
    insert into business (slug, name, category, published_at, phone)
    values (${slug}, ${`Negocio ${slug}`}, 'barberia', now(), '+5491100000001') returning id`;
  const businessId = biz!.id;
  if (options.business) await sql`update business set ${sql(options.business)} where id = ${businessId}`;
  await sql`
    insert into subscription (business_id, plan_id, status, trial_ends_at)
    select ${businessId}, id, ${options.status ?? "prueba"}::subscription_status, now() + interval '30 days'
    from plan where active limit 1`;
  const professionals: string[] = [];
  for (const name of options.professionals ?? ["Ana"]) {
    const [pro] = await sql<{ id: string }[]>`
      insert into professional (business_id, display_name) values (${businessId}, ${name}) returning id`;
    professionals.push(pro!.id);
    for (let weekday = 0; weekday < 7; weekday += 1) {
      for (const [start, end] of options.weekly ?? [["09:00", "18:00"]]) {
        await sql`insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
          values (${businessId}, ${pro!.id}, ${weekday}, ${start}, ${end})`;
      }
    }
  }
  const [svc] = await sql<{ id: string }[]>`
    insert into service (business_id, name, duration_min, price_cents)
    values (${businessId}, 'Corte', 60, 900000) returning id`;
  for (const professionalId of professionals) {
    await sql`insert into service_professional (business_id, service_id, professional_id)
      values (${businessId}, ${svc!.id}, ${professionalId})`;
  }
  return { slug, businessId, professionals, serviceId: svc!.id };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const getPage = (slug: string, ip = newIp()) =>
  call(pageRoute.GET, { origin: null, headers: { "x-real-ip": ip }, params: { slug } });

const getAvailability = (s: Shop, query: Record<string, string> = {}, slug = s.slug) =>
  call(availabilityRoute.GET, {
    origin: null,
    path: `/api/v1/public/${slug}/availability?${new URLSearchParams({ serviceId: s.serviceId, professionalId: "any", from: DAY, days: "1", ...query })}`,
    headers: { "x-real-ip": newIp() },
    params: { slug },
  });

const body = (s: Shop, patch: Record<string, unknown> = {}, client: Record<string, unknown> = {}) => ({
  serviceId: s.serviceId,
  professionalId: "any",
  startsAt: at("10:00"),
  client: { name: "Cliente Ficticio", phone: newPhone(), ...client },
  acceptPrivacy: true,
  website: "",
  ...patch,
});

const book = (s: Shop, payload: unknown, options: { ip?: string; slug?: string } = {}) =>
  call(appointmentsRoute.POST, {
    method: "POST",
    origin: null,
    headers: { "x-real-ip": options.ip ?? newIp() },
    body: payload,
    params: { slug: options.slug ?? s.slug },
  });

const appointments = (businessId: string) =>
  sql`select * from appointment where business_id = ${businessId} order by starts_at, created_at`;
const count = async (table: string, businessId: string) =>
  (await sql`select count(*)::int as n from ${sql(table)} where business_id = ${businessId}`)[0]!.n as number;

describe("GET /public/{slug}", () => {
  it("devuelve la página sin datos internos, con próximo hueco y caché de 60 s", async () => {
    const s = await shop({ professionals: ["Ana", "Beto"], weekly: [["09:00", "13:00"], ["13:00", "14:00"], ["15:00", "20:00"]] });
    // Profesional activo sin servicios: cuenta para el horario pero no se lista.
    await sql`insert into professional (business_id, display_name) values (${s.businessId}, 'Sin servicios')`;
    const res = await getPage(s.slug.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.json).toMatchObject({
      slug: s.slug,
      bookingOpen: true,
      bookingClosedReason: null,
      showPrices: true,
      phone: "+5491100000001",
      whatsapp: null,
      timeZone: TZ,
    });
    expect(res.json.weeklySummary[0]).toEqual({ weekday: 0, ranges: [["09:00", "14:00"], ["15:00", "20:00"]] });
    expect(res.json.services).toEqual([
      { id: s.serviceId, name: "Corte", description: null, durationMin: 60, priceCents: 900000, professionalIds: s.professionals },
    ]);
    expect(res.json.professionals.map((p: { displayName: string }) => p.displayName)).toEqual(["Ana", "Beto"]);
    expect(res.json.nextFreeSlot).toMatchObject({ serviceId: s.serviceId, professionalId: s.professionals[0] });
    expect(JSON.stringify(res.json)).not.toContain(s.businessId);
  });

  it("oculta precios y solo muestra WhatsApp si es un celular (CA-TEL-10)", async () => {
    const fijo = await shop({ business: { show_prices: false, whatsapp: "+541145551234" } });
    const a = await getPage(fijo.slug);
    expect(a.json.services[0].priceCents).toBeNull();
    expect(a.json.whatsapp).toBeNull();
    const celular = await shop({ business: { whatsapp: "+5491100000002" } });
    expect((await getPage(celular.slug)).json.whatsapp).toBe("+5491100000002");
  });

  it("slug inexistente: 404", async () => {
    const res = await getPage("be-no-existe");
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe("NOT_FOUND");
  });

  it("un slug imposible (NUL, espacios, tildes) es 404 y no 500", async () => {
    const s = await shop();
    for (const slug of ["\u0000", "abc\u0000", "%00", "con espacio", "peluquería", "a".repeat(500)]) {
      expect((await getPage(slug)).status, slug).toBe(404);
      expect((await getAvailability(s, {}, slug)).status, slug).toBe(404);
      expect((await book(s, body(s), { slug })).status, slug).toBe(404);
    }
  });

  it("límite de 120 lecturas por minuto y por IP", async () => {
    const s = await shop();
    const ip = newIp();
    await sql`insert into app_rate_limit (key, count, window_start) values (${`public-get:${ip}`}, 120, now())`;
    const res = await getPage(s.slug, ip);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await getPage(s.slug)).status).toBe(200);
  });
});

describe("GET /public/{slug}/availability", () => {
  it("huecos, estados y próximo día disponible", async () => {
    const s = await shop({ weekly: [["09:00", "11:00"]] });
    const holiday = addDays(DAY, 1);
    await sql`insert into time_off (business_id, professional_id, starts_at, ends_at, kind)
      values (${s.businessId}, null, ${zonedTime(holiday, "00:00", TZ)}, ${zonedTime(addDays(holiday, 1), "00:00", TZ)}, 'feriado')`;
    expect((await book(s, body(s, { startsAt: at("09:00", addDays(DAY, 2)) }))).status).toBe(201);
    expect((await book(s, body(s, { startsAt: at("10:00", addDays(DAY, 2)) }))).status).toBe(201);

    const res = await getAvailability(s, { days: "3" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.json.days.map((d: { status: string; freeCount: number }) => [d.status, d.freeCount])).toEqual([
      ["open", 3],
      ["closed", 0],
      ["full", 0],
    ]);
    expect(res.json.days[0].slots[0]).toEqual({ startsAt: `${DAY}T09:00:00.000-03:00`, professionalIds: s.professionals });
    expect(res.json.nextAvailableDate).toBe(DAY);
    expect((await getAvailability(s, { from: holiday })).json.nextAvailableDate).toBe(addDays(DAY, 3));
  });

  it("nextAvailableDate busca más allá del rango pedido y es null si no hay nada", async () => {
    const s = await shop({ business: { max_advance_days: 60 } });
    await sql`insert into time_off (business_id, professional_id, starts_at, ends_at, kind)
      values (${s.businessId}, null, now() - interval '1 day', ${zonedTime(addDays(today(), 40), "00:00", TZ)}, 'vacaciones')`;
    const res = await getAvailability(s, { from: today(), days: "14" });
    expect(res.json.days.every((d: { status: string }) => d.status === "closed")).toBe(true);
    expect(res.json.nextAvailableDate).toBe(addDays(today(), 40));
    await sql`update business set max_advance_days = 30 where id = ${s.businessId}`;
    expect((await getAvailability(s)).json.nextAvailableDate).toBeNull();
  });

  it("servicio o profesional de otro negocio: 404; profesional que no hace el servicio: 400", async () => {
    const a = await shop();
    const b = await shop();
    expect((await getAvailability(a, { serviceId: b.serviceId })).status).toBe(404);
    expect((await getAvailability(a, { professionalId: b.professionals[0]! })).status).toBe(404);
    const [other] = await sql<{ id: string }[]>`
      insert into professional (business_id, display_name) values (${a.businessId}, 'Otro') returning id`;
    const res = await getAvailability(a, { professionalId: other!.id });
    expect(res.status).toBe(400);
    expect(res.json.error.fields).toHaveProperty("professionalId");
  });

  it("valida los parámetros", async () => {
    const s = await shop();
    for (const [query, field] of [
      [{ days: "15" }, "days"],
      [{ from: "hoy" }, "from"],
      [{ serviceId: "1" }, "serviceId"],
      [{ extra: "x" }, "extra"],
    ] as const) {
      const res = await getAvailability(s, query);
      expect(res.status, field).toBe(400);
      expect(res.json.error.fields).toHaveProperty(field);
    }
  });

  it("no expone datos de los clientes", async () => {
    const s = await shop();
    await book(s, body(s, {}, { name: "Nombre Secreto", phone: "11 4999-0001", email: "secreto@example.com" }));
    const text = JSON.stringify([(await getAvailability(s)).json, (await getPage(s.slug)).json]);
    expect(text).not.toMatch(/Secreto|secreto|49990001/);
  });
});

describe("POST /public/{slug}/appointments", () => {
  it("crea el turno, la ficha y las notificaciones", async () => {
    const s = await shop({ business: { buffer_min: 15, contact_email: "negocio@example.com" } });
    const sent = outbox().length;
    const res = await book(s, body(s, { comment: "Primera línea\nsegunda" }, { email: "cliente@example.com", phone: "11 4999-0002" }));
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect(res.json).toEqual({
      appointmentId: expect.any(String),
      startsAt: `${DAY}T10:00:00.000-03:00`,
      endsAt: `${DAY}T11:00:00.000-03:00`,
      service: { id: s.serviceId, name: "Corte", durationMin: 60, priceCents: 900000 },
      professional: { id: s.professionals[0], displayName: "Ana" },
      business: { name: `Negocio ${s.slug}`, address: null, phone: "+5491100000001", whatsapp: null },
      emailSent: true,
      manageUrl: expect.stringMatching(/^\/gestion\/[A-Za-z0-9_-]{43}$/),
    });
    const [row] = await appointments(s.businessId);
    expect(row).toMatchObject({
      source: "online",
      status: "confirmado",
      payment_status: "sin_pago",
      duration_min: 60,
      price_cents: 900000,
      client_comment: "Primera línea\nsegunda",
    });
    expect(row!.occupied_until.getTime() - row!.ends_at.getTime()).toBe(15 * 60_000);
    const notes = await sql`select kind, to_email, status, sent_at, appointment_id from notification
      where business_id = ${s.businessId} order by kind`;
    expect(notes.map((n) => [n.kind, n.to_email, n.status])).toEqual([
      ["confirmacion", "cliente@example.com", "enviado"],
      ["recordatorio", "cliente@example.com", "pendiente"],
      ["aviso_negocio_nueva", "negocio@example.com", "enviado"],
    ]);
    expect(notes.every((n) => (n.kind === "recordatorio" || n.sent_at) && n.appointment_id === res.json.appointmentId)).toBe(true);
    const mails = outbox().slice(sent);
    const toClient = mails.find((m) => m.to === "cliente@example.com")!;
    expect(toClient.replyTo).toBe("negocio@example.com");
    expect(toClient.text).toContain("10:00 (hora de Argentina)");
    expect(toClient.text).toContain("Corte");
    expect(toClient.text).toMatch(/http:\/\/localhost:3100\/gestion\/[A-Za-z0-9_-]{43}/);
    expect(mails.find((m) => m.to === "negocio@example.com")!.text).toContain("Cliente Ficticio (+54 9 11 4999-0002)");
  });

  it("sin email de contacto avisa al dueño y al profesional con login; el cliente sin email no recibe nada", async () => {
    const s = await shop();
    const users = [
      { role: "dueno", email: `be-${randomUUID()}@example.com`, pro: null },
      { role: "profesional", email: `be-${randomUUID()}@example.com`, pro: s.professionals[0]! },
    ];
    for (const u of users) {
      const id = randomUUID();
      await sql`insert into "user" (id, name, email, email_verified) values (${id}, 'U', ${u.email}, true)`;
      await sql`insert into membership (business_id, user_id, role, professional_id)
        values (${s.businessId}, ${id}, ${u.role}::membership_role, ${u.pro})`;
    }
    const res = await book(s, body(s));
    expect(res.json.emailSent).toBe(false);
    const notes = await sql`select to_email from notification where business_id = ${s.businessId}`;
    expect(notes.map((n) => n.to_email).sort()).toEqual(users.map((u) => u.email).sort());
  });

  it("si el envío falla, el turno queda y la notificación queda para reintentar", async () => {
    const s = await shop({ business: { contact_email: "negocio@example.com" } });
    const original = emailSender();
    setEmailSender({ send: async () => Promise.reject(new Error("proveedor caído")) });
    try {
      const res = await book(s, body(s, {}, { email: "cliente@example.com" }));
      expect(res.status).toBe(201);
      expect(res.json.emailSent).toBe(false);
    } finally {
      setEmailSender(original);
    }
    expect(await count("appointment", s.businessId)).toBe(1);
    const notes = await sql`select status, attempts from notification
      where business_id = ${s.businessId} and kind <> 'recordatorio'`;
    expect(notes.map((n) => [n.status, n.attempts])).toEqual([["pendiente", 1], ["pendiente", 1]]);
  });

  it("horario tomado: 409 con la disponibilidad del día y sin guardar la ficha", async () => {
    const s = await shop();
    expect((await book(s, body(s))).status).toBe(201);
    const res = await book(s, body(s, { startsAt: at("10:30") }));
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("SLOT_TAKEN");
    expect(res.json.availability.days).toHaveLength(1);
    expect(res.json.availability.days[0].date).toBe(DAY);
    const free = res.json.availability.days[0].slots.map((slot: { startsAt: string }) => slot.startsAt.slice(11, 16));
    expect(free).toContain("11:00");
    expect(free).not.toContain("10:30");
    expect(await count("client", s.businessId)).toBe(1);
  });

  it("HU-DIS-06: 20 reservas simultáneas al mismo hueco, 1 turno y 19 SLOT_TAKEN", async () => {
    const s = await shop();
    const results = await Promise.all(Array.from({ length: 20 }, () => book(s, body(s))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.json.error.code === "SLOT_TAKEN")).toHaveLength(19);
    expect(await count("appointment", s.businessId)).toBe(1);
    expect(await count("client", s.businessId)).toBe(1);
  });

  it('con "cualquiera" y 2 profesionales libres se crean 2, uno para cada uno', async () => {
    const s = await shop({ professionals: ["Ana", "Beto"] });
    const results = await Promise.all(Array.from({ length: 20 }, () => book(s, body(s))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(18);
    const rows = await appointments(s.businessId);
    expect(rows.map((r) => r.professional_id).sort()).toEqual([...s.professionals].sort());
  });

  it('"cualquiera" asigna al de menos turnos ese día; empate por nombre', async () => {
    const s = await shop({ professionals: ["Beto", "Ana"] });
    const [beto, ana] = s.professionals;
    expect((await book(s, body(s, { startsAt: at("09:00") }))).json.professional.id).toBe(ana);
    expect((await book(s, body(s, { startsAt: at("12:00") }))).json.professional.id).toBe(beto);
    expect((await book(s, body(s, { startsAt: at("14:00"), professionalId: beto }))).status).toBe(201);
    expect((await book(s, body(s, { startsAt: at("16:00") }))).json.professional.id).toBe(ana);
  });

  it("si otra escritura gana el hueco (23P01), con cualquiera pasa al siguiente profesional", async () => {
    const s = await shop({ professionals: ["Ana", "Beto"] });
    const [ana, beto] = s.professionals;
    const [other] = await sql<{ id: string }[]>`
      insert into client (business_id, name, phone_e164) values (${s.businessId}, 'Manual', '+5491100000003') returning id`;
    let pending: ReturnType<typeof book>;
    let blocked = false;
    await sql.begin(async (tx) => {
      await tx`insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at,
          occupied_until, duration_min, price_cents, source)
        values (${s.businessId}, ${other!.id}, 'Manual', ${ana!}, ${s.serviceId}, ${at("10:00")}, ${at("11:00")}, ${at("11:00")}, 60, 0, 'manual')`;
      pending = book(s, body(s));
      // Hasta que el alta pública quede esperando en la restricción de exclusión.
      for (let i = 0; i < 100 && !blocked; i += 1) {
        const waiting = await sql`select 1 from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and query ilike 'insert into "appointment"%'`;
        blocked = waiting.length > 0;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    });
    expect(blocked, "el alta tenía que chocar con la restricción").toBe(true);
    const res = await pending!;
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect(res.json.professional.id).toBe(beto);
  });

  it("repetir el mismo pedido devuelve el turno ya creado, sin duplicarlo ni reenviar", async () => {
    const s = await shop({ professionals: ["Ana", "Beto"] });
    const payload = body(s, {}, { email: "cliente@example.com" });
    const first = await book(s, payload);
    const sent = outbox().length;
    const [again, twin] = await Promise.all([book(s, payload), book(s, payload)]);
    for (const res of [again, twin]) {
      expect(res.status).toBe(201);
      // D-52: el reintento no entrega un link.
      expect(res.json).toEqual({ ...first.json, manageUrl: null });
    }
    expect(await count("appointment", s.businessId)).toBe(1);
    expect(outbox().length).toBe(sent);
  });

  it("misma ficha con o sin 9: no la modifica y cada turno guarda sus datos (D-39, D-47, CL-12)", async () => {
    const s = await shop();
    await book(s, body(s, {}, { phone: "+54 9 11 4999 0003", name: "Ana" }));
    await book(s, body(s, { startsAt: at("12:00") }, { phone: "+54 11 4999-0003", name: "Ana María", email: "ana@example.com" }));
    await book(s, body(s, { startsAt: at("14:00") }, { phone: "11 4999-0003", name: "Ana María" }));
    const clients = await sql`select name, email, phone_e164 from client where business_id = ${s.businessId}`;
    expect(clients).toEqual([{ name: "Ana", email: null, phone_e164: "+5491149990003" }]);
    expect((await appointments(s.businessId)).map((r) => [r.client_name, r.client_email])).toEqual([
      ["Ana", null],
      ["Ana María", "ana@example.com"],
      ["Ana María", null],
    ]);
  });

  it("SEG-E6-02: con el teléfono de la víctima no se obtiene su turno ni se toca su ficha", async () => {
    const s = await shop({ business: { contact_email: "negocio@example.com" } });
    const victim = { phone: "11 4999-0101", name: "Victima Uno", email: "victima@example.com" };
    const attacker = { phone: "+54 9 11 4999 0101", name: "Atacante", email: "atacante@example.com" };
    const first = await book(s, body(s, {}, victim));
    expect(first.status).toBe(201);
    // Otro horario: es una reserva nueva, con sus propios datos, y la ficha no cambia.
    const sent = outbox().length;
    expect((await book(s, body(s, { startsAt: at("12:00") }, attacker))).status).toBe(201);
    const mails = outbox().slice(sent);
    expect(mails.map((m) => m.to).sort()).toEqual(["atacante@example.com", "negocio@example.com"]);
    expect(mails.find((m) => m.to === "negocio@example.com")!.text).toContain("Cliente: Atacante");

    // Mismo servicio y hora: con su nombre, con el de la víctima sin su email o con otro caso.
    for (const client of [
      attacker,
      { ...attacker, name: "atacante" },
      { ...victim, email: "atacante@example.com" },
      { ...victim, email: "" },
      { ...victim, name: "victima uno" },
    ]) {
      await resetLimits(sql); // el límite por teléfono (5 cada 10 min) no es lo que se prueba acá
      const res = await book(s, body(s, {}, { ...client, phone: attacker.phone }));
      expect([res.status, res.json.error?.code], client.name).toEqual([409, "SLOT_TAKEN"]);
      expect(JSON.stringify(res.json)).not.toContain(first.json.appointmentId);
    }
    expect(await sql`select name, email from client where business_id = ${s.businessId}`).toEqual([
      { name: "Victima Uno", email: "victima@example.com" },
    ]);
    expect(await count("appointment", s.businessId)).toBe(2);
  });

  it("el reintento vale 10 minutos; después, el hueco está tomado", async () => {
    const s = await shop();
    const payload = body(s);
    const first = await book(s, payload);
    const age = (minutes: number) =>
      sql`update appointment set created_at = now() - make_interval(mins => ${minutes}) where business_id = ${s.businessId}`;
    await age(9);
    expect((await book(s, payload)).json).toEqual({ ...first.json, manageUrl: null });
    await age(11);
    const late = await book(s, payload);
    expect([late.status, late.json.error.code]).toEqual([409, "SLOT_TAKEN"]);
    expect(await count("appointment", s.businessId)).toBe(1);
  });

  it("SEG-E6-03: con un horario inválido o tomado la respuesta no depende de los turnos del teléfono", async () => {
    const s = await shop({ business: { max_future_per_phone: 1 } });
    const phone = newPhone();
    expect((await book(s, body(s, {}, { phone }))).status).toBe(201);
    expect((await book(s, body(s, { startsAt: at("15:00") }))).status).toBe(201);
    for (const startsAt of [at("10:00", addDays(today(), -1)), at("08:00"), at("15:00")]) {
      const [withAppointments, without] = await Promise.all(
        [phone, newPhone()].map((p) => book(s, body(s, { startsAt }, { phone: p }))),
      );
      expect(withAppointments!.status, startsAt).not.toBe(201);
      expect([withAppointments!.status, withAppointments!.json.error], startsAt).toEqual([without!.status, without!.json.error]);
    }
    const free = await book(s, body(s, { startsAt: at("12:00") }, { phone }));
    expect(free.json.error.code).toBe("TOO_MANY_FUTURE_APPOINTMENTS");
  });

  it("SEG-E6-09: el honeypot responde como una reserva real ante horarios inválidos o tomados", async () => {
    const s = await shop();
    expect((await book(s, body(s))).status).toBe(201);
    const cases = [
      [at("10:00", addDays(today(), -1)), 422, "OUTSIDE_BOOKING_WINDOW"],
      [at("08:00"), 422, "OUTSIDE_WORKING_HOURS"],
      [at("10:00"), 409, "SLOT_TAKEN"],
    ] as const;
    for (const [startsAt, status, code] of cases) {
      const res = await book(s, body(s, { startsAt, website: "x" }));
      expect([res.status, res.json.error.code], startsAt).toEqual([status, code]);
    }
    expect(await count("appointment", s.businessId)).toBe(1);
  });

  it("maxFuturePerPhone: 422, también con pedidos simultáneos", async () => {
    const s = await shop({ business: { max_future_per_phone: 2 } });
    const phone = newPhone();
    const results = await Promise.all(
      ["09:00", "11:00", "13:00", "15:00"].map((time) => book(s, body(s, { startsAt: at(time) }, { phone }))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    const rejected = results.filter((r) => r.status === 422);
    expect(rejected.map((r) => r.json.error.code)).toEqual(["TOO_MANY_FUTURE_APPOINTMENTS", "TOO_MANY_FUTURE_APPOINTMENTS"]);
    expect(await count("appointment", s.businessId)).toBe(2);
    // Un turno cancelado deja de contar.
    await sql`update appointment set status = 'cancelado_por_cliente' where business_id = ${s.businessId}
      and id = (select id from appointment where business_id = ${s.businessId} limit 1)`;
    expect((await book(s, body(s, { startsAt: at("17:00") }, { phone }))).status).toBe(201);
  });

  it("fuerza de anticipación y horario a mano: 422", async () => {
    const s = await shop({ business: { min_advance_min: 10080, max_advance_days: 20 } });
    const cases = [
      [at("10:00"), "OUTSIDE_BOOKING_WINDOW"],
      [at("10:00", addDays(today(), 20)), "OUTSIDE_BOOKING_WINDOW"],
      [at("10:00", addDays(today(), -1)), "OUTSIDE_BOOKING_WINDOW"],
      [at("08:00", addDays(today(), 10)), "OUTSIDE_WORKING_HOURS"],
      [at("10:10", addDays(today(), 10)), "OUTSIDE_WORKING_HOURS"],
      [at("17:30", addDays(today(), 10)), "OUTSIDE_WORKING_HOURS"],
    ] as const;
    for (const [startsAt, code] of cases) {
      const res = await book(s, body(s, { startsAt }));
      expect([res.status, res.json.error.code], startsAt).toEqual([422, code]);
    }
    expect(await count("appointment", s.businessId)).toBe(0);
    expect(await count("client", s.businessId)).toBe(0);
    // El mismo instante escrito en UTC vale.
    const utc = zonedTime(addDays(today(), 10), "10:00", TZ).toISOString();
    expect((await book(s, body(s, { startsAt: utc }))).status).toBe(201);
  });

  it("ids de otro negocio: 404 y nada cambia en ninguno", async () => {
    const a = await shop();
    const b = await shop();
    for (const patch of [{ serviceId: b.serviceId }, { professionalId: b.professionals[0] }]) {
      expect((await book(a, body(a, patch))).status).toBe(404);
    }
    for (const id of [a.businessId, b.businessId]) {
      expect(await count("appointment", id)).toBe(0);
      expect(await count("client", id)).toBe(0);
    }
  });

  it("el mismo teléfono en dos negocios son dos fichas", async () => {
    const a = await shop();
    const b = await shop();
    const phone = newPhone();
    await book(a, body(a, {}, { phone, name: "En A" }));
    await book(b, body(b, {}, { phone, name: "En B" }));
    expect((await sql`select name from client where business_id = ${a.businessId}`)[0]!.name).toBe("En A");
    expect((await sql`select name from client where business_id = ${b.businessId}`)[0]!.name).toBe("En B");
  });

  it.each([
    ["pausado", { business: { online_booking_enabled: false } }, "paused"],
    ["suspendido", { status: "suspendida" }, "unavailable"],
    ["sin publicar", { business: { published_at: null } }, "unavailable"],
  ] as const)("%s: la página avisa y disponibilidad y reserva responden 423", async (_, options, reason) => {
    const s = await shop(options);
    const page = await getPage(s.slug);
    expect(page.status).toBe(200);
    expect(page.json).toMatchObject({ bookingOpen: false, bookingClosedReason: reason, nextFreeSlot: null });
    for (const res of [await getAvailability(s), await book(s, body(s))]) {
      expect([res.status, res.json.error.code]).toEqual([423, "BOOKING_UNAVAILABLE"]);
    }
    expect(await count("appointment", s.businessId)).toBe(0);
  });

  it("la prueba vencida no bloquea", async () => {
    const s = await shop();
    await sql`update subscription set trial_ends_at = now() - interval '10 days', status = 'vencida' where business_id = ${s.businessId}`;
    expect((await getPage(s.slug)).json.bookingOpen).toBe(true);
    expect((await book(s, body(s))).status).toBe(201);
  });

  it("honeypot: responde 201 y no escribe ni envía nada", async () => {
    const s = await shop({ business: { contact_email: "negocio@example.com" } });
    const sent = outbox().length;
    const res = await book(s, body(s, { website: "http://spam.example.com" }, { email: "bot@example.com" }));
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ appointmentId: expect.any(String), emailSent: true });
    for (const table of ["appointment", "client", "notification"]) expect(await count(table, s.businessId)).toBe(0);
    expect(outbox().length).toBe(sent);
  });

  it("valida la entrada", async () => {
    const s = await shop();
    const cases: [unknown, string][] = [
      [body(s, {}, { name: "A" }), "client.name"],
      [body(s, {}, { name: "Ana\u0000" }), "client.name"],
      [body(s, {}, { phone: "5555-0000" }), "client.phone"],
      [body(s, {}, { email: "no-es-email" }), "client.email"],
      [body(s, { comment: "x".repeat(301) }), "comment"],
      [body(s, { acceptPrivacy: false }), "acceptPrivacy"],
      [body(s, { startsAt: `${DAY}T10:00:00` }), "startsAt"],
      [body(s, { professionalId: "cualquiera" }), "professionalId"],
      [body(s, { priceCents: 1 }), "priceCents"],
    ];
    for (const [payload, field] of cases) {
      const res = await book(s, payload);
      expect(res.status, field).toBe(400);
      expect(res.json.error.fields, field).toHaveProperty([field]);
    }
    expect(await count("client", s.businessId)).toBe(0);
  });

  it("exige Content-Type application/json (D-40)", async () => {
    const s = await shop();
    const res = await call(appointmentsRoute.POST, {
      method: "POST",
      headers: { "content-type": "text/plain", "x-real-ip": newIp() },
      params: { slug: s.slug },
    });
    expect([res.status, res.json.error.code]).toEqual([415, "UNSUPPORTED_MEDIA_TYPE"]);
  });

  it("límite por IP: 10 cada 10 minutos", async () => {
    const s = await shop();
    const ip = newIp();
    for (let i = 0; i < 10; i += 1) expect((await book(s, {}, { ip })).status).toBe(400);
    const res = await book(s, body(s), { ip });
    expect([res.status, res.json.error.code]).toEqual([429, "RATE_LIMITED"]);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("límite por teléfono y negocio: 5 cada 10 minutos, sin guardar el teléfono en el contador", async () => {
    const s = await shop();
    const phone = "11 4999-0009";
    for (let i = 0; i < 5; i += 1) {
      expect((await book(s, body(s, { startsAt: at("03:00") }, { phone }))).status).toBe(422);
    }
    // Con 9 o sin él es el mismo número.
    expect((await book(s, body(s, {}, { phone: "+54 11 4999-0009" }))).status).toBe(429);
    const other = await shop();
    expect((await book(other, body(other, {}, { phone }))).status).toBe(201);
    const keys = await sql`select key from app_rate_limit`;
    expect(keys.some((row) => row.key.includes("49990009"))).toBe(false);
  });
});
