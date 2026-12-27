import { and, isNotNull, lt, or, sql } from "drizzle-orm";
import { db } from "./db/client";
import { appRateLimit, loginAttempt, manageToken, rateLimit, session } from "./db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_METADATA_DAYS = 30;

/** RNF-SEG-13: IP y user-agent no se conservan más de 30 días; las sesiones vencidas se borran. */
export async function purgeSessionMetadata(now = new Date()) {
  const cutoff = new Date(now.getTime() - SESSION_METADATA_DAYS * DAY_MS);
  const deleted = await db.delete(session).where(lt(session.expiresAt, now)).returning({ id: session.id });
  const cleared = await db
    .update(session)
    // updatedAt se conserva: limpiar metadatos no es actividad de la sesión.
    .set({ ipAddress: null, userAgent: null, updatedAt: sql`${session.updatedAt}` })
    .where(and(lt(session.createdAt, cutoff), or(isNotNull(session.ipAddress), isNotNull(session.userAgent))))
    .returning({ id: session.id });
  return { sessionsDeleted: deleted.length, sessionsCleared: cleared.length };
}

/** Los contadores llevan la IP o el hash del email: no tienen motivo para quedar más de un día. */
export async function purgeRateLimits(now = new Date()) {
  const cutoff = new Date(now.getTime() - DAY_MS);
  await db.delete(rateLimit).where(lt(rateLimit.lastRequest, cutoff.getTime()));
  await db.delete(appRateLimit).where(lt(appRateLimit.windowStart, cutoff));
  await db.delete(loginAttempt).where(lt(loginAttempt.windowStart, cutoff));
}

export const EXPIRED_TOKEN_DAYS = 30;

/** I19: los links vencidos hace más de 30 días ya no sirven ni para auditar. */
export async function purgeManageTokens(now = new Date()) {
  const cutoff = new Date(now.getTime() - EXPIRED_TOKEN_DAYS * DAY_MS);
  const deleted = await db.delete(manageToken).where(lt(manageToken.expiresAt, cutoff)).returning({ id: manageToken.id });
  return { manageTokensDeleted: deleted.length };
}
