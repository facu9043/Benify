import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { failureCode, openSql, type Sql } from "./helpers";
import { urlAs } from "./roles-url";

const INSUFFICIENT_PRIVILEGE = "42501";

let admin: Sql;
let app: Sql;
let auditId: string;

beforeAll(async () => {
  admin = openSql();
  app = postgres(urlAs(process.env.TEST_DATABASE_URL!, "beni_app"), { max: 1, onnotice: () => {} });
  const [row] = await app<{ id: string }[]>`
    insert into admin_audit_log (actor_user_id, action, target_table, target_id)
    values ('rol-test', 'prueba.rol', 'business', 'x') returning id`;
  auditId = row!.id;
});

afterAll(async () => {
  await app.end();
  await admin.end();
});

describe("rol beni_app (SEG-E2-03)", () => {
  it("no es superusuario, no saltea RLS ni es duenio de tablas", async () => {
    const [rol] = await admin<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean }[]>`
      select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = 'beni_app'`;
    expect(rol).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
    const propias = await admin`select 1 from pg_tables where tableowner = 'beni_app'`;
    expect(propias).toHaveLength(0);
  });

  it("puede leer e insertar en admin_audit_log", async () => {
    const rows = await app`select 1 from admin_audit_log where id = ${auditId}`;
    expect(rows).toHaveLength(1);
  });

  it.each([
    ["UPDATE", "update admin_audit_log set action = 'x'"],
    ["DELETE", "delete from admin_audit_log"],
    ["TRUNCATE", "truncate admin_audit_log"],
    ["DISABLE TRIGGER", "alter table admin_audit_log disable trigger all"],
    ["ALTER TABLE", "alter table admin_audit_log add column x int"],
    ["DROP TABLE", "drop table admin_audit_log"],
    ["session_replication_role", "set session_replication_role = replica"],
    ["CREATE TABLE", "create table intrusa (id int)"],
  ])("no puede %s", async (_nombre, statement) => {
    expect(await failureCode(app.unsafe(statement))).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("tiene CRUD en las tablas de la app", async () => {
    const faltantes = await admin<{ relname: string }[]>`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('admin_audit_log', 'owner_notification')
        and not (has_table_privilege('beni_app', c.oid, 'SELECT')
          and has_table_privilege('beni_app', c.oid, 'INSERT')
          and has_table_privilege('beni_app', c.oid, 'UPDATE')
          and has_table_privilege('beni_app', c.oid, 'DELETE'))`;
    expect(faltantes).toEqual([]);
  });

  // D-77: de un aviso solo se puede marcar la lectura.
  it("en owner_notification solo puede actualizar read_at", async () => {
    const [grants] = await admin`
      select has_table_privilege('beni_app', 'owner_notification', 'SELECT') as "select",
        has_table_privilege('beni_app', 'owner_notification', 'INSERT') as "insert",
        has_table_privilege('beni_app', 'owner_notification', 'DELETE') as "delete",
        has_table_privilege('beni_app', 'owner_notification', 'UPDATE') as "update",
        has_column_privilege('beni_app', 'owner_notification', 'read_at', 'UPDATE') as read_at`;
    expect(grants).toEqual({ select: true, insert: true, delete: true, update: false, read_at: true });
    for (const column of ["business_id = gen_random_uuid()", "kind = 'negocio_reactivado'", "data = '{}'", "source_key = 'x'"]) {
      expect(await failureCode(app.unsafe(`update owner_notification set ${column}`))).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });
});
