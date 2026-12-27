import { z } from "zod";
import { daySchema, nullableText, uuidSchema } from "./common";
import { professionalChoiceSchema } from "./public";
import type { AvailabilityDto, PublicBusinessDto } from "./public-types";

/** API de gestión por link (docs/api/etapa-7.md §3 y §9). */

/** Token de 32 bytes en base64url. */
export const MANAGE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const manageAvailabilityQuerySchema = z.strictObject({
  from: daySchema.refine((day) => day >= "2000-01-01" && day <= "2100-12-31", "Fecha fuera de rango"),
  days: z.coerce.number().int().min(1).max(14),
});

export const manageCancelSchema = z.strictObject({
  reason: nullableText(200, { multiline: true }).optional(),
});

const instantSchema = z.iso
  .datetime({ offset: true, message: "Usá fecha y hora ISO 8601 con offset" })
  .transform((value) => new Date(value))
  .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100, "Fecha fuera de rango");

export const manageRescheduleSchema = z.strictObject({
  startsAt: instantSchema,
  /** Horario del turno que la persona está viendo (BE-2). */
  expectedStartsAt: instantSchema,
  professionalId: z.union([professionalChoiceSchema, uuidSchema], "Elegí un profesional"),
});

export type ManageAvailabilityQuery = z.output<typeof manageAvailabilityQuerySchema>;
export type ManageRescheduleInput = z.output<typeof manageRescheduleSchema>;

export type ManageStatus = "confirmado" | "cancelado_por_cliente" | "cancelado_por_negocio" | "realizado";
export type ManageReason = "cancelled" | "finished" | "deadline_passed" | "unavailable";

export interface ManageViewDto {
  business: Pick<
    PublicBusinessDto,
    "slug" | "name" | "category" | "address" | "phone" | "whatsapp" | "brand" | "logoUrl" | "bookingOpen"
  >;
  appointment: {
    status: ManageStatus;
    clientFirstName: string;
    hasEmail: boolean;
    /** `priceCents`: null si el negocio oculta los precios; 0 = "Consultar". */
    service: { id: string; name: string; durationMin: number; priceCents: number | null };
    professional: { id: string; displayName: string };
    professionalAuto: boolean;
    startsAt: string;
    endsAt: string;
    cancelDeadline: string;
  };
  actions: { cancel: boolean; reschedule: boolean };
  reason: ManageReason | null;
}

export interface ManageRescheduledDto extends ManageViewDto {
  /** Link nuevo: la pantalla reemplaza la URL (history.replaceState). */
  manageUrl: string;
  /** Salió el email con el horario nuevo. */
  emailSent: boolean;
}

export type ManageAvailabilityDto = AvailabilityDto;
