import { z } from "zod";
import { normalizeArPhone } from "../domain/phone";

export const uuidSchema = z.uuid();

/** Texto opcional: recorta, y "" o null se guardan como null. */
export function nullableText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === "" ? null : value));
}

export const nullablePhone = z
  .string()
  .max(40)
  .nullable()
  .transform((raw, ctx) => {
    if (raw === null || raw.trim() === "") return null;
    const phone = normalizeArPhone(raw);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Teléfono inválido" });
      return z.NEVER;
    }
    return phone;
  });

export const sortOrderSchema = z.number().int().min(0).max(32767);

export const hhmmSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Usá el formato HH:MM");

export const daySchema = z.iso.date("Usá el formato AAAA-MM-DD");
