import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RESERVED_SLUGS } from "../../src/domain/slug";
import {
  createBusiness,
  createClient,
  createProfessional,
  createService,
  failureCode,
  insertAppointment,
  openSql,
  type Sql,
} from "./helpers";

let sql: Sql;

beforeAll(() => {
  sql = openSql(10);
});

afterAll(async () => {
  await sql.end();
});

const T = (hhmm: string) => `2027-04-01T${hhmm}:00-03:00`;

async function fixture() {
  const businessId = await createBusiness(sql);
  const professionalId = await createProfessional(sql, businessId);
  const serviceId = await createService(sql, businessId);
  const clientId = await createClient(sql, businessId);
  return { businessId, professionalId, serviceId, clientId };
}

async function createUser() {
  const id = `qa-${randomUUID()}`;
  await sql`insert into "user" (id, name, email) values (${id}, 'QA', ${id + "@example.com"})`;
  return id;
}

let slugCounter = 0;
const newSlug = () => `qa-${Date.now().toString(36)}-${(slugCounter += 1)}`;
const insBusiness = (slug: string) =>
  sql`insert into business (slug, name, category) values (${slug}, 'Negocio QA', 'otro')`;

async function enumValues(typeName: string) {
  const rows = await sql<{ enumlabel: string }[]>`
    select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = ${typeName} order by e.enumsortorder`;
  return rows.map((r) => r.enumlabel);
}

describe("anti-solapamiento: rango semiabierto con buffer", () => {
  it("el siguiente turno puede empezar exactamente en occupied_until, no un minuto antes", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30"), occupiedUntil: T("10:45") });
    expect(await failureCode(insertAppointment(sql, { ...f, startsAt: T("10:44"), endsAt: T("11:14") }))).toBe("23P01");
    await expect(insertAppointment(sql, { ...f, startsAt: T("10:45"), endsAt: T("11:15") })).resolves.toBeUndefined();
  });

  it("un turno anterior cuyo occupied_until invade el inicio de otro tambien falla", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("11:00"), endsAt: T("11:30") });
    expect(
      await failureCode(
        insertAppointment(sql, { ...f, startsAt: T("10:30"), endsAt: T("11:00"), occupiedUntil: T("11:15") }),
      ),
    ).toBe("23P01");
    await expect(
      insertAppointment(sql, { ...f, startsAt: T("10:30"), endsAt: T("11:00"), occupiedUntil: T("11:00") }),
    ).resolves.toBeUndefined();
  });

  it("un turno que contiene por completo a otro falla", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:15"), endsAt: T("10:30") });
    expect(await failureCode(insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("11:00") }))).toBe("23P01");
  });

  it("un turno asistio sigue ocupando su horario y uno no_vino lo libera (D-66)", async () => {
    const attended = await fixture();
    await insertAppointment(sql, { ...attended, startsAt: T("10:00"), endsAt: T("10:30"), status: "asistio" });
    expect(await failureCode(insertAppointment(sql, { ...attended, startsAt: T("10:00"), endsAt: T("10:30") }))).toBe("23P01");
    const absent = await fixture();
    await insertAppointment(sql, { ...absent, startsAt: T("10:00"), endsAt: T("10:30"), status: "no_vino" });
    await expect(insertAppointment(sql, { ...absent, startsAt: T("10:00"), endsAt: T("10:30") })).resolves.toBeUndefined();
  });

  it("el mismo horario en otro negocio (otro profesional) esta permitido", async () => {
    const a = await fixture();
    const b = await fixture();
    await insertAppointment(sql, { ...a, startsAt: T("10:00"), endsAt: T("10:30") });
    await expect(insertAppointment(sql, { ...b, startsAt: T("10:00"), endsAt: T("10:30") })).resolves.toBeUndefined();
  });
});

