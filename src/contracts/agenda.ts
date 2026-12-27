import { z } from "zod";
import type { AppointmentStatus } from "../domain/appointment-status";
import { daySchema, inputText, nullableText, phoneIssue, uuidSchema } from "./common";

export const personName = inputText().min(2).max(80);

export const phoneInput = inputText()
  .max(40)
  .superRefine((value, ctx) => {
    const issue = phoneIssue(value);
    if (issue) ctx.addIssue(issue);
  });

/** "" o null: sin email. Ausente: no se cambia / se toma el que corresponda. */
export const emailInput = z
  .union([z.literal(""), z.email().max(254)], "Email inválido")
  .nullable()
  .transform((value) => value || null);

/** Múltiplos de 5 minutos (PP-5). */
const startsAt = z.iso
  .datetime({ offset: true, message: "Usá fecha y hora ISO 8601 con offset" })
  .transform((value) => new Date(value))
  .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100, "Fecha fuera de rango")
  .refine((date) => date.getTime() % (5 * 60_000) === 0, "La hora tiene que ser múltiplo de 5 minutos");

/** `version` del turno que se está mirando (E8-05). */
const version = inputText().min(1).max(100);

export const agendaQuerySchema = z.strictObject({
  from: daySchema.refine((day) => day >= "2000-01-01" && day <= "2100-12-31", "Fecha fuera de rango"),
  days: z.enum(["1", "7"]).transform(Number),
  professionalId: uuidSchema.optional(),
});

const confirmations = {
  allowOverTimeOff: z.boolean().optional(),
  allowOutsideHours: z.boolean().optional(),
};

export const createPanelAppointmentSchema = z.strictObject({
  client: z.union(
    [
      z.strictObject({ id: uuidSchema, name: personName.optional(), email: emailInput.optional() }),
      z.strictObject({ name: personName, phone: phoneInput, email: emailInput.optional() }),
    ],
    "Elegí un cliente o completá nombre y teléfono",
  ),
  serviceId: uuidSchema,
  professionalId: uuidSchema,
  startsAt,
  comment: nullableText(300, { multiline: true }).optional(),
  ...confirmations,
});

export const moveAppointmentSchema = z.strictObject({ startsAt, professionalId: uuidSchema, version, ...confirmations });
export const cancelPanelAppointmentSchema = z.strictObject({
  version,
  reason: nullableText(200, { multiline: true }).optional(),
});
export const attendanceSchema = z.strictObject({ version, value: z.enum(["asistio", "no_vino"]).nullable() });
export const resendSchema = z.strictObject({ version });

export type AgendaQuery = z.output<typeof agendaQuerySchema>;
export type CreatePanelAppointmentInput = z.output<typeof createPanelAppointmentSchema>;
export type MoveAppointmentInput = z.output<typeof moveAppointmentSchema>;

export interface AppointmentCanDto {
  cancel: boolean;
  move: boolean;
  attendance: boolean;
}

export interface AgendaAppointmentDto {
  id: string;
  version: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  source: "online" | "manual";
  clientName: string;
  service: { id: string; name: string; durationMin: number };
  professionalId: string;
  emailIssue: boolean;
  /** Solo en confirmados (01.6). */
  outsideHours: boolean;
  overTimeOff: boolean;
  can: AppointmentCanDto;
}

export interface AgendaDto {
  timeZone: string;
  from: string;
  days: number;
  /** ¿El rol puede cargar turnos en alguna de las agendas listadas? */
  canCreate: boolean;
  /** 01.9: hay algún servicio activo con profesional activo (para un profesional, asignado a él). */
  hasBookableService: boolean;
  professionals: { id: string; displayName: string; active: boolean; canCreate: boolean }[];
  appointments: AgendaAppointmentDto[];
  cancelled: AgendaAppointmentDto[];
  timeOff: {
    id: string;
    professionalId: string | null;
    startsAt: string;
    endsAt: string;
    kind: "bloqueo" | "vacaciones" | "feriado";
  }[];
  workingHours: { professionalId: string; date: string; start: string; end: string }[];
}

export type NotificationStateDto = "enviado" | "pendiente" | "no_enviado";

export interface AppointmentDetailDto {
  id: string;
  version: string;
  status: AppointmentStatus;
  source: "online" | "manual";
  startsAt: string;
  endsAt: string;
  createdAt: string;
  durationMin: number;
  priceCents: number;
  service: { id: string; name: string };
  professional: { id: string; displayName: string; active: boolean };
  client: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    comment: string | null;
    anonymizedAt: string | null;
    /** Solo para el dueño y si difiere del nombre del turno (06.3). */
    fileName: string | null;
  };
  cancelledBy: "cliente" | "negocio" | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  changes: {
    changedAt: string;
    changedBy: "cliente" | "negocio";
    oldStartsAt: string;
    newStartsAt: string;
    oldProfessional: string;
    newProfessional: string;
  }[];
  notifications: {
    id: string;
    kind: "confirmacion" | "recordatorio" | "cancelacion" | "reprogramacion";
    status: NotificationStateDto;
    at: string;
    canResend: boolean;
  }[];
  /** "Turnos de este cliente con vos": solo para un profesional; para el dueño, null (usa la ficha). */
  clientHistory: { id: string; startsAt: string; status: AppointmentStatus; serviceName: string }[] | null;
  can: AppointmentCanDto;
}

export interface CreatedAppointmentDto {
  appointment: AppointmentDetailDto;
  /** null: el turno no tiene email ("Sin email: avisale vos"). */
  emailSent: boolean | null;
}

export interface ChangedAppointmentDto {
  appointment: AppointmentDetailDto;
  /** false: el pedido ya estaba aplicado (doble toque o reintento); no se mandó nada. */
  changed: boolean;
  /** null: no correspondía mandar email. */
  emailSent: boolean | null;
}

export interface SlotConflictDto {
  clientName: string;
  startsAt: string;
  endsAt: string;
}
