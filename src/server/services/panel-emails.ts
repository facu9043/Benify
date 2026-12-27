import { and, eq } from "drizzle-orm";
import type { NotificationStateDto } from "@/contracts/agenda";
import { appointmentVersion } from "@/domain/appointment-status";
import { db } from "../db/client";
import { appointment, business, notification } from "../db/schema";
import { actionNotAllowed, appointmentChanged, forbidden, notFound } from "../http/errors";
import type { BusinessRow } from "../repos/public";
import { enforceRateLimit } from "../security/rate-limit";
import { canSeeAppointment } from "@/domain/panel-permissions";
import { CLIENT_KINDS, deliverNow } from "./notification-queue";
import type { PanelContext } from "./panel-viewer";

/** Estado de los emails al cliente y reenvío (spec etapa 8, 06.5 a 06.7). */

export const RESEND_LIMIT = { max: 3, windowSeconds: 24 * 60 * 60 };

type Row = typeof notification.$inferSelect;
type Turn = typeof appointment.$inferSelect;

/** null: no se muestra (anulado porque el turno cambió, o porque ya no correspondía). */
export function notificationState(row: Row): NotificationStateDto | null {
  if (row.status === "enviado" || row.status === "pendiente") return row.status;
  if (row.status === "fallido" || row.cancelReason === "tope_destinatario") return "no_enviado";
  return null;
}

/** ¿Todavía tiene sentido? Turno en el mismo estado y horario; el recordatorio, solo antes. */
export function isResendable(row: Row, turn: Turn, shop: BusinessRow, now: Date): boolean {
  if (!CLIENT_KINDS.includes(row.kind) || !turn.clientEmail) return false;
  if (row.kind === "cancelacion") return turn.status.startsWith("cancelado_");
  if (turn.status !== "confirmado") return false;
  if (row.appointmentStartsAt && row.appointmentStartsAt.getTime() !== turn.startsAt.getTime()) return false;
  if (row.kind === "recordatorio") return turn.startsAt > now && shop.reminderEnabled;
  return true;
}

export async function resendNotification(context: PanelContext, id: string, version: string, now = new Date()) {
  const { businessId, viewer } = context;
  const queued = await db.transaction(async (tx) => {
    const find = () =>
      tx
        .select()
        .from(notification)
        .where(and(eq(notification.businessId, businessId), eq(notification.id, id)));
    const [found] = await find();
    if (!found || !found.appointmentId || !CLIENT_KINDS.includes(found.kind)) throw notFound();
    // El candado va en el turno y no en el email: la cola saltea las filas bloqueadas, y un segundo
    // toque que la tuviera tomada dejaría sin salir al primero.
    const [turn] = await tx
      .select()
      .from(appointment)
      .where(and(eq(appointment.businessId, businessId), eq(appointment.id, found.appointmentId)))
      .for("no key update");
    if (!turn) throw notFound();
    if (!canSeeAppointment(viewer, turn)) throw forbidden();
    const [row] = await find();
    if (!row) throw notFound();
    // Doble toque: quien llega segundo encuentra el email ya en camino (o enviado) y no hace nada.
    if (row.status === "pendiente" || row.status === "enviado") return false;
    if (version !== appointmentVersion(turn)) throw appointmentChanged();
    const [shop] = await tx.select().from(business).where(eq(business.id, businessId));
    if (notificationState(row) !== "no_enviado" || !isResendable(row, turn, shop!, now)) {
      throw actionNotAllowed("not_resendable");
    }
    await enforceRateLimit(`resend:${turn.id}`, RESEND_LIMIT.max, RESEND_LIMIT.windowSeconds, tx);
    await tx
      .update(notification)
      .set({
        status: "pendiente",
        attempts: 0,
        scheduledFor: now,
        nextAttemptAt: now,
        sentAt: null,
        cancelReason: null,
        lastError: null,
        toEmail: turn.clientEmail!,
      })
      .where(eq(notification.id, row.id));
    return true;
  });

  if (queued) await deliverNow([id]);
  const [after] = await db.select().from(notification).where(eq(notification.id, id));
  return { id, status: notificationState(after!) ?? ("no_enviado" as const) };
}
