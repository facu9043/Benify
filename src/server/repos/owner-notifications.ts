import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  OWNER_NOTIFICATIONS_PAGE_SIZE,
  type MarkNotificationsReadInput,
  type OwnerNotificationContent,
  type OwnerNotificationDto,
  type OwnerNotificationListDto,
  type UnreadCountDto,
} from "@/contracts/owner-notifications";
import { ADMIN_TIME_ZONE, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { ownerNotification } from "../db/schema";
import { notFound } from "../http/errors";

type Executor = Pick<typeof db, "insert">;

/** Un aviso por cambio auditado: repetirlo no suma otro (D-77). */
export async function createOwnerNotification(
  executor: Executor,
  notice: OwnerNotificationContent & { businessId: string; auditId: number },
): Promise<void> {
  const { businessId, auditId, kind, data } = notice;
  await executor
    .insert(ownerNotification)
    .values({ businessId, kind, data, sourceKey: `audit:${auditId}` })
    .onConflictDoNothing({ target: [ownerNotification.businessId, ownerNotification.sourceKey] });
}

export async function unreadCount(businessId: string): Promise<UnreadCountDto> {
  const [row] = await db
    .select({ unread: count() })
    .from(ownerNotification)
    .where(and(eq(ownerNotification.businessId, businessId), isNull(ownerNotification.readAt)));
  return { unread: row!.unread };
}

/** `data` sale armado campo por campo: lo que no está en la lista blanca no viaja (N-4). */
function contentOf(kind: string, data: unknown): OwnerNotificationContent {
  if (kind === "prueba_extendida") return { kind, data: { newEnd: String((data as { newEnd?: unknown }).newEnd) } };
  return { kind: kind as "negocio_suspendido" | "negocio_reactivado", data: {} };
}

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
    .select()
    .from(ownerNotification)
    .where(and(own, olderThanCursor))
    .orderBy(desc(ownerNotification.createdAt), desc(ownerNotification.id))
    .limit(OWNER_NOTIFICATIONS_PAGE_SIZE + 1);
  const items: OwnerNotificationDto[] = rows.slice(0, OWNER_NOTIFICATIONS_PAGE_SIZE).map((row) => ({
    id: row.id,
    ...contentOf(row.kind, row.data),
    createdAt: toZonedIso(row.createdAt, ADMIN_TIME_ZONE),
    readAt: row.readAt ? toZonedIso(row.readAt, ADMIN_TIME_ZONE) : null,
  }));
  return { items, ...(await unreadCount(businessId)), hasMore: rows.length > OWNER_NOTIFICATIONS_PAGE_SIZE };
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
