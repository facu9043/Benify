import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { membership, notification, user } from "../db/schema";

type Writer = Pick<typeof db, "insert">;
export type NewNotification = Pick<
  typeof notification.$inferInsert,
  "businessId" | "appointmentId" | "kind" | "toEmail" | "dedupeKey"
>;

export async function queueNotifications(rows: NewNotification[], executor: Writer = db) {
  if (rows.length === 0) return [];
  return executor
    .insert(notification)
    .values(rows.map((row) => ({ ...row, scheduledFor: new Date() })))
    .onConflictDoNothing()
    .returning({ id: notification.id, dedupeKey: notification.dedupeKey });
}

export async function markNotification(id: string, error: string | null) {
  await db
    .update(notification)
    .set(
      error === null
        ? { status: "enviado", sentAt: new Date(), attempts: 1 }
        : { status: "fallido", attempts: 1, lastError: error },
    )
    .where(eq(notification.id, id));
}

export async function wasConfirmationSent(businessId: string, appointmentId: string): Promise<boolean> {
  const rows = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.businessId, businessId),
        eq(notification.appointmentId, appointmentId),
        eq(notification.kind, "confirmacion"),
        eq(notification.status, "enviado"),
      ),
    );
  return rows.length > 0;
}

/** A quién avisar del lado del negocio: su email de contacto (o el del dueño) y el profesional con login. */
export async function businessRecipients(
  businessId: string,
  contactEmail: string | null,
  professionalId: string,
  executor: Pick<typeof db, "select"> = db,
): Promise<string[]> {
  const members = await executor
    .select({ role: membership.role, professionalId: membership.professionalId, email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.businessId, businessId))
    .orderBy(membership.createdAt);
  const business = contactEmail ?? members.find((m) => m.role === "dueno")?.email;
  const staff = members.filter((m) => m.role === "profesional" && m.professionalId === professionalId).map((m) => m.email);
  return [...new Set([...(business ? [business] : []), ...staff].map((email) => email.toLowerCase()))];
}
