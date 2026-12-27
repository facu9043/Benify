import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditQuery } from "@/contracts/admin";
import { discardAccessRequest } from "@/server/repos/access-requests";
import { listAudit } from "@/server/repos/admin-audit";
import { purgeRetention } from "@/server/maintenance";
import { failureCode, openSql, type Sql } from "../db/helpers";
import { urlAs } from "../db/roles-url";
import { createAccount } from "../e2e/support/owners";
import { newEmail, PASSWORD } from "./helpers";

/** DIR-14 / D-78: al borrar un pedido descartado, su auditoría queda sin los datos de la persona. */

const NOW = new Date("2027-07-15T12:00:00-03:00");
const OLD = new Date("2027-01-14T12:00:00-03:00"); // 6 meses y 1 día
const RECENT = new Date("2027-01-16T12:00:00-03:00"); // 6 meses menos 1 día
const DENIED = "42501";
const APPEND_ONLY = "23001";

let sql: Sql;
let owned: Sql;
let app: Sql;
let adminId: string;

const connect = (user: "beni_owner" | "beni_app") =>
  postgres(urlAs(process.env.TEST_DATABASE_URL!, user), { max: 1, onnotice: () => {} });

beforeAll(async () => {
  sql = openSql(3);
  owned = connect("beni_owner");
  app = connect("beni_app");
  adminId = await createAccount(sql, { email: newEmail(), password: PASSWORD });
});
afterAll(async () => {
  await app.end();
  await owned.end();
  await sql.end();
});

interface Person {
  id: string;
  email: string;
  name: string;
  businessName: string;
  reason: string;
}

/** Pedido resuelto en `resolvedAt`, con la auditoría que deja la app. */
async function request(status: "descartado" | "invitado" | "nuevo", resolvedAt: Date): Promise<Person> {
  const tag = randomUUID();
  const person = { email: newEmail(), name: `Nombre ${tag}`, businessName: `Local ${tag}`, reason: `Motivo sobre ${tag}` };
  const [row] = await sql<{ id: string }[]>`
    insert into access_request (name, email, business_name, category)
    values (${person.name}, ${person.email}, ${person.businessName}, 'barberia') returning id`;
  const id = row!.id;
  if (status === "descartado") {
    await discardAccessRequest(id, person.reason, { userId: adminId, ip: "203.0.113.7" });
    await sql`update access_request set resolved_at = ${resolvedAt} where id = ${id}`;
  } else {
    await sql`insert into admin_audit_log (actor_user_id, action, target_table, target_id, before, after)
      values (${adminId}, 'access_request.invite', 'access_request', ${id},
        ${sql.json({ email: person.email, status: "nuevo" })}, ${sql.json({ email: person.email, status })})`;
    if (status === "invitado") await sql`update access_request set status = 'invitado', resolved_at = ${resolvedAt} where id = ${id}`;
  }
  return { id, ...person };
}

const auditOf = (id: string) =>
  sql`select * from admin_audit_log where target_table = 'access_request' and target_id = ${id} order by id`;
const exists = async (id: string) => (await sql`select 1 from access_request where id = ${id}`).length === 1;

