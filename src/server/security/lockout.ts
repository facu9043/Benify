import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "../db/client";
import { loginAttempt } from "../db/schema";

export const MAX_FAILURES = 10;
export const LOCK_SECONDS = 15 * 60;

const keyFor = (email: string) => createHash("sha256").update(email.toLowerCase()).digest("hex");

/**
 * Cuenta el intento ANTES de verificar la contraseña, para que pedidos en paralelo no pasen
 * todos juntos; si la contraseña resulta correcta se borra con clearLoginFailures().
 * No depende de que la cuenta exista.
 */
export async function reserveLoginAttempt(email: string): Promise<{ allowed: boolean; retryAfter: number }> {
  const t = loginAttempt;
  const interval = sql`make_interval(secs => ${LOCK_SECONDS})`;
  const reset = sql`(${t.lockedUntil} <= now() or (${t.lockedUntil} is null and ${t.windowStart} <= now() - ${interval}))`;
  const [row] = await db
    .insert(t)
    .values({ key: keyFor(email), count: 1, windowStart: sql`now()` })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        count: sql`case when ${reset} then 1 else ${t.count} + 1 end`,
        windowStart: sql`case when ${reset} then now() else ${t.windowStart} end`,
        lockedUntil: sql`case
          when ${reset} then null
          else coalesce(${t.lockedUntil}, case when ${t.count} + 1 >= ${MAX_FAILURES} then now() + ${interval} end)
        end`,
      },
    })
    .returning();
  const retryAfter = row!.lockedUntil ? Math.ceil((row!.lockedUntil.getTime() - Date.now()) / 1000) : LOCK_SECONDS;
  return { allowed: row!.count <= MAX_FAILURES, retryAfter: Math.max(1, retryAfter) };
}

export async function clearLoginFailures(email: string): Promise<void> {
  await db.delete(loginAttempt).where(eq(loginAttempt.key, keyFor(email)));
}
