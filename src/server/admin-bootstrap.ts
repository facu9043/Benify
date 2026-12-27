import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { account, adminAuditLog, user } from "./db/schema";

// Sin importar el cliente de la app: el script usa la conexión de administración (beni_owner).
type Database = PostgresJsDatabase<Record<string, unknown>>;

export class AdminBootstrapError extends Error {}

export const SUPER_ADMIN_EXISTS = "Ya existe un super-admin: no se crea otro.";
export const EMAIL_TAKEN = "Ese email ya tiene una cuenta: no se le dan permisos ni se le cambia la contraseña. Usá otro.";

/** Lo que impide crearlo, antes de pedir más datos; null si se puede. */
export async function superAdminBlocker(db: Pick<Database, "select">, email?: string): Promise<string | null> {
  const [admin] = await db.select({ id: user.id }).from(user).where(eq(user.isSuperAdmin, true)).limit(1);
  if (admin) return SUPER_ADMIN_EXISTS;
  if (email === undefined) return null;
  const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  return taken ? EMAIL_TAKEN : null;
}

/** HU-INV-15: el primer super-admin. La contraseña llega ya validada y solo se guarda su hash. */
export async function createSuperAdmin(db: Database, input: { email: string; name: string; password: string }) {
  const id = randomUUID();
  const password = await hashPassword(input.password);
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('super-admin-bootstrap', 0))`);
    const blocker = await superAdminBlocker(tx, input.email);
    if (blocker) throw new AdminBootstrapError(blocker);
    await tx
      .insert(user)
      .values({ id, email: input.email, name: input.name, emailVerified: true, isSuperAdmin: true, canOwnBusiness: false });
    await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password });
    await tx.insert(adminAuditLog).values({
      actorUserId: id,
      action: "super_admin.create",
      targetTable: "user",
      targetId: id,
      after: { email: input.email, via: "script local" },
    });
  });
  return id;
}