describe("mantenimiento", () => {
  it("redacta solo lo que borra y conserva quién, qué y cuándo", async () => {
    const gone = await request("descartado", OLD);
    const kept = [await request("descartado", RECENT), await request("invitado", OLD), await request("nuevo", OLD)];
    const before = (await auditOf(gone.id))[0]!;
    const keptBefore = await Promise.all(kept.map((p) => auditOf(p.id)));
    const total = async () => (await sql`select count(*)::int as n from admin_audit_log`)[0]!.n;
    const count = await total();

    await purgeRetention(NOW);

    expect(await exists(gone.id)).toBe(false);
    const [after] = await auditOf(gone.id);
    expect(after).toEqual({
      ...before,
      before: { email: null, status: "nuevo", redacted: true },
      after: { email: null, status: "descartado", reason: null, redacted: true },
    });
    const everything = JSON.stringify(await sql`select * from admin_audit_log`);
    for (const secret of [gone.email, gone.name, gone.businessName, gone.reason]) expect(everything).not.toContain(secret);
    for (const [index, person] of kept.entries()) {
      expect(await exists(person.id)).toBe(true);
      expect(await auditOf(person.id)).toEqual(keptBefore[index]);
    }
    expect(await total()).toBe(count);

    // Repetirlo no cambia nada.
    await purgeRetention(NOW);
    expect(await auditOf(gone.id)).toEqual([after]);
  });

  it("la API de auditoría marca el registro como redactado", async () => {
    const gone = await request("descartado", OLD);
    const kept = await request("descartado", RECENT);
    await purgeRetention(NOW);
    const list = await listAudit(auditQuery.parse({ type: "invitaciones" }));
    const [goneId, keptId] = [(await auditOf(gone.id))[0]!.id, (await auditOf(kept.id))[0]!.id];
    const item = (id: string) => list.items.find((i) => i.id === Number(id))!;
    expect(item(goneId)).toMatchObject({
      redacted: true,
      action: "access_request.discard",
      before: { status: "nuevo" },
      after: { status: "descartado" },
      reason: null,
      target: null,
    });
    expect(item(goneId).actor).not.toBeNull();
    expect(item(keptId)).toMatchObject({ target: kept.email, reason: kept.reason });
    expect(item(keptId)).not.toHaveProperty("redacted");
  });

  it("si la redacción falla, el pedido no se borra", async () => {
    const person = await request("descartado", OLD);
    const before = await auditOf(person.id);
    await owned.unsafe(`create function falla_redaccion() returns trigger language plpgsql as
      $$ begin raise exception 'falla de prueba'; end $$`);
    await owned.unsafe(`create trigger falla_redaccion before update on admin_audit_log for each row
      when (old.target_id = '${person.id}') execute function falla_redaccion()`);
    try {
      await expect(purgeRetention(NOW)).rejects.toThrow();
      expect(await exists(person.id)).toBe(true);
      expect(await auditOf(person.id)).toEqual(before);
    } finally {
      await owned.unsafe("drop trigger falla_redaccion on admin_audit_log");
      await owned.unsafe("drop function falla_redaccion()");
    }
    await purgeRetention(NOW);
    expect(await exists(person.id)).toBe(false);
  });
});

