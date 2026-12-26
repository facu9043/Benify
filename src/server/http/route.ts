import { appOrigin } from "../env";
import { errorResponse, forbidden, validationError } from "./errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_JSON_BYTES = 64 * 1024;

export interface IdContext {
  params: Promise<{ id: string }>;
}

/**
 * Envoltorio de todas las rutas de /api/v1: exige Origin propio en las mutaciones (CSRF),
 * unifica el formato de error y evita que las respuestas se guarden en caché.
 */
export function route<Context = unknown>(handler: (request: Request, context: Context) => Promise<Response>) {
  return async (request: Request, context: Context): Promise<Response> => {
    // Fuera del try: con cacheComponents, leer los encabezados corta el prerender con una
    // excepción de Next que no se puede atrapar.
    const origin = request.headers.get("origin");
    try {
      if (!SAFE_METHODS.has(request.method) && origin !== appOrigin()) {
        throw forbidden("Origen no permitido.");
      }
      const response = await handler(request, context);
      if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export const noContent = () => new Response(null, { status: 204 });

/** Lee el cuerpo sin pasar de `limit` bytes. Devuelve null si lo supera. */
export async function readBytes(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  if (!request.body) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readJson(request: Request): Promise<unknown> {
  const bytes = await readBytes(request, MAX_JSON_BYTES);
  if (!bytes) throw validationError(undefined, "El pedido es demasiado grande.");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw validationError(undefined, "El cuerpo tiene que ser JSON válido.");
  }
}