describe("reprogramar y cambiar de estado sobre huecos ocupados", () => {
  it("UPDATE de starts_at/ends_at/occupied_until a un hueco ocupado falla con 23P01 y la fila queda intacta", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    await insertAppointment(sql, { ...f, startsAt: T("14:00"), endsAt: T("14:30") });
    const code = await failureCode(
      sql`update appointment set starts_at = ${T("10:15")}, ends_at = ${T("10:45")}, occupied_until = ${T("10:45")}
          where professional_id = ${f.professionalId} and starts_at = ${T("14:00")}`,
    );
    expect(code).toBe("23P01");
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from appointment where professional_id = ${f.professionalId} and starts_at = ${T("14:00")}`;
    expect(row!.n).toBe(1);
  });

  it("UPDATE a un hueco libre y UPDATE superpuesto con su propio rango anterior estan permitidos", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    await expect(
      sql`update appointment set starts_at = ${T("10:15")}, ends_at = ${T("10:45")}, occupied_until = ${T("10:45")}
          where professional_id = ${f.professionalId}`,
    ).resolves.toBeDefined();
    await expect(
      sql`update appointment set starts_at = ${T("16:00")}, ends_at = ${T("16:30")}, occupied_until = ${T("16:30")}
          where professional_id = ${f.professionalId}`,
    ).resolves.toBeDefined();
  });

  it("reprogramar cambiando de profesional a uno ocupado falla con 23P01", async () => {
    const f = await fixture();
    const otro = await createProfessional(sql, f.businessId, "Otro");
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    await insertAppointment(sql, { ...f, professionalId: otro, startsAt: T("10:00"), endsAt: T("10:30") });
    const code = await failureCode(
      sql`update appointment set professional_id = ${otro} where professional_id = ${f.professionalId}`,
    );
    expect(code).toBe("23P01");
  });

  it("cambiar de cancelado_por_cliente a confirmado sobre un hueco ocupado falla con 23P01", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30"), status: "cancelado_por_cliente" });
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    const code = await failureCode(
      sql`update appointment set status = 'confirmado' where professional_id = ${f.professionalId} and status = 'cancelado_por_cliente'`,
    );
    expect(code).toBe("23P01");
  });

  it("cambiar de cancelado a confirmado sobre un hueco libre esta permitido", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30"), status: "cancelado_por_negocio" });
    await expect(
      sql`update appointment set status = 'confirmado' where professional_id = ${f.professionalId}`,
    ).resolves.toBeDefined();
  });

  it("appointment_change no mezcla negocios (FK compuesta)", async () => {
    const a = await fixture();
    const b = await fixture();
    await insertAppointment(sql, { ...a, startsAt: T("10:00"), endsAt: T("10:30") });
    const [ap] = await sql<{ id: string }[]>`select id from appointment where business_id = ${a.businessId}`;
    const ins = (professionalId: string) => sql`
      insert into appointment_change (business_id, appointment_id, old_starts_at, new_starts_at, old_professional_id, new_professional_id, changed_by)
      values (${a.businessId}, ${ap!.id}, ${T("10:00")}, ${T("11:00")}, ${a.professionalId}, ${professionalId}, 'negocio')`;
    expect(await failureCode(ins(b.professionalId))).toBe("23503");
    await expect(ins(a.professionalId)).resolves.toBeDefined();
  });
});

describe("business: slug y colores", () => {
  it("slug en mayusculas, con guion bajo, espacio, acento, guion en los extremos o 41 caracteres falla con 23514", async () => {
    for (const bad of ["ABC-ok", "a_b_c", "ab cd", "cafe\u0301-x", "-abc", "abc-", "a".repeat(41), "a--b"]) {
      expect(await failureCode(insBusiness(bad)), `slug ${JSON.stringify(bad)}`).toBe("23514");
    }
  });

  it("slug de 3 y de 40 caracteres es valido; unico sin distinguir mayusculas", async () => {
    const suffix = Date.now().toString(36).slice(-3);
    await expect(insBusiness(`${suffix}`)).resolves.toBeDefined();
    const largo = ("l" + Date.now().toString(36) + "x".repeat(40)).slice(0, 40);
    await expect(insBusiness(largo)).resolves.toBeDefined();
    expect(largo).toHaveLength(40);
    expect(await failureCode(insBusiness(largo.toUpperCase()))).toBe("23514");
    expect(await failureCode(insBusiness(largo))).toBe("23505");
  });

  it("brand_color, brand_foreground y brand_strong solo aceptan #rrggbb en minusculas", async () => {
    for (const col of ["brand_color", "brand_foreground", "brand_strong"]) {
      for (const bad of ["#FFFFFF", "#fff", "red", "#12345g", "1d4ed8", "#1d4ed80", " #1d4ed8"]) {
        const code = await failureCode(
          sql.unsafe(`insert into business (slug, name, category, ${col}) values ('${newSlug()}', 'Negocio QA', 'otro', '${bad}')`),
        );
        expect(["23514", "22001"], `${col}=${bad} -> ${code}`).toContain(code);
      }
      await expect(
        sql.unsafe(`insert into business (slug, name, category, ${col}) values ('${newSlug()}', 'Negocio QA', 'otro', '#1d4ed8')`),
      ).resolves.toBeDefined();
    }
  });

  it("brand_color nulo falla (not null) y los valores por defecto son los del contrato", async () => {
    expect(
      await failureCode(sql`insert into business (slug, name, category, brand_color) values (${newSlug()}, 'Negocio QA', 'otro', null)`),
    ).toBe("23502");
    const [row] = await sql<Record<string, unknown>[]>`
      insert into business (slug, name, category) values (${newSlug()}, 'Negocio QA', 'otro') returning *`;
    expect(row).toMatchObject({
      brand_color: "#0a0a0a",
      brand_foreground: "#ffffff",
      brand_strong: "#0a0a0a",
      time_zone: "America/Argentina/Buenos_Aires",
      slot_interval_min: 30,
      buffer_min: 0,
      min_advance_min: 120,
      max_advance_days: 30,
      cancel_limit_hours: 12,
      reminder_enabled: true,
      reminder_hours_before: 24,
      max_future_per_phone: 3,
      show_prices: true,
      online_booking_enabled: true,
      published_at: null,
    });
  });

  it("rangos de configuracion: intervalo, buffer, anticipacion, cancelacion, recordatorio y maximo por telefono", async () => {
    const casos: [string, number, string][] = [
      ["slot_interval_min", 25, "23514"],
      ["slot_interval_min", 60, "ok"],
      ["buffer_min", 121, "23514"],
      ["buffer_min", -1, "23514"],
      ["buffer_min", 120, "ok"],
      ["min_advance_min", 10081, "23514"],
      ["max_advance_days", 0, "23514"],
      ["max_advance_days", 366, "23514"],
      ["cancel_limit_hours", 73, "23514"],
      ["reminder_hours_before", 0, "23514"],
      ["max_future_per_phone", 21, "23514"],
      ["max_future_per_phone", 20, "ok"],
    ];
    for (const [col, val, esperado] of casos) {
      const code = await failureCode(
        sql.unsafe(`insert into business (slug, name, category, ${col}) values ('${newSlug()}', 'Negocio QA', 'otro', ${val})`),
      );
      expect(code ?? "ok", `${col}=${val}`).toBe(esperado);
    }
  });

  it("telefono y whatsapp deben ser E.164; nombre de 1 caracter falla", async () => {
    for (const col of ["phone", "whatsapp"]) {
      for (const bad of ["1155551234", "+0123456", "+54 9 11", "+5491155551234x"]) {
        expect(
          await failureCode(sql.unsafe(`insert into business (slug, name, category, ${col}) values ('${newSlug()}', 'Negocio QA', 'otro', '${bad}')`)),
          `${col}=${bad}`,
        ).toBe("23514");
      }
      await expect(
        sql.unsafe(`insert into business (slug, name, category, ${col}) values ('${newSlug()}', 'Negocio QA', 'otro', '+5491155551234')`),
      ).resolves.toBeDefined();
    }
    expect(await failureCode(sql`insert into business (slug, name, category) values (${newSlug()}, 'X', 'otro')`)).toBe("23514");
  });

  it("la base no tiene lista de slugs reservados: la aplica el codigo (modelo-de-datos.md)", async () => {
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from pg_constraint where conrelid = 'business'::regclass and pg_get_constraintdef(oid) ilike '%admin%'`;
    expect(n).toBe(0);
  });
});

