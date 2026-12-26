import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openSql, type Sql } from "../db/helpers";
import { newEmail, PASSWORD, resetLimits, signIn, signUp } from "./helpers";

let sql: Sql;
let logged: string[];

beforeAll(() => {
  sql = openSql(5);
});
afterAll(async () => {
  await sql.end();
});
beforeEach(async () => {
  await resetLimits(sql);
  logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      // Como lo vería el log real: con el stack y las propiedades de los errores.
      logged.push(args.map((a) => (a instanceof Error ? `${a.stack} ${JSON.stringify(a)}` : String(a))).join(" "));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

const output = () => logged.join("\n");

describe("logs sin datos personales (SEG-E45-02)", () => {
  it("dos registros simultáneos del mismo email dejan solo código y restricción", async () => {
    const name = "Nombre Reservado Carrera";
    const emails: string[] = [];
    let collided = false;
    for (let round = 0; round < 5 && !collided; round += 1) {
      await resetLimits(sql);
      const email = newEmail();
      emails.push(email);
      const results = await Promise.all([signUp(email, name), signUp(email, name)]);
      collided = results.some((r) => r.status === 422);
    }
    expect(collided, "no se logró la carrera").toBe(true);
    expect(output()).toContain("postgres 23505 user_email_unique");
    for (const secret of [...emails, name, PASSWORD, "params", "already exists", "@example.com"]) {
      expect(output()).not.toContain(secret);
    }
  });

  it("un fallo al crear la sesión no registra token ni email, y la respuesta no da detalles", async () => {
    const email = newEmail();
    await signUp(email);
    await sql`update "user" set email_verified = true where email = ${email}`;
    await sql`create function be_fail_session() returns trigger language plpgsql as
      $$ begin raise exception 'fallo %', new.token using errcode = 'P0001'; end $$`;
    await sql`create trigger be_fail_session before insert on session for each row execute function be_fail_session()`;
    try {
      logged = [];
      const response = await signIn(email);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(response.json)).not.toMatch(/fallo|session|params/);
      expect(output()).toContain("P0001");
      for (const secret of [email, "params", "insert into", "fallo "]) expect(output()).not.toContain(secret);
    } finally {
      await sql`drop trigger be_fail_session on session`;
      await sql`drop function be_fail_session()`;
    }
  });

  it("un fallo antes del endpoint (contador de intentos) da 500 genérico y log limpio", async () => {
    await sql`alter table rate_limit rename to rate_limit_fuera`;
    try {
      const email = newEmail();
      const response = await signIn(email);
      expect([response.status, response.json.code]).toEqual([500, "INTERNAL"]);
      expect(output()).toContain("postgres 42P01");
      for (const secret of [email, "params", "select "]) expect(output()).not.toContain(secret);
    } finally {
      await sql`alter table rate_limit_fuera rename to rate_limit`;
    }
  });
});
