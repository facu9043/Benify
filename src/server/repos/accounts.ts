import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { membership, user } from "../db/schema";

type Executor = Pick<typeof db, "select">;

/** Better Auth guarda el email en minúsculas; acá llega ya normalizado. */
export async function findAccount(email: string, executor: Executor = db) {
  const [row] = await executor
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  return row ?? null;
}

/** "Ya es dueña" = tiene al menos un negocio como dueño (CA-02.5, CA-06.4). */
export async function ownsABusiness(email: string, executor: Executor = db): Promise<boolean> {
  const rows = await executor
    .select({ id: membership.id })
    .from(user)
    .innerJoin(membership, and(eq(membership.userId, user.id), eq(membership.role, "dueno")))
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  return rows.length > 0;
}
