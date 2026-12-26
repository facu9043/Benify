import { pgError } from "./http/errors";

const EMAIL = /[^\s"'(),<>=]+@[^\s"'(),<>=]+/g;

// Lo que sigue a estas rutas es un token: no va a ningún log (contrato etapa 7 §2).
const TOKEN_PATH = /(\/(?:gestion|api\/v1\/manage|invitacion|invitacion-negocio|api\/v1\/invitations|api\/v1\/owner-invitations)\/)[^\s"'<>/?#]+/g;

export const redact = (text: string) => text.replace(EMAIL, "[email]").replace(TOKEN_PATH, "$1[token]");

/**
 * Descripción de un error apta para el log. Los errores de base traen la consulta con sus
 * parámetros (emails, hashes, tokens) y el `detail` con los valores: de ellos solo sale el código
 * de Postgres y la restricción.
 */
export function describeError(error: unknown): string {
  const database = pgError(error);
  if (database) return `postgres ${database.code} ${database.constraint_name ?? ""}`.trim();
  if (!(error instanceof Error)) return "error sin detalle";
  if ("query" in error || "params" in error) return `consulta fallida (${error.name})`;
  return redact(error.stack ?? `${error.name}: ${error.message}`);
}

/** `logger` de Better Auth (SEG-E45-02). */
export function authLog(level: string, message: string, ...args: unknown[]): void {
  // Algunos caminos de Better Auth pasan el mensaje del error, que incluye la consulta.
  const safeMessage = /failed query|params:/i.test(String(message)) ? "consulta fallida" : redact(String(message));
  const details = args.filter((arg) => arg instanceof Error).map(describeError);
  const line = [`[auth] ${safeMessage}`, ...details].join(" | ");
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
