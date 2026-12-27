import { z } from "zod";
import type { ApiErrorBody, ApiErrorCode } from "@/contracts/errors";
import { describeError } from "../log";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
    readonly headers?: Record<string, string>,
    /** Datos que acompañan a `error` en el cuerpo (p. ej. la disponibilidad en `SLOT_TAKEN`). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const unauthenticated = () => new ApiError(401, "UNAUTHENTICATED", "Iniciá sesión para continuar.");
export const forbidden = (message = "No tenés permiso para hacer esto.") => new ApiError(403, "FORBIDDEN", message);
export const notFound = () => new ApiError(404, "NOT_FOUND", "No encontramos lo que buscás.");
export const noActiveBusiness = () => new ApiError(409, "NO_ACTIVE_BUSINESS", "Elegí un negocio para continuar.");
export const ownerSuspended = () =>
  new ApiError(403, "OWNER_SUSPENDED", "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.");
export const ownerInvitationRequired = () =>
  new ApiError(403, "OWNER_INVITATION_REQUIRED", "Para crear un negocio necesitás una invitación.");
export const twoFactorRequired = () =>
  new ApiError(403, "TWO_FACTOR_REQUIRED", "Configurá la verificación en dos pasos para continuar.");
export const readOnly = () =>
  new ApiError(403, "READ_ONLY", "El negocio está suspendido: por ahora el panel es solo de lectura.");
export const unsupportedMediaType = (message: string) => new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", message);
export const bookingUnavailable = () =>
  new ApiError(423, "BOOKING_UNAVAILABLE", "Por ahora no se pueden reservar turnos en este negocio.");
export const slotTaken = (availability: unknown) =>
  new ApiError(409, "SLOT_TAKEN", "Ese horario ya no está disponible, elegí otro.", undefined, undefined, { availability });
export const outsideBookingWindow = () =>
  new ApiError(422, "OUTSIDE_BOOKING_WINDOW", "Ese horario está fuera del plazo para reservar. Elegí otro.");
export const outsideWorkingHours = () =>
  new ApiError(422, "OUTSIDE_WORKING_HOURS", "Ese horario no está disponible. Elegí otro.");
export const tooManyFutureAppointments = () =>
  new ApiError(
    422,
    "TOO_MANY_FUTURE_APPOINTMENTS",
    "Ya tenés la cantidad máxima de turnos pendientes. Para sacar otro, comunicate con el negocio.",
  );
const ACTION_MESSAGES: Record<string, string> = {
  cancelled: "Este turno está cancelado.",
  finished: "Este turno ya pasó.",
  deadline_passed: "Ya pasó el plazo para cambiar este turno. Comunicate con el negocio.",
  unavailable: "Por ahora no se puede cambiar el horario desde acá. Comunicate con el negocio.",
};
export const actionNotAllowed = (reason: keyof typeof ACTION_MESSAGES) =>
  new ApiError(409, "ACTION_NOT_ALLOWED", ACTION_MESSAGES[reason]!, undefined, undefined, { reason });
export const invalidLink = () => new ApiError(404, "NOT_FOUND", "Este link no es válido.");
export const slugTaken = () => new ApiError(409, "SLUG_TAKEN", "Ese nombre ya está en uso.");
export const validationError = (fields?: Record<string, string>, message = "Revisá los datos ingresados.", status = 400) =>
  new ApiError(status, "VALIDATION_ERROR", message, fields);
export const rateLimited = (retryAfterSeconds: number) =>
  new ApiError(429, "RATE_LIMITED", "Demasiados intentos, probá de nuevo en un rato.", undefined, {
    "Retry-After": String(retryAfterSeconds),
  });

const spanish = z.locales.es().localeError;

export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data, { error: spanish });
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  let status = 400;
  for (const issue of result.error.issues) {
    if (issue.code === "custom" && issue.params?.foreignPhone) status = 422;
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) fields[key] = "Campo no permitido";
    } else {
      fields[issue.path.join(".") || "body"] ??= issue.message;
    }
  }
  throw validationError(fields, undefined, status);
}

/** Error de Postgres debajo de los envoltorios del driver y de Drizzle. */
export function pgError(error: unknown): { code: string; constraint_name?: string } | null {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const candidate = current as { code?: unknown; constraint_name?: string; cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return { code: candidate.code, constraint_name: candidate.constraint_name };
    }
    current = candidate.cause;
  }
  return null;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    const body: ApiErrorBody = { error: { code: error.code, message: error.message, fields: error.fields } };
    return Response.json({ ...error.extra, ...body }, { status: error.status, headers: { "Cache-Control": "no-store", ...error.headers } });
  }
  console.error(`[api] error no previsto | ${describeError(error)}`);
  const body: ApiErrorBody = { error: { code: "INTERNAL", message: "Algo salió mal. Probá de nuevo." } };
  return Response.json(body, { status: 500, headers: { "Cache-Control": "no-store" } });
}
