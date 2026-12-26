import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client";
import { appointment, business, manageToken } from "../db/schema";
import { actionNotAllowed, invalidLink, notFound } from "../http/errors";
import { businessRecipients, cancelPendingNotifications, queueNotifications, type NewNotification } from "../repos/notifications";
import { deliverNow } from "./notification-queue";

export interface CancelOptions {
  now?: Date;
  /** Link con el que se pide: se vuelve a comprobar con el turno bloqueado. */
  tokenId?: string;
}

/**
 * Única cancelación de un turno (contrato §5). La usa el link de gestión (`cliente`) y la usará el
 * panel (`negocio`), que no tiene plazo y no se avisa a sí mismo. Cancelar dos veces no hace nada.
 * `businessId` sale de la sesión o del link, nunca del cuerpo del pedido. La ruta que la llame tiene
 * que invalidar la página pública (lo exige `public-cache.test.ts`).
 */
export async function cancelAppointment(
  businessId: string,
  appointmentId: string,
  by: "cliente" | "negocio",
  reason: string | null,
  options: CancelOptions = {},
): Promise<{ changed: boolean }> {
  const now = options.now ?? new Date();
  const status = by === "cliente" ? ("cancelado_por_cliente" as const) : ("cancelado_por_negocio" as const);

  const queued = await db.transaction(async (tx) => {
    const [turn] = await tx
      .select()
      .from(appointment)
      .where(and(eq(appointment.businessId, businessId), eq(appointment.id, appointmentId)))
      .for("update");
    if (!turn) throw notFound();
    if (options.tokenId) {
      const [alive] = await tx
        .select({ id: manageToken.id })
        .from(manageToken)
        .where(and(eq(manageToken.id, options.tokenId), isNull(manageToken.revokedAt)));
      if (!alive) throw invalidLink();
    }
    if (turn.status === status) return null;
    if (turn.status === "cancelado_por_cliente" || turn.status === "cancelado_por_negocio") {
      throw actionNotAllowed("cancelled");
    }
    if (turn.status !== "confirmado" || turn.endsAt <= now) throw actionNotAllowed("finished");
    const [shop] = await tx.select().from(business).where(eq(business.id, businessId));
    if (by === "cliente" && now.getTime() >= turn.startsAt.getTime() - shop!.cancelLimitHours * 60 * 60_000) {
      throw actionNotAllowed("deadline_passed");
    }

    await tx
      .update(appointment)
      .set({ status, cancelledAt: now, cancelledBy: by, cancelReason: reason, updatedAt: now })
      .where(eq(appointment.id, turn.id));
    await cancelPendingNotifications(
      businessId,
      turn.id,
      ["confirmacion", "recordatorio", "reprogramacion", "aviso_negocio_nueva"],
      tx,
    );

    const base = { businessId, appointmentId: turn.id };
    const rows: NewNotification[] = [];
    if (turn.clientEmail) {
      rows.push({ ...base, kind: "cancelacion", toEmail: turn.clientEmail, dedupeKey: `cancelacion:${turn.id}` });
    }
    if (by === "cliente") {
      const recipients = await businessRecipients(businessId, shop!.contactEmail, turn.professionalId, tx);
      rows.push(
        ...recipients.map((toEmail, index) => ({
          ...base,
          kind: "aviso_negocio_cancelacion" as const,
          toEmail,
          dedupeKey: `aviso_negocio_cancelacion:${turn.id}:${index}`,
        })),
      );
    }
    return queueNotifications(rows, tx);
  });

  if (queued === null) return { changed: false };
  await deliverNow(queued.map((row) => row.id));
  return { changed: true };
}
