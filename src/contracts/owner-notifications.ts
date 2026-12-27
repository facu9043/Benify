import { z } from "zod";
import { uuidSchema } from "./common";

/** Campanita del dueño (docs/api/revision-v1-fase-1.md §A). */

export const OWNER_NOTIFICATIONS_PAGE_SIZE = 20;
export const OWNER_NOTIFICATIONS_MAX_IDS = 50;

/** Sumar un tipo = migración que amplía el CHECK de `owner_notification` y un texto en la pantalla. */
export const ownerNotificationKinds = ["negocio_suspendido", "negocio_reactivado", "prueba_extendida"] as const;
export type OwnerNotificationKind = (typeof ownerNotificationKinds)[number];

/** Lista blanca de `data` por tipo: nunca el motivo ni quién hizo el cambio (N-4). */
export type OwnerNotificationContent =
  | { kind: "negocio_suspendido" | "negocio_reactivado"; data: Record<string, never> }
  | { kind: "prueba_extendida"; data: { newEnd: string } };

export type OwnerNotificationDto = OwnerNotificationContent & {
  id: string;
  createdAt: string;
  readAt: string | null;
};

export interface OwnerNotificationListDto {
  items: OwnerNotificationDto[];
  unread: number;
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