describe("slugs reservados: contrato vs codigo", () => {
  it("todos los slugs reservados del contrato estan en RESERVED_SLUGS", () => {
    const doc = readFileSync("docs/api/modelo-de-datos.md", "utf8");
    const linea = doc.split("\n").find((l) => l.startsWith("Slugs reservados"))!;
    const contrato = [...linea.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((s) => s !== "domain/slug.ts");
    expect(contrato.length).toBeGreaterThan(30);
    const faltan = contrato.filter((s) => !RESERVED_SLUGS.includes(s));
    expect(faltan).toEqual([]);
  });
});

describe("service, appointment, plan: dinero y duraciones", () => {
  it("service.price_cents negativo falla; 0 (Consultar) es valido", async () => {
    const businessId = await createBusiness(sql);
    const ins = (price: number) => sql`insert into service (business_id, name, duration_min, price_cents) values (${businessId}, 'S', 30, ${price})`;
    expect(await failureCode(ins(-1))).toBe("23514");
    await expect(ins(0)).resolves.toBeDefined();
  });

  it("service.duration_min fuera de 5-480 falla; 5 y 480 son validos", async () => {
    const businessId = await createBusiness(sql);
    const ins = (d: number) => sql`insert into service (business_id, name, duration_min, price_cents) values (${businessId}, 'S', ${d}, 100)`;
    expect(await failureCode(ins(4))).toBe("23514");
    expect(await failureCode(ins(0))).toBe("23514");
    expect(await failureCode(ins(481))).toBe("23514");
    await expect(ins(5)).resolves.toBeDefined();
    await expect(ins(480)).resolves.toBeDefined();
  });

  it("appointment: price_cents negativo y duration_min fuera de rango fallan", async () => {
    const f = await fixture();
    const ins = (price: number, dur: number) => sql`
      insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, source)
      values (${f.businessId}, ${f.clientId}, 'Cliente', ${f.professionalId}, ${f.serviceId}, ${T("08:00")}, ${T("08:30")}, ${T("08:30")}, ${dur}, ${price}, 'manual')`;
    expect(await failureCode(ins(-5, 30))).toBe("23514");
    expect(await failureCode(ins(100, 4))).toBe("23514");
    expect(await failureCode(ins(100, 481))).toBe("23514");
    await expect(ins(0, 30)).resolves.toBeDefined();
  });

  it("appointment: payment_status por defecto es sin_pago y los textos largos fallan", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("09:00"), endsAt: T("09:30") });
    const [row] = await sql<{ payment_status: string }[]>`select payment_status from appointment where business_id = ${f.businessId}`;
    expect(row!.payment_status).toBe("sin_pago");
    expect(
      await failureCode(sql`update appointment set client_comment = ${"x".repeat(301)} where business_id = ${f.businessId}`),
    ).toBe("23514");
    expect(
      await failureCode(sql`update appointment set cancel_reason = ${"x".repeat(201)} where business_id = ${f.businessId}`),
    ).toBe("23514");
  });

  it("plan: precio negativo falla, NULL es valido; trial_days fuera de 0-365 falla; defecto 30", async () => {
    expect(await failureCode(sql`insert into plan (name, monthly_price_cents) values ('P', -1)`)).toBe("23514");
    expect(await failureCode(sql`insert into plan (name, trial_days) values ('P', 366)`)).toBe("23514");
    const [row] = await sql<{ monthly_price_cents: number | null; trial_days: number }[]>`
      insert into plan (name) values ('P QA') returning monthly_price_cents, trial_days`;
    expect(row).toEqual({ monthly_price_cents: null, trial_days: 30 });
  });
});