describe("la excepción no se puede usar para otra cosa", () => {
  /** Ejecuta `statement` con la marca puesta, en una transacción que siempre se deshace. */
  async function flagged(conn: Sql, statement: string): Promise<string | undefined> {
    return failureCode(
      conn.begin(async (tx) => {
        await tx`select set_config('beni.audit_redaction', 'on', true)`;
        await tx.unsafe(statement);
        throw Object.assign(new Error("pasó"), { code: "PASO" });
      }),
    );
  }
  const exact = (id: string) => `update admin_audit_log set before = admin_audit_log_redacted(before),
    after = admin_audit_log_redacted(after) where target_id = '${id}'`;

  it("beni_app no puede tocar la auditoría ni con la marca puesta", async () => {
    const person = await request("descartado", OLD);
    const before = await auditOf(person.id);
    expect(await failureCode(app.unsafe(exact(person.id)))).toBe(DENIED);
    expect(await flagged(app, exact(person.id))).toBe(DENIED);
    expect(await flagged(app, "delete from admin_audit_log")).toBe(DENIED);
    expect(await flagged(app, "truncate admin_audit_log")).toBe(DENIED);
    for (const statement of [
      "alter function redact_access_request_audit(uuid) security invoker",
      "create or replace function admin_audit_log_redacted(snapshot jsonb) returns jsonb language sql as 'select snapshot'",
      "create function public.intrusa() returns int language sql as 'select 1'",
      "alter table admin_audit_log disable trigger all",
    ]) {
      expect(await failureCode(app.unsafe(statement)), statement).toBe(DENIED);
    }
    expect(await auditOf(person.id)).toEqual(before);
  });

  it("con la marca, el trigger deja pasar solo la redacción exacta de un pedido de acceso", async () => {
    const person = await request("descartado", OLD);
    const where = `where target_id = '${person.id}'`;
    const redacted = "admin_audit_log_redacted(before)";
    const cases = [
      `update admin_audit_log set before = ${redacted}, action = 'otra' ${where}`,
      `update admin_audit_log set before = ${redacted}, actor_user_id = 'otro' ${where}`,
      `update admin_audit_log set before = ${redacted}, ip = null ${where}`,
      `update admin_audit_log set before = ${redacted}, created_at = now() ${where}`,
      `update admin_audit_log set before = ${redacted}, target_table = 'subscription' ${where}`,
      `update admin_audit_log set before = '{"redacted": true, "email": "otro@example.com"}' ${where}`,
      `update admin_audit_log set before = '{"redacted": true}' ${where}`,
      `update admin_audit_log set before = null, after = null ${where}`,
      `update admin_audit_log set action = action ${where}`,
      `delete from admin_audit_log ${where}`,
      "truncate admin_audit_log",
    ];
    for (const statement of cases) expect(await flagged(owned, statement), statement).toBe(APPEND_ONLY);
    // Sin la marca, ni el dueño del esquema puede.
    expect(await failureCode(owned.unsafe(exact(person.id)))).toBe(APPEND_ONLY);
    // Control: la redacción exacta con la marca es lo único que pasa.
    expect(await flagged(owned, exact(person.id))).toBe("PASO");
  });

  it("con la marca, otra tabla destino no se puede redactar", async () => {
    const [row] = await owned<{ id: string }[]>`
      insert into admin_audit_log (actor_user_id, action, target_table, target_id, before, after)
      values ('x', 'owner_invitation.create', 'owner_invitation', ${randomUUID()}, null, ${owned.json({ email: "a@example.com" })})
      returning id`;
    expect(await flagged(owned, `update admin_audit_log set after = admin_audit_log_redacted(after) where id = ${row!.id}`)).toBe(
      APPEND_ONLY,
    );
  });

  it("la función no redacta un pedido que todavía existe", async () => {
    const person = await request("descartado", OLD);
    const before = await auditOf(person.id);
    const [result] = await app`select redact_access_request_audit(${person.id}::uuid) as n`;
    expect(result!.n).toBe(0);
    expect(await auditOf(person.id)).toEqual(before);
  });

  it("la marca no queda puesta después de llamar a la función", async () => {
    const person = await request("descartado", OLD);
    await sql`delete from access_request where id = ${person.id}`;
    await app.begin(async (tx) => {
      const [result] = await tx`select redact_access_request_audit(${person.id}::uuid) as n`;
      expect(result!.n).toBe(1);
      const [flag] = await tx`select current_setting('beni.audit_redaction') as value`;
      expect(flag!.value).toBe("off");
    });
  });

  it("tablas temporales con el mismo nombre no la desvían", async () => {
    const person = await request("descartado", OLD);
    await sql`delete from access_request where id = ${person.id}`;
    const session = connect("beni_app");
    try {
      await session.unsafe("create temp table admin_audit_log (like public.admin_audit_log)");
      await session.unsafe("create temp table access_request (like public.access_request)");
      const [result] = await session`select public.redact_access_request_audit(${person.id}::uuid) as n`;
      expect(result!.n).toBe(1);
    } finally {
      await session.end();
    }
    expect((await auditOf(person.id))[0]!.after.redacted).toBe(true);
  });

  it("es SECURITY DEFINER del dueño del esquema, con search_path fijo y sin permiso público", async () => {
    const [fn] = await sql`
      select prosecdef, pg_get_userbyid(proowner) as owner, proconfig,
        has_function_privilege('public', oid, 'EXECUTE') as public,
        has_function_privilege('beni_app', oid, 'EXECUTE') as app
      from pg_proc where proname = 'redact_access_request_audit'`;
    expect(fn).toEqual({
      prosecdef: true,
      owner: "beni_owner",
      proconfig: ["search_path=pg_catalog, public, pg_temp"],
      public: false,
      app: true,
    });
  });
});
