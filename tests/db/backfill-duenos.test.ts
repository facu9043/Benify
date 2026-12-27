import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** La migración real sobre una base con datos de antes del cambio (CA-14.2, PA-9). */
const name = "beni_test_backfill";
const urlFor = (database: string) => {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.pathname = `/${database}`;
  return url.toString();
};
const run = async (sql: postgres.Sql, file: string) => {
  for (const statement of readFileSync(`drizzle/${file}`, "utf8").split("--> statement-breakpoint")) {
    if (statement.trim()) await sql.unsafe(statement);
  }
};

let admin: postgres.Sql;
let sql: postgres.Sql;

beforeAll(async () => {
  admin = postgres(urlFor("postgres"), { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE "${name}"`);
  sql = postgres(urlFor(name), { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await sql.end();
  await admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
  await admin.end();
});

describe("migración 0010", () => {
  it("habilita a dueños y a cuentas sin negocio; no a quien solo es profesional ni al super-admin", async () => {
    const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
    const target = files.findIndex((f) => f.startsWith("0010_"));
    for (const file of files.slice(0, target)) await run(sql, file);

    const [business] = await sql`insert into business (slug, name, category) values ('viejo', 'Viejo', 'barberia') returning id`;
    const professional = async () =>
      (await sql`insert into professional (business_id, display_name) values (${business!.id}, 'P') returning id`)[0]!.id;
    for (const id of ["duenio", "profesional", "sin-negocio", "ambos"]) {
      await sql`insert into "user" (id, name, email) values (${id}, ${id}, ${`${id}@example.com`})`;
    }
    await sql`insert into "user" (id, name, email, is_super_admin) values ('admin', 'admin', 'admin@example.com', true)`;
    for (const [userId, role] of [["duenio", "dueno"], ["profesional", "profesional"], ["ambos", "profesional"]] as const) {
      await sql`insert into membership (business_id, user_id, role, professional_id)
        values (${business!.id}, ${userId}, ${role}, ${await professional()})`;
    }
    const [second] = await sql`insert into business (slug, name, category) values ('propio', 'Propio', 'unas') returning id`;
    await sql`insert into membership (business_id, user_id, role) values (${second!.id}, 'ambos', 'dueno')`;

    await run(sql, files[target]!);
    const rows = await sql`select id, can_own_business from "user" order by id`;
    expect(Object.fromEntries(rows.map((r) => [r.id, r.can_own_business]))).toEqual({
      admin: false,
      ambos: true,
      duenio: true,
      profesional: false,
      "sin-negocio": true,
    });
  });
});
