import { z } from "zod";
import { daysBetween } from "../domain/time";
import { daySchema, nullableText, uuidSchema } from "./common";

const kind = z.enum(["bloqueo", "vacaciones", "feriado"]);
const professionalId = uuidSchema.nullable();
const reason = nullableText(120).optional();
const instant = z.iso
  .datetime({ offset: true, message: "Usá fecha y hora ISO 8601 con offset" })
  .transform((value) => new Date(value))
  .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100, "Fecha fuera de rango");

const range = z.strictObject({ professionalId, startsAt: instant, endsAt: instant, kind, reason });
const fullDay = z.strictObject({ professionalId, allDay: z.literal(true), date: daySchema, kind, reason });

/** Se elige la forma por la presencia de `allDay`, para que los errores apunten al campo correcto. */
export const createTimeOffSchema = z
  .record(z.string(), z.unknown())
  .transform((value, ctx) => {
    const result = ("allDay" in value ? fullDay : range).safeParse(value);
    if (!result.success) {
      for (const issue of result.error.issues) ctx.addIssue({ ...issue, input: undefined });
      return z.NEVER;
    }
    const data = result.data;
    if (data.kind === "feriado" && data.professionalId !== null) {
      ctx.addIssue({ code: "custom", path: ["professionalId"], message: "Un feriado es para todo el negocio" });
      return z.NEVER;
    }
    if ("startsAt" in data && data.startsAt >= data.endsAt) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "El fin tiene que ser posterior al inicio" });
      return z.NEVER;
    }
    return data;
  });

export const timeOffQuerySchema = z
  .strictObject({ from: daySchema, to: daySchema })
  .superRefine(({ from, to }, ctx) => {
    const days = daysBetween(from, to);
    if (days < 0) ctx.addIssue({ code: "custom", path: ["to"], message: "`to` no puede ser anterior a `from`" });
    else if (days + 1 > 366) ctx.addIssue({ code: "custom", path: ["to"], message: "El rango máximo es de 366 días" });
  });

export type CreateTimeOffInput = z.output<typeof createTimeOffSchema>;

export interface TimeOffDto {
  id: string;
  professionalId: string | null;
  startsAt: string;
  endsAt: string;
  kind: z.infer<typeof kind>;
  reason: string | null;
  /** DIR-02: si quien pide puede quitarlo. No contempla el negocio suspendido (`suspended`). */
  canDelete: boolean;
}
