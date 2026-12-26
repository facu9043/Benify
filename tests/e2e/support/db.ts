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
  /** Emails de pedidos de acceso o invitaciones de dueño creados sin cuenta. */
  readonly emails: string[] = [];

  /** Borra solo lo registrado acá, siempre por id. */
  async cleanup(sql: Sql): Promise<{ users: number; businesses: number }> {
    await this.cleanupOwnerAccess(sql);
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

  /** Pedidos de acceso e invitaciones de dueño de estos usuarios y emails, borrados por id. */
  private async cleanupOwnerAccess(sql: Sql): Promise<void> {
    const emails = this.emails.map((email) => email.toLowerCase());
    if (this.userIds.length > 0) {
      const rows = await sql<{ email: string }[]>`select email from "user" where id in ${sql(this.userIds)}`;
      emails.push(...rows.map((r) => r.email));
    }
    if (this.userIds.length === 0 && emails.length === 0) return;
    const users = this.userIds.length > 0 ? this.userIds : [""];
    const mails = emails.length > 0 ? emails : [""];
    const requests = await sql<{ id: string }[]>`
      select id from access_request where email in ${sql(mails)} or resolved_by in ${sql(users)}`;
    if (requests.length > 0) await sql`delete from access_request where id in ${sql(requests.map((r) => r.id))}`;
    const invitations = await sql<{ id: string }[]>`
      select id from owner_invitation
      where email in ${sql(mails)} or created_by in ${sql(users)} or accepted_user_id in ${sql(users)}`;
    if (invitations.length > 0) await sql`delete from owner_invitation where id in ${sql(invitations.map((r) => r.id))}`;
  }
}
