import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  sql = openSql(25);
});

afterAll(async () => {
  await sql.end();
});

const T = (hhmm: string) => `2027-03-01T${hhmm}:00-03:00`;

async function fixture() {
  const businessId = await createBusiness(sql);
  const professionalId = await createProfessional(sql, businessId);
  const serviceId = await createService(sql, businessId);
  const clientId = await createClient(sql, businessId);
  return { businessId, professionalId, serviceId, clientId };
}

describe("migraciones", () => {
  it("btree_gist esta instalada y las restricciones existen", async () => {
    const ext = await sql`select extname from pg_extension where extname = 'btree_gist'`;
    expect(ext).toHaveLength(1);
    const cons = await sql<{ conname: string }[]>`
      select conname from pg_constraint where conname in ('appointment_no_overlap', 'weekly_schedule_no_overlap')`;
    expect(cons.map((c) => c.conname).sort()).toEqual(["appointment_no_overlap", "weekly_schedule_no_overlap"]);
  });
});

describe("appointment_no_overlap", () => {
  it("el segundo turno confirmado que se pisa falla con 23P01", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    const code = await failureCode(
      insertAppointment(sql, { ...f, startsAt: T("10:15"), endsAt: T("10:45") }),
    );
    expect(code).toBe("23P01");
  });

  it("fin == inicio del siguiente esta permitido", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    await expect(
      insertAppointment(sql, { ...f, startsAt: T("10:30"), endsAt: T("11:00") }),
    ).resolves.toBeUndefined();
  });

  it("el buffer (occupied_until) tambien bloquea", async () => {
    const f = await fixture();
    await insertAppointment(sql, {
      ...f,
      startsAt: T("10:00"),
      endsAt: T("10:30"),
      occupiedUntil: T("10:45"),
    });
    const code = await failureCode(
      insertAppointment(sql, { ...f, startsAt: T("10:30"), endsAt: T("11:00") }),
    );
    expect(code).toBe("23P01");
  });

  it("mismo horario con otro profesional esta permitido", async () => {
    const f = await fixture();
    const otro = await createProfessional(sql, f.businessId, "Otro");
    await insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") });
    await expect(
      insertAppointment(sql, { ...f, professionalId: otro, startsAt: T("10:00"), endsAt: T("10:30") }),
    ).resolves.toBeUndefined();
  });

  it("un turno cancelado no bloquea el hueco", async () => {
    const f = await fixture();
    await insertAppointment(sql, {
      ...f,
      startsAt: T("10:00"),
      endsAt: T("10:30"),
      status: "cancelado_por_cliente",
    });
    await expect(
      insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30") }),
    ).resolves.toBeUndefined();
  });

  it("cancelar libera el hueco y reconfirmar un turno que pisa a otro falla", async () => {
    const f = await fixture();
    await insertAppointment(sql, { ...f, startsAt: T("12:00"), endsAt: T("12:30") });
    await sql`update appointment set status = 'cancelado_por_negocio' where professional_id = ${f.professionalId}`;
    await insertAppointment(sql, { ...f, startsAt: T("12:00"), endsAt: T("12:30") });
    const code = await failureCode(
      sql`update appointment set status = 'confirmado' where professional_id = ${f.professionalId} and status = 'cancelado_por_negocio'`,
    );
    expect(code).toBe("23P01");
  });

  it("20 inserciones concurrentes al mismo hueco: exactamente 1 exito", async () => {
    const f = await fixture();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        insertAppointment(sql, { ...f, startsAt: T("15:00"), endsAt: T("15:30") }),
      ),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(19);
    // Sin el candado por negocio de la app, Postgres puede cortar por deadlock (40P01) antes que por solapamiento.
    expect(failed.map((r) => (r.reason as { code?: string }).code).filter((c) => c !== "23P01" && c !== "40P01")).toEqual([]);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from appointment where professional_id = ${f.professionalId}`;
    expect(n).toBe(1);
  });

  it("checks: inicio < fin y fin <= occupied_until", async () => {
    const f = await fixture();
    expect(
      await failureCode(insertAppointment(sql, { ...f, startsAt: T("10:30"), endsAt: T("10:00") })),
    ).toBe("23514");
    expect(
      await failureCode(
        insertAppointment(sql, { ...f, startsAt: T("10:00"), endsAt: T("10:30"), occupiedUntil: T("10:15") }),
      ),
    ).toBe("23514");
  });
});

describe("claves foraneas compuestas (business_id, x_id)", () => {
  it("un turno con profesional de otro negocio falla (23503)", async () => {
    const a = await fixture();
    const b = await fixture();
    const code = await failureCode(
      insertAppointment(sql, { ...a, professionalId: b.professionalId, startsAt: T("10:00"), endsAt: T("10:30") }),
    );
    expect(code).toBe("23503");
  });

  it("un turno con cliente o servicio de otro negocio falla (23503)", async () => {
    const a = await fixture();
    const b = await fixture();
    expect(
      await failureCode(insertAppointment(sql, { ...a, clientId: b.clientId, startsAt: T("10:00"), endsAt: T("10:30") })),
    ).toBe("23503");
    expect(
      await failureCode(insertAppointment(sql, { ...a, serviceId: b.serviceId, startsAt: T("10:00"), endsAt: T("10:30") })),
    ).toBe("23503");
  });

  it("service_professional no mezcla negocios", async () => {
    const a = await fixture();
    const b = await fixture();
    const code = await failureCode(
      sql`insert into service_professional (business_id, service_id, professional_id) values (${a.businessId}, ${a.serviceId}, ${b.professionalId})`,
    );
    expect(code).toBe("23503");
  });
});

describe("weekly_schedule", () => {
  it("tramos del mismo profesional y dia no se superponen; contiguos si", async () => {
    const f = await fixture();
    const ins = (start: string, end: string, weekday = 1) => sql`
      insert into weekly_schedule (business_id, professional_id, weekday, start_time, end_time)
      values (${f.businessId}, ${f.professionalId}, ${weekday}, ${start}, ${end})`;
    await ins("09:00", "13:00");
    expect(await failureCode(ins("12:00", "16:00"))).toBe("23P01");
    await expect(ins("13:00", "18:00")).resolves.toBeDefined();
    await expect(ins("09:00", "13:00", 2)).resolves.toBeDefined();
    expect(await failureCode(ins("14:00", "14:00", 3))).toBe("23514");
  });
});

describe("business", () => {
  it("slug unico sin distinguir mayusculas y con formato validado", async () => {
    const id = await createBusiness(sql);
    const [{ slug }] = await sql<{ slug: string }[]>`select slug from business where id = ${id}`;
    const ins = (s: string) => sql`insert into business (slug, name, category) values (${s}, 'X Negocio', 'otro')`;
    expect(await failureCode(ins(slug.toUpperCase()))).toBe("23514");
    expect(await failureCode(ins(slug))).toBe("23505");
    expect(await failureCode(ins("a--b"))).toBe("23514");
    expect(await failureCode(ins("ab"))).toBe("23514");
  });
});

describe("admin_audit_log", () => {
  it("permite INSERT pero rechaza UPDATE, DELETE y TRUNCATE", async () => {
    const [row] = await sql<{ id: number }[]>`
      insert into admin_audit_log (actor_user_id, action, target_table, target_id)
      values ('u-test', 'subscription.extend', 'subscription', 'x') returning id::int as id`;
    expect(row!.id).toBeGreaterThan(0);
    expect(await failureCode(sql`update admin_audit_log set action = 'otra' where id = ${row!.id}`)).toBe("23001");
    expect(await failureCode(sql`delete from admin_audit_log where id = ${row!.id}`)).toBe("23001");
    expect(await failureCode(sql`truncate admin_audit_log`)).toBe("23001");
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from admin_audit_log where id = ${row!.id}`;
    expect(n).toBe(1);
  });
});
