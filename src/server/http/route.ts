import { appOrigin } from "../env";
import { errorResponse, forbidden, unsupportedMediaType, validationError } from "./errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_JSON_BYTES = 64 * 1024;

export interface IdContext {
  params: Promise<{ id: string }>;
}

const BODY_TYPES = { json: "application/json", multipart: "multipart/form-data" } as const;

export interface RouteOptions {
  /**
   * Cuerpo que acepta la mutación. Por defecto JSON en POST, PUT y PATCH; DELETE no lleva cuerpo.
   * "none" es para un POST sin cuerpo.
   */
  body?: keyof typeof BODY_TYPES | "none";
  /**
   * Ruta sin sesión: no hay cookie que proteger, así que no se exige `Origin`. El `Content-Type`
   * sigue siendo obligatorio (D-40) y, sin cabeceras CORS, otro sitio no puede mandar JSON.
   */
  public?: boolean;
}

/** D-40: un formulario simple de otro sitio no puede mandar estos tipos sin permiso de CORS. */
function assertContentType(request: Request, body: RouteOptions["body"]) {
  const expected = body ?? (request.method === "DELETE" ? "none" : "json");
  if (expected === "none") return;
  const given = request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase();
  if (given !== BODY_TYPES[expected]) throw unsupportedMediaType(`El pedido tiene que ser ${BODY_TYPES[expected]}.`);
}

/**
 * Envoltorio de todas las rutas de /api/v1: exige Origin propio y el Content-Type esperado en las
 * mutaciones (CSRF), unifica el formato de error y evita que las respuestas se guarden en caché.
 */
export function route<Context = unknown>(
  handler: (request: Request, context: Context) => Promise<Response>,
  options: RouteOptions = {},
) {
  return async (request: Request, context: Context): Promise<Response> => {
    // Fuera del try: con cacheComponents, leer los encabezados corta el prerender con una
    // excepción de Next que no se puede atrapar.
    const origin = request.headers.get("origin");
    try {
      if (!SAFE_METHODS.has(request.method)) {
        if (!options.public && origin !== appOrigin()) throw forbidden("Origen no permitido.");
        assertContentType(request, options.body);
      }
      const response = await handler(request, context);
      if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** `route` para datos privados: toda respuesta, incluidos los errores, lleva `private, no-store`. */
export function privateRoute<Context = unknown>(
  handler: (request: Request, context: Context) => Promise<Response>,
  options: RouteOptions = {},
) {
  const wrapped = route(handler, options);
  return async (request: Request, context: Context): Promise<Response> => {
    const response = await wrapped(request, context);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}

export interface SlugContext {
  params: Promise<{ slug: string }>;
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
