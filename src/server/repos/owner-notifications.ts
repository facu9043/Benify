import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  OWNER_NOTIFICATIONS_PAGE_SIZE,
  ownerNotificationKinds,
  type MarkNotificationsReadInput,
  type OwnerNotificationContent,
  type OwnerNotificationDto,
  type OwnerNotificationKind,
  type OwnerNotificationListDto,
  type UnreadCountDto,
} from "@/contracts/owner-notifications";
import { ADMIN_TIME_ZONE, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, ownerNotification, professional, service } from "../db/schema";
import { notFound } from "../http/errors";
import { describeError } from "../log";

type Executor = Pick<typeof db, "insert">;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type NewOwnerNotice = OwnerNotificationContent & {
  businessId: string;
  sourceKey: string;
  appointmentId?: string;
  professionalId?: string;
};

/** Identidad de cada hecho: repetirlo (reintento, cron, doble toque) no suma otro aviso. */
export const noticeKey = {
  audit: (auditId: number) => `audit:${auditId}`,
  booked: (appointmentId: string) => `appt:${appointmentId}:creado`,
  cancelled: (appointmentId: string) => `appt:${appointmentId}:cancelado`,
  // Por cambio y no por versión del turno: volver a un horario anterior repetiría la versión y se perdería el aviso.
  rescheduled: (appointmentId: string, changeId: string) => `appt:${appointmentId}:reprog:${changeId}`,
  emailFailed: (notificationId: string) => `notif:${notificationId}:fallido`,
  joined: (membershipId: string) => `prof:${membershipId}:alta`,
};

/** Estricto: si falla, falla la transacción que lo llama (acciones del super-admin, §A). */
export async function createOwnerNotification(executor: Executor, notice: NewOwnerNotice): Promise<void> {
  await executor
    .insert(ownerNotification)
    .values(notice)
    .onConflictDoNothing({ target: [ownerNotification.businessId, ownerNotification.sourceKey] });
}

/**
 * D-79: para los hechos del negocio (reservas, cancelaciones, emails, altas). El aviso va en un
 * SAVEPOINT de la misma transacción: si falla se registra y el hecho se guarda igual.
 */
export async function notifyOwner(tx: Transaction, notice: NewOwnerNotice): Promise<void> {
  try {
    await tx.transaction((savepoint) => createOwnerNotification(savepoint, notice));
  } catch (error) {
    console.error(`[avisos] no se pudo crear (${notice.kind}) | ${describeError(error)}`);
  }
}

export async function unreadCount(businessId: string): Promise<UnreadCountDto> {
  const [row] = await db
    .select({ unread: count() })
    .from(ownerNotification)
    .where(and(eq(ownerNotification.businessId, businessId), isNull(ownerNotification.readAt)));
  return { unread: row!.unread };
}

async function unreadTotals(businessId: string) {
  const rows = await db
    .select({ kind: ownerNotification.kind, total: count() })
    .from(ownerNotification)
    .where(and(eq(ownerNotification.businessId, businessId), isNull(ownerNotification.readAt)))
    .groupBy(ownerNotification.kind);
  const unreadByKind = Object.fromEntries(ownerNotificationKinds.map((kind) => [kind, 0])) as Record<
    OwnerNotificationKind,
    number
  >;
  for (const row of rows) unreadByKind[row.kind as OwnerNotificationKind] = row.total;
  return { unread: rows.reduce((sum, row) => sum + row.total, 0), unreadByKind };
}

/** `data` sale armado campo por campo: lo que no está en la lista blanca no viaja (N-4). */
function contentOf(kind: OwnerNotificationKind, data: unknown): OwnerNotificationContent {
  if (kind !== "prueba_extendida") return { kind, data: {} };
  const { newEnd, trial } = data as { newEnd?: unknown; trial?: unknown };
  return { kind, data: { newEnd: String(newEnd), trial: trial !== false } };
}

const joined = alias(professional, "joined");

/** Lo más nuevo primero, de a 20. `before` es el id del último que ya se tiene. */
export async function listOwnerNotifications(businessId: string, before?: string): Promise<OwnerNotificationListDto> {
  const own = eq(ownerNotification.businessId, businessId);
  if (before) {
    const [cursor] = await db
      .select({ id: ownerNotification.id })
      .from(ownerNotification)
      .where(and(own, eq(ownerNotification.id, before)));
    if (!cursor) throw notFound();
  }
  // La comparación se hace en la base: en JS se perderían los microsegundos de la fecha.
  const olderThanCursor = before
    ? sql`(${ownerNotification.createdAt}, ${ownerNotification.id}) < (
        select c.created_at, c.id from owner_notification c where c.id = ${before}::uuid)`
    : undefined;
  const rows = await db
    .select({
      notice: ownerNotification,
      turn: {
        id: appointment.id,
        startsAt: appointment.startsAt,
        clientName: appointment.clientName,
        status: appointment.status,
      },
      serviceName: service.name,
      professionalName: professional.displayName,
      member: { id: joined.id, name: joined.displayName },
    })
    .from(ownerNotification)
    .leftJoin(
      appointment,
      and(eq(appointment.businessId, ownerNotification.businessId), eq(appointment.id, ownerNotification.appointmentId)),
    )
    .leftJoin(service, eq(service.id, appointment.serviceId))
    .leftJoin(professional, eq(professional.id, appointment.professionalId))
    .leftJoin(
      joined,
      and(eq(joined.businessId, ownerNotification.businessId), eq(joined.id, ownerNotification.professionalId)),
    )
    .where(and(own, olderThanCursor))
    .orderBy(desc(ownerNotification.createdAt), desc(ownerNotification.id))
    .limit(OWNER_NOTIFICATIONS_PAGE_SIZE + 1);
  const zoned = (date: Date) => toZonedIso(date, ADMIN_TIME_ZONE);
  const items: OwnerNotificationDto[] = rows
    .slice(0, OWNER_NOTIFICATIONS_PAGE_SIZE)
    .map(({ notice, turn, serviceName, professionalName, member }) => ({
      id: notice.id,
      ...contentOf(notice.kind as OwnerNotificationKind, notice.data),
      createdAt: zoned(notice.createdAt),
      readAt: notice.readAt ? zoned(notice.readAt) : null,
      appointment: turn
        ? { ...turn, startsAt: zoned(turn.startsAt), serviceName: serviceName!, professionalName: professionalName! }
        : null,
      professional: member,
    }));
  return { items, ...(await unreadTotals(businessId)), hasMore: rows.length > OWNER_NOTIFICATIONS_PAGE_SIZE };
}

/** Ids de otro negocio o que no existen no cambian nada ni dan error. Repetirlo conserva la primera fecha. */
export async function markOwnerNotificationsRead(
  businessId: string,
  input: MarkNotificationsReadInput,
): Promise<UnreadCountDto> {
  await db
    .update(ownerNotification)
    .set({ readAt: sql`now()` })
    .where(
      and(
        eq(ownerNotification.businessId, businessId),
        isNull(ownerNotification.readAt),
        "ids" in input ? inArray(ownerNotification.id, input.ids) : undefined,
      ),
    );
  return unreadCount(businessId);
}
