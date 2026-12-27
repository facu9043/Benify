import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { failureCode } from "./helpers";

/** 0013 y 0014 sobre una base que ya tiene auditoría escrita (revisión v1, §B). */
const name = "beni_test_auditoria";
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

describe("migraciones 0013 y 0014", () => {
  it("aplican con datos de auditoría, no los cambian y la tabla sigue siendo de solo inserción", async () => {
    const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
    const target = files.findIndex((f) => f.startsWith("0013_"));
    for (const file of files.slice(0, target)) await run(sql, file);
    await sql`insert into admin_audit_log (actor_user_id, action, target_table, target_id, before, after)
      values ('a', 'access_request.discard', 'access_request', 'x', '{"email":"v@example.com"}', '{"status":"descartado"}'),
             ('a', 'business.suspend', 'subscription', 'y', null, null)`;
    const before = await sql`select * from admin_audit_log order by id`;

    for (const file of files.slice(target)) await run(sql, file);

    expect(await sql`select * from admin_audit_log order by id`).toEqual(before);
    expect(await failureCode(sql`update admin_audit_log set action = 'z'`)).toBe("23001");
    expect(await failureCode(sql`delete from admin_audit_log`)).toBe("23001");
    expect(await failureCode(sql`truncate admin_audit_log`)).toBe("23001");
  });
});
