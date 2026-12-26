import { rm } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://beni_app:beni_app_dev_only@localhost:5433/beni_qa";

export const openSql = () => postgres(DATABASE_URL, { max: 2, onnotice: () => {} });

export type Sql = ReturnType<typeof openSql>;

export class Tracker {
  readonly userIds: string[] = [];
  readonly businessIds: string[] = [];
  readonly files: string[] = [];

  /** Borra solo lo registrado acá, siempre por id. */
  async cleanup(sql: Sql): Promise<{ users: number; businesses: number }> {
    if (this.userIds.length > 0) await sql`delete from session where user_id in ${sql(this.userIds)}`;
    if (this.businessIds.length > 0) {
      const tables = await sql<{ table_name: string }[]>`
        select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'business_id'
          and table_name not in ('business', 'admin_audit_log')`;
      let pending = tables.map((t) => t.table_name);
      for (let pass = 0; pass < 6 && pending.length > 0; pass += 1) {
        const next: string[] = [];
        for (const table of pending) {
          try {
            await sql.unsafe(`delete from "${table}" where business_id = any($1::uuid[])`, [this.businessIds]);
          } catch {
            next.push(table);
          }
        }
        pending = next;
      }
      if (pending.length > 0) throw new Error(`No se pudo limpiar: ${pending.join(", ")}`);
      await sql`delete from business where id in ${sql(this.businessIds)}`;
      for (const id of this.businessIds) {
        await rm(path.join(process.cwd(), ".data", "uploads", id), { recursive: true, force: true });
      }
    }
    if (this.userIds.length > 0) {
      await sql`delete from account where user_id in ${sql(this.userIds)}`;
      await sql`delete from "user" where id in ${sql(this.userIds)}`;
    }
    for (const file of this.files) await rm(file, { force: true });
    const [{ users }] = this.userIds.length
      ? await sql<{ users: number }[]>`select count(*)::int as users from "user" where id in ${sql(this.userIds)}`
      : [{ users: 0 }];
    const [{ businesses }] = this.businessIds.length
      ? await sql<{ businesses: number }[]>`select count(*)::int as businesses from business where id in ${sql(this.businessIds)}`
      : [{ businesses: 0 }];
    return { users, businesses };
  }
}
