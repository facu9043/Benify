import { createHmac } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "../db/client";
import { loginAttempt } from "../db/schema";

export const MAX_FAILURES = 10;
export const LOCK_SECONDS = 15 * 60;

/** HMAC con el secreto del servidor: con la base sola no se puede probar un diccionario de emails. */
function keyFor(email: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Falta BETTER_AUTH_SECRET (ver .env.example)");
  return createHmac("sha256", secret).update(`login-attempt:${email.toLowerCase()}`).digest("hex");
}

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
        notifiedAt: sql`case when ${reset} then null else ${t.notifiedAt} end`,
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

/** true una sola vez por bloqueo: es quien tiene que avisarle al dueño de la cuenta. */
export async function claimLockNotification(email: string): Promise<boolean> {
  const rows = await db
    .update(loginAttempt)
    .set({ notifiedAt: sql`now()` })
    .where(
      and(
        eq(loginAttempt.key, keyFor(email)),
        gt(loginAttempt.lockedUntil, sql`now()`),
        isNull(loginAttempt.notifiedAt),
      ),
    )
    .returning({ key: loginAttempt.key });
  return rows.length > 0;
}

export async function clearLoginFailures(email: string): Promise<void> {
  await db.delete(loginAttempt).where(eq(loginAttempt.key, keyFor(email)));
}