describe("client", () => {
  it("unique (business_id, phone_e164): duplicado en el mismo negocio falla, en otro negocio no", async () => {
    const a = await createBusiness(sql);
    const b = await createBusiness(sql);
    await createClient(sql, a, "+5491122223333");
    expect(await failureCode(createClient(sql, a, "+5491122223333"))).toBe("23505");
    await expect(createClient(sql, b, "+5491122223333")).resolves.toBeTypeOf("string");
  });

  it("telefono que no es E.164 falla", async () => {
    const a = await createBusiness(sql);
    for (const bad of ["11 2222-3333", "+0491122223333", "5491122223333", "+54"]) {
      expect(await failureCode(createClient(sql, a, bad)), bad).toBe("23514");
    }
  });
});

describe("suscripciones y plan", () => {
  it("una sola suscripcion por negocio (23505) y status por defecto prueba", async () => {
    const businessId = await createBusiness(sql);
    const [plan] = await sql<{ id: string }[]>`insert into plan (name) values ('P sub') returning id`;
    const ins = () => sql`insert into subscription (business_id, plan_id, trial_ends_at) values (${businessId}, ${plan!.id}, now() + interval '30 days')`;
    await ins();
    expect(await failureCode(ins())).toBe("23505");
    const [row] = await sql<{ status: string }[]>`select status from subscription where business_id = ${businessId}`;
    expect(row!.status).toBe("prueba");
  });

  it("suscripcion con negocio o plan inexistente falla (23503); sin trial_ends_at falla (23502)", async () => {
    const businessId = await createBusiness(sql);
    const [plan] = await sql<{ id: string }[]>`insert into plan (name) values ('P sub2') returning id`;
    expect(
      await failureCode(sql`insert into subscription (business_id, plan_id, trial_ends_at) values (${randomUUID()}, ${plan!.id}, now())`),
    ).toBe("23503");
    expect(
      await failureCode(sql`insert into subscription (business_id, plan_id, trial_ends_at) values (${businessId}, ${randomUUID()}, now())`),
    ).toBe("23503");
    expect(await failureCode(sql`insert into subscription (business_id, plan_id) values (${businessId}, ${plan!.id})`)).toBe("23502");
  });

  it("promotion: percent fuera de 1-100 o con free_months falla; months 1-24; free_extension exige 1-3650 dias y motivo", async () => {
    const businessId = await createBusiness(sql);
    const [plan] = await sql<{ id: string }[]>`insert into plan (name) values ('P promo') returning id`;
    const uid = await createUser();
    const [sub] = await sql<{ id: string }[]>`
      insert into subscription (business_id, plan_id, trial_ends_at) values (${businessId}, ${plan!.id}, now() + interval '30 days') returning id`;
    const promo = (kind: string, percent: number | null, months = 1) => sql`
      insert into promotion (subscription_id, kind, percent, months, starts_at, ends_at, note, created_by)
      values (${sub!.id}, ${kind}::promotion_kind, ${percent}, ${months}, now(), now() + interval '30 days', 'n', ${uid})`;
    expect(await failureCode(promo("percent_off", 101))).toBe("23514");
    expect(await failureCode(promo("percent_off", 0))).toBe("23514");
    expect(await failureCode(promo("free_months", 10))).toBe("23514");
    expect(await failureCode(promo("free_months", null, 25))).toBe("23514");
    await expect(promo("percent_off", 50)).resolves.toBeDefined();
    await expect(promo("free_months", null, 2)).resolves.toBeDefined();
    const ext = (days: number, reason: string) => sql`
      insert into free_extension (subscription_id, days, reason, previous_end, new_end, granted_by)
      values (${sub!.id}, ${days}, ${reason}, now(), now() + interval '1 day', ${uid})`;
    expect(await failureCode(ext(0, "cortesia"))).toBe("23514");
    expect(await failureCode(ext(3651, "cortesia"))).toBe("23514");
    expect(await failureCode(ext(10, "   "))).toBe("23514");
    await expect(ext(10, "cortesia")).resolves.toBeDefined();
  });

  it("QA-DEF-01: promotion percent_off con percent NULL debe rechazarse (promotion_percent_rule)", async () => {
    const businessId = await createBusiness(sql);
    const [plan] = await sql<{ id: string }[]>`insert into plan (name) values ('P promo null') returning id`;
    const uid = await createUser();
    const [sub] = await sql<{ id: string }[]>`
      insert into subscription (business_id, plan_id, trial_ends_at) values (${businessId}, ${plan!.id}, now() + interval '30 days') returning id`;
    const code = await failureCode(sql`
      insert into promotion (subscription_id, kind, percent, months, starts_at, ends_at, note, created_by)
      values (${sub!.id}, 'percent_off', null, 1, now(), now() + interval '30 days', 'n', ${uid})`);
    expect(code).toBe("23514");
  });

  it("subscription_payment: monto negativo, metodo vacio o periodo invertido fallan", async () => {
    const businessId = await createBusiness(sql);
    const [plan] = await sql<{ id: string }[]>`insert into plan (name) values ('P pay') returning id`;
    const uid = await createUser();
    const [sub] = await sql<{ id: string }[]>`
      insert into subscription (business_id, plan_id, trial_ends_at) values (${businessId}, ${plan!.id}, now()) returning id`;
    const pay = (amount: number, method: string, start: string, end: string) => sql`
      insert into subscription_payment (subscription_id, paid_at, amount_cents, method, period_start, period_end, recorded_by)
      values (${sub!.id}, now(), ${amount}, ${method}, ${start}, ${end}, ${uid})`;
    expect(await failureCode(pay(-1, "efectivo", T("00:00"), T("23:00")))).toBe("23514");
    expect(await failureCode(pay(100, "", T("00:00"), T("23:00")))).toBe("23514");
    expect(await failureCode(pay(100, "efectivo", T("23:00"), T("00:00")))).toBe("23514");
    await expect(pay(0, "efectivo", T("00:00"), T("23:00"))).resolves.toBeDefined();
  });
});

