import { z } from "zod";
import { isArMobile, isForeignPhone, normalizeArPhone, phoneErrorMessage, WHATSAPP_MESSAGE } from "../domain/phone";
import { CONTROL_CHARS_MESSAGE, hasControlChars } from "../domain/text";

export const uuidSchema = z.uuid();

/**
 * Base de todo texto de entrada: recorta y rechaza caracteres de control (D-43).
 * Ningún esquema usa `z.string()` suelto para texto libre.
 */
export function inputText(options: { multiline?: boolean } = {}) {
  return z
    .string()
    .trim()
    .refine((value) => !hasControlChars(value, options), CONTROL_CHARS_MESSAGE);
}

/** Texto opcional: recorta, y "" o null se guardan como null. */
export function nullableText(max: number, options: { multiline?: boolean } = {}) {
  return inputText(options)
    .max(max)
    .nullable()
    .transform((value) => (value === "" ? null : value));
}

/**
 * El problema de un teléfono como issue de Zod, o null si sirve. `params.foreignPhone` hace que el
 * servidor responda 422 (DIR-03).
 */
export function phoneIssue(raw: string) {
  const message = phoneErrorMessage(raw);
  return message === null
    ? null
    : { code: "custom" as const, message, params: { foreignPhone: isForeignPhone(raw) } };
}

export const nullablePhone = inputText()
  .max(40)
  .nullable()
  .transform((raw, ctx) => {
    if (raw === null || raw.trim() === "") return null;
    const issue = phoneIssue(raw);
    if (issue) {
      ctx.addIssue(issue);
      return z.NEVER;
    }
    return normalizeArPhone(raw)!;
  });

/** WhatsApp solo funciona en celulares (D-38, CA-TEL-09/11). `phone` sí acepta fijos. */
export const nullableWhatsapp = nullablePhone.refine((value) => value === null || isArMobile(value), WHATSAPP_MESSAGE);

export const sortOrderSchema = z.number().int().min(0).max(32767);

export const hhmmSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Usá el formato HH:MM");

export const daySchema = z.iso.date("Usá el formato AAAA-MM-DD");
