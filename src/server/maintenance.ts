import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "./db/client";
import {
  accessRequest,
  appointment,
  appRateLimit,
  loginAttempt,
  manageToken,
  notification,
  ownerNotification,
  rateLimit,
  session,
} from "./db/schema";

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

export const RETENTION_MONTHS = 6;

/**
 * DIR-07: emails ya resueltos y pedidos de acceso descartados de más de 6 meses. Un email de un turno
 * que todavía no terminó se conserva. Los avisos al dueño se borran con el mismo plazo, leídos o no.
 * De la auditoría no se borra nada: de cada pedido que se va se quitan los datos de la persona (DIR-14).
 */
export async function purgeRetention(now = new Date()) {
  const cutoff = sql`${now.toISOString()}::timestamptz - make_interval(months => ${RETENTION_MONTHS})`;
  const notifications = await db
    .delete(notification)
    .where(
      and(
        inArray(notification.status, ["enviado", "fallido", "cancelado"]),
        lt(notification.createdAt, cutoff),
        or(
          isNull(notification.appointmentId),
          sql`exists (select 1 from ${appointment} where ${appointment.id} = ${notification.appointmentId}
                and ${appointment.endsAt} < ${now.toISOString()}::timestamptz)`,
        ),
      ),
    )
    .returning({ id: notification.id });
  const notices = await db
    .delete(ownerNotification)
    .where(lt(ownerNotification.createdAt, cutoff))
    .returning({ id: ownerNotification.id });
  // Juntos o nada: si la redacción falla, el pedido no se borra y se reintenta en la próxima pasada.
  const requests = await db.transaction(async (tx) => {
    const gone = await tx
      .delete(accessRequest)
      .where(and(eq(accessRequest.status, "descartado"), lt(accessRequest.resolvedAt, cutoff)))
      .returning({ id: accessRequest.id });
    for (const { id } of gone) await tx.execute(sql`select public.redact_access_request_audit(${id}::uuid)`);
    return gone;
  });
  return {
    notificationsDeleted: notifications.length,
    ownerNoticesDeleted: notices.length,
    accessRequestsDeleted: requests.length,
  };
}
