import { sql } from "drizzle-orm";
import { db } from "../db/client";
import { appRateLimit } from "../db/schema";
import { rateLimited } from "../http/errors";

/** Ventana fija, atómica en la base (vale con varias instancias de la app). */
export async function enforceRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
  /** Dentro de una transacción, para no pedir otra conexión. */
  executor: Pick<typeof db, "insert"> = db,
): Promise<void> {
  const expired = sql`${appRateLimit.windowStart} <= now() - make_interval(secs => ${windowSeconds})`;
  const [row] = await executor
    .insert(appRateLimit)
    .values({ key, count: 1, windowStart: sql`now()` })
    .onConflictDoUpdate({
      target: appRateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${appRateLimit.count} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${appRateLimit.windowStart} end`,
      },
    })
    .returning();
  if (row!.count > max) {
    throw rateLimited(Math.max(1, Math.ceil((row!.windowStart.getTime() + windowSeconds * 1000 - Date.now()) / 1000)));
  }
}
