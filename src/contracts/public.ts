import { z } from "zod";
import { normalizeArPhone, PHONE_MESSAGE } from "../domain/phone";
import { daySchema, inputText, nullableText, uuidSchema } from "./common";

export type * from "./public-types";

export const professionalChoiceSchema = z.union([z.literal("any"), uuidSchema], "Elegí un profesional");

export const availabilityQuerySchema = z.strictObject({
  serviceId: uuidSchema,
  professionalId: professionalChoiceSchema,
  from: daySchema.refine((day) => day >= "2000-01-01" && day <= "2100-12-31", "Fecha fuera de rango"),
  days: z.coerce.number().int().min(1).max(14),
});

const email = z
  .union([z.literal(""), z.email().max(254)], "Email inválido")
  .nullable()
  .optional()
  .transform((value) => value || null);

export const createPublicAppointmentSchema = z.strictObject({
  serviceId: uuidSchema,
  professionalId: professionalChoiceSchema,
  startsAt: z.iso
    .datetime({ offset: true, message: "Usá fecha y hora ISO 8601 con offset" })
    .transform((value) => new Date(value))
    .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100, "Fecha fuera de rango"),
  client: z.strictObject({
    name: inputText().min(2).max(80),
    phone: inputText()
      .max(40)
      .refine((value) => normalizeArPhone(value) !== null, PHONE_MESSAGE),
    email,
  }),
  // Es un campo de varias líneas: admite saltos de línea, como las descripciones.
  comment: nullableText(300, { multiline: true }).optional(),
  acceptPrivacy: z.literal(true, "Tenés que aceptar el aviso de privacidad"),
  /** Honeypot: un humano no lo ve. Se revisa antes de validar. */
  website: z.unknown().optional(),
});

export type AvailabilityQuery = z.output<typeof availabilityQuerySchema>;
export type CreatePublicAppointmentInput = z.output<typeof createPublicAppointmentSchema>;