describe("manage_token", () => {
  async function turno() {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    const [ap] = await sql<{ id: string }[]>`select id from appointment where business_id = ${f.businessId}`;
    return { ...f, appointmentId: ap!.id };
  }
  const ins = (f: { businessId: string; appointmentId: string }, hash: Buffer) => sql`
    insert into manage_token (business_id, appointment_id, token_hash, expires_at)
    values (${f.businessId}, ${f.appointmentId}, ${hash}, now() + interval '1 day')`;

  it("token_hash debe medir exactamente 32 bytes", async () => {
    const f = await turno();
    expect(await failureCode(ins(f, randomBytes(31)))).toBe("23514");
    expect(await failureCode(ins(f, randomBytes(33)))).toBe("23514");
    expect(await failureCode(ins(f, Buffer.alloc(0)))).toBe("23514");
    await expect(ins(f, randomBytes(32))).resolves.toBeDefined();
  });

  it("token_hash es unico y no mezcla negocios", async () => {
    const a = await turno();
    const b = await turno();
    const hash = randomBytes(32);
    await ins(a, hash);
    expect(await failureCode(ins(b, hash))).toBe("23505");
    expect(await failureCode(ins({ businessId: a.businessId, appointmentId: b.appointmentId }, randomBytes(32)))).toBe("23503");
  });
});

