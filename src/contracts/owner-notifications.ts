import { z } from "zod";
import type { AppointmentStatus } from "../domain/appointment-status";
import { uuidSchema } from "./common";

/** Campanita del dueño (docs/api/revision-v1-fase-1.md §A). */

export const OWNER_NOTIFICATIONS_PAGE_SIZE = 20;
export const OWNER_NOTIFICATIONS_MAX_IDS = 50;

/** Sumar un tipo = migración que amplía el CHECK de `owner_notification` y un texto en la pantalla. */
export const ownerNotificationKinds = [
  "negocio_suspendido",
  "negocio_reactivado",
  "prueba_extendida",
  "turno_reservado",
  "turno_cancelado_cliente",
  "turno_reprogramado_cliente",
  "email_no_enviado",
  "profesional_se_unio",
] as const;
export type OwnerNotificationKind = (typeof ownerNotificationKinds)[number];

/** Lista blanca de `data` por tipo: sin motivo, autor (N-4) ni datos personales del cliente (D-79). */
export type OwnerNotificationContent =
  | { kind: Exclude<OwnerNotificationKind, "prueba_extendida">; data: Record<string, never> }
  /** `trial` es false si lo extendido es un período pago y no la prueba. */
  | { kind: "prueba_extendida"; data: { newEnd: string; trial: boolean } };

/** El turno como está hoy. `clientName` es "Cliente eliminado" si se borraron sus datos. */
export interface NotificationAppointmentDto {
  id: string;
  startsAt: string;
  clientName: string;
  serviceName: string;
  professionalName: string;
  status: AppointmentStatus;
}

export type OwnerNotificationDto = OwnerNotificationContent & {
  id: string;
  createdAt: string;
  readAt: string | null;
  /** En los tipos de turno y de email; null en el resto o si el turno ya no existe. */
  appointment: NotificationAppointmentDto | null;
  /** En `profesional_se_unio`; null en el resto. */
  professional: { id: string; name: string } | null;
};

export interface OwnerNotificationListDto {
  items: OwnerNotificationDto[];
  unread: number;
  /** No leídos de cada tipo, de todo el negocio (no solo de la página). */
  unreadByKind: Record<OwnerNotificationKind, number>;
  hasMore: boolean;
}

export interface UnreadCountDto {
  unread: number;
}

export const ownerNotificationsQuery = z.strictObject({ before: uuidSchema.optional() });

export const markNotificationsReadSchema = z.union([
  z.strictObject({ ids: z.array(uuidSchema).min(1).max(OWNER_NOTIFICATIONS_MAX_IDS) }),
  z.strictObject({ all: z.literal(true) }),
]);
export type MarkNotificationsReadInput = z.output<typeof markNotificationsReadSchema>;
