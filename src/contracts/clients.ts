import { z } from "zod";
import type { AppointmentStatus } from "../domain/appointment-status";
import { emailInput, personName, phoneInput } from "./agenda";
import { inputText, nullableText, uuidSchema } from "./common";

const search = inputText().max(80);

export const clientListQuerySchema = z.strictObject({ q: search.optional(), cursor: uuidSchema.optional() });
export const clientLookupQuerySchema = z.strictObject({ q: search.min(2, "Escribí al menos 2 caracteres") });
export const clientFileQuerySchema = z.strictObject({ historyCursor: uuidSchema.optional() });

export const updateClientSchema = z.strictObject({
  name: personName.optional(),
  phone: phoneInput.optional(),
  email: emailInput.optional(),
  internalNote: nullableText(500, { multiline: true }).optional(),
});

export const cancelFutureSchema = z.strictObject({
  appointments: z
    .array(z.strictObject({ id: uuidSchema, version: inputText().min(1).max(100) }))
    .min(1)
    .max(200),
  reason: nullableText(200, { multiline: true }).optional(),
});

export const anonymizeSchema = z.strictObject({ confirm: z.literal(true, "Tenés que confirmar el borrado") });

export type UpdateClientInput = z.output<typeof updateClientSchema>;
export type CancelFutureInput = z.output<typeof cancelFutureSchema>;

export interface ClientSummaryDto {
  id: string;
  name: string;
  phone: string;
  email: string | null;
}

export interface ClientListDto {
  clients: ClientSummaryDto[];
  nextCursor: string | null;
}

export interface ClientTurnDto {
  id: string;
  version: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  serviceName: string;
  professionalName: string;
  clientName: string;
  clientEmail: string | null;
  /** Entra en "Cancelar turnos futuros": confirmado y sin empezar. */
  cancellable: boolean;
}

export interface ClientFileDto {
  client: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    internalNote: string | null;
    createdAt: string;
    /** Con fecha, la ficha solo dice "Datos borrados el {fecha}". */
    anonymizedAt: string | null;
  };
  counts: { total: number; attended: number; noShow: number; cancelledByClient: number; cancelledByBusiness: number } | null;
  upcoming: ClientTurnDto[];
  history: ClientTurnDto[];
  nextHistoryCursor: string | null;
  can: { edit: boolean; cancelFuture: boolean; anonymize: boolean };
}

export interface CancelFutureDto {
  requested: number;
  cancelled: number;
  /** 07.4: los que cambiaron mientras tanto. */
  skipped: { id: string; reason: "cancelled" | "started" | "finished" | "changed" }[];
}
