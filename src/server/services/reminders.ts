import type { NewNotification } from "../repos/notifications";

/**
 * HU-EML-02: el recordatorio se agenda al confirmar o reprogramar, solo si está activo, hay email y
 * todavía falta más que la antelación. Cambiar las horas del negocio no mueve los ya agendados.
 */
export function reminderRow(
  business: { reminderEnabled: boolean; reminderHoursBefore: number },
  turn: { id: string; businessId: string; startsAt: Date; clientEmail: string | null },
  changeId: string | null,
  now: Date,
): NewNotification | null {
  if (!business.reminderEnabled || !turn.clientEmail) return null;
  const scheduledFor = new Date(turn.startsAt.getTime() - business.reminderHoursBefore * 60 * 60_000);
  if (scheduledFor <= now) return null;
  return {
    businessId: turn.businessId,
    appointmentId: turn.id,
    kind: "recordatorio",
    toEmail: turn.clientEmail,
    dedupeKey: `recordatorio:${turn.id}:${changeId ?? "alta"}`,
    appointmentChangeId: changeId,
    appointmentStartsAt: turn.startsAt,
    scheduledFor,
  };
}
