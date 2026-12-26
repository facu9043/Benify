import { z } from "zod";
import { ApiError } from "./api";

const spanish = z.locales.es().localeError;

export type Fields = Record<string, string>;

/**
 * Valida en el navegador con el mismo esquema del servidor (src/contracts). Los mensajes propios del
 * contrato (teléfonos, horarios) se respetan; para el resto se usa el texto de `friendly`, si hay.
 */
export function check<S extends z.ZodType>(
  schema: S,
  data: unknown,
  friendly: Fields = {},
): { ok: true; data: z.output<S> } | { ok: false; fields: Fields } {
  const result = schema.safeParse(data, { error: spanish });
  if (result.success) return { ok: true, data: result.data };
  const fields: Fields = {};
  for (const issue of result.error.issues) {
    const path = issue.path.join(".") || "body";
    if (fields[path]) continue;
    fields[path] = issue.code !== "custom" && friendly[path] ? friendly[path] : issue.message;
  }
  return { ok: false, fields };
}

/** Errores de campo del servidor, con los textos propios de la pantalla cuando el servidor da uno genérico. */
export function serverFields(error: unknown, friendly: Fields = {}): Fields {
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_ERROR") return {};
  const out: Fields = {};
  for (const [path, message] of Object.entries(error.fields)) {
    out[path] = friendly[path] && !isContractMessage(message) ? friendly[path] : message;
  }
  return out;
}

/** Mensajes ya escritos para personas en src/domain y src/contracts (no se reemplazan). */
function isContractMessage(message: string): boolean {
  return /^(Escribí|WhatsApp|Cargá|El inicio|Este tramo|Usá|La duración|Un feriado|El fin|El texto|Por ahora solo aceptamos)/.test(message);
}