describe("time_off, horarios y membresias", () => {
  it("bloqueo de todo el negocio (professional_id nulo) valido; rango invertido y motivo largo fallan; kind enumerado", async () => {
    const businessId = await createBusiness(sql);
    const ins = (start: string, end: string, kind = "feriado", reason: string | null = null) => sql`
      insert into time_off (business_id, professional_id, starts_at, ends_at, kind, reason)
      values (${businessId}, null, ${start}, ${end}, ${kind}::time_off_kind, ${reason})`;
    await expect(ins(T("00:00"), T("23:59"))).resolves.toBeDefined();
    expect(await failureCode(ins(T("10:00"), T("10:00")))).toBe("23514");
    expect(await failureCode(ins(T("10:00"), T("11:00"), "feriado", "x".repeat(121)))).toBe("23514");
    expect(await failureCode(ins(T("10:00"), T("11:00"), "otro"))).toBe("22P02");
  });

  it("time_off con profesional de otro negocio falla (23503)", async () => {
    const a = await createBusiness(sql);
    const b = await createBusiness(sql);
    const pb = await createProfessional(sql, b);
    expect(
      await failureCode(sql`insert into time_off (business_id, professional_id, starts_at, ends_at, kind) values (${a}, ${pb}, ${T("10:00")}, ${T("11:00")}, 'bloqueo')`),
    ).toBe("23503");
  });

  it("weekly_schedule: weekday fuera de 0-6 falla y tramos de otro profesional del mismo dia no se afectan", async () => {
    const f = await fixture();
    const otro = await createProfessional(sql, f.businessId, "Otro");
    const ins = (pro: string, weekday: number) => sql`
      insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
      values (${f.businessId}, ${pro}, ${weekday}, '09:00', '13:00')`;
    expect(await failureCode(ins(f.professionalId, 7))).toBe("23514");
    expect(await failureCode(ins(f.professionalId, -1))).toBe("23514");
    await ins(f.professionalId, 0);
    await expect(ins(otro, 0)).resolves.toBeDefined();
    expect(await failureCode(ins(f.professionalId, 0))).toBe("23P01");
  });

  it("membership: una por (negocio, usuario); el profesional debe ser del mismo negocio", async () => {
    const a = await createBusiness(sql);
    const b = await createBusiness(sql);
    const proB = await createProfessional(sql, b);
    const userId = `qa-${randomUUID()}`;
    await sql`insert into "user" (id, name, email) values (${userId}, 'QA', ${userId + "@example.com"})`;
    const ins = (biz: string, pro: string | null, role = "dueno") => sql`
      insert into membership (business_id, user_id, role, professional_id) values (${biz}, ${userId}, ${role}::membership_role, ${pro})`;
    expect(await failureCode(ins(a, proB))).toBe("23503");
    await ins(a, null);
    expect(await failureCode(ins(a, null))).toBe("23505");
    await expect(ins(b, proB, "profesional")).resolves.toBeDefined();
    expect(await failureCode(ins(b, null, "admin"))).toBe("22P02");
  });
});

