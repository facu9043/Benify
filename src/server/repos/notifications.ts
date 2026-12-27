import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/client";
import { membership, notification, user } from "../db/schema";

type Writer = Pick<typeof db, "insert">;
export type NotificationKind = (typeof notification.$inferSelect)["kind"];
export type NewNotification = Pick<
  typeof notification.$inferInsert,
  "businessId" | "appointmentId" | "kind" | "toEmail" | "dedupeKey" | "appointmentChangeId" | "appointmentStartsAt"
> & {
  /** Cuándo hay que enviarlo; por defecto, ya. */
  scheduledFor?: Date;
};

export async function queueNotifications(rows: NewNotification[], executor: Writer = db) {
  if (rows.length === 0) return [];
  const now = new Date();
  return executor
    .insert(notification)
    .values(rows.map((row) => ({ ...row, scheduledFor: row.scheduledFor ?? now, nextAttemptAt: row.scheduledFor ?? now })))
    .onConflictDoNothing()
    .returning({ id: notification.id, kind: notification.kind });
}

/** Anula lo que todavía no salió (p. ej. los recordatorios de un turno que cambió). */
export async function cancelPendingNotifications(
  businessId: string,
  appointmentId: string,
  kinds: NotificationKind[],
  executor: Pick<typeof db, "update"> = db,
) {
  await executor
    .update(notification)
    .set({ status: "cancelado", cancelReason: "turno_cambiado", nextAttemptAt: null })
    .where(
      and(
        eq(notification.businessId, businessId),
        eq(notification.appointmentId, appointmentId),
        eq(notification.status, "pendiente"),
        inArray(notification.kind, kinds),
      ),
    );
}

/** ¿Salió el email al cliente con el link? Con `startsAt`, solo el de ese horario. */
export async function wasClientEmailSent(businessId: string, appointmentId: string, startsAt?: Date): Promise<boolean> {
  const rows = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.businessId, businessId),
        eq(notification.appointmentId, appointmentId),
        inArray(notification.kind, ["confirmacion", "reprogramacion"]),
        eq(notification.status, "enviado"),
        startsAt ? eq(notification.appointmentStartsAt, startsAt) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** A quién avisar del lado del negocio: su email de contacto (o el del dueño) y el profesional con login. */
export async function businessRecipients(
  businessId: string,
  contactEmail: string | null,
  professionalIds: string | string[],
  executor: Pick<typeof db, "select"> = db,
): Promise<string[]> {
  const members = await executor
    .select({ role: membership.role, professionalId: membership.professionalId, email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.businessId, businessId))
    .orderBy(membership.createdAt);
  const business = contactEmail ?? members.find((m) => m.role === "dueno")?.email;
  const ids = [professionalIds].flat();
  const staff = members
    .filter((m) => m.role === "profesional" && m.professionalId !== null && ids.includes(m.professionalId))
    .map((m) => m.email);
  return [...new Set([...(business ? [business] : []), ...staff].map((email) => email.toLowerCase()))];
}