describe("enums del contrato", () => {
  const esperado: Record<string, string[]> = {
    business_category: ["barberia", "unas", "pestanas_cejas", "estetica", "peluqueria", "otro"],
    membership_role: ["dueno", "profesional"],
    time_off_kind: ["bloqueo", "vacaciones", "feriado"],
    appointment_status: ["confirmado", "cancelado_por_cliente", "cancelado_por_negocio", "asistio", "no_vino"],
    payment_status: ["sin_pago", "pendiente", "senado", "pagado", "reintegrado"],
    appointment_source: ["online", "manual"],
    notification_kind: [
      "confirmacion",
      "recordatorio",
      "cancelacion",
      "reprogramacion",
      "aviso_negocio_nueva",
      "aviso_negocio_cancelacion",
      "aviso_vencimiento_7d",
      "aviso_vencimiento_1d",
      "aviso_negocio_reprogramacion",
    ],
    notification_status: ["pendiente", "enviado", "fallido", "cancelado"],
    subscription_status: ["prueba", "activa", "vencida", "suspendida", "cancelada"],
    promotion_kind: ["free_months", "percent_off"],
  };

  for (const [tipo, valores] of Object.entries(esperado)) {
    it(`${tipo} tiene exactamente los valores del contrato`, async () => {
      expect(await enumValues(tipo)).toEqual(valores);
    });
  }

  it("un valor fuera del enum se rechaza (22P02)", async () => {
    const f = await fixture();
    expect(
      await failureCode(
        sql`insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, status, source)
            values (${f.businessId}, ${f.clientId}, 'Cliente', ${f.professionalId}, ${f.serviceId}, ${T("08:00")}, ${T("08:30")}, ${T("08:30")}, 30, 1, 'inventado', 'online')`,
      ),
    ).toBe("22P02");
  });
});

describe("integridad general", () => {
  it("no se puede borrar un negocio con datos dependientes (sin cascadas) y no hay tablas sin clave primaria", async () => {
    const f = await fixture();
    expect(await failureCode(sql`delete from business where id = ${f.businessId}`)).toBe("23503");
    const sinPk = await sql<{ relname: string }[]>`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')
`;
    expect(sinPk.map((r) => r.relname)).toEqual([]);
  });
});
