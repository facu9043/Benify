import type { ApiErrorCode } from "@/contracts/errors";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | string,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly retryAfter: number | null = null,
    /** Cuerpo completo de la respuesta (p. ej. `availability` en el 409 `SLOT_TAKEN`). */
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

type Body = { json: unknown } | { form: FormData } | undefined;

function parseRetryAfter(res: Response): number | null {
  const raw = res.headers.get("retry-after") ?? res.headers.get("x-retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

/**
 * Llama a la API de la app. Errores de /api/v1 (`{ error: { code, message, fields } }`) y de
 * Better Auth (`{ code, message }`) se convierten en ApiError. Los mensajes al usuario los arma
 * cada pantalla a partir del `code`, no del `message` del servidor.
 */
export async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin", headers: {} };
  if (body && "json" in body) {
    (init.headers as Record<string, string>)["content-type"] = "application/json";
    init.body = JSON.stringify(body.json);
  } else if (body && "form" in body) {
    init.body = body.form;
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "NETWORK", "Sin conexión");
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const raw = (data ?? {}) as { error?: { code?: string; message?: string; fields?: Record<string, string> }; code?: string; message?: string };
    const error = raw.error ?? raw;
    throw new ApiError(
      res.status,
      error.code ?? (res.status === 429 ? "RATE_LIMITED" : `HTTP_${res.status}`),
      error.message ?? "",
      raw.error?.fields ?? {},
      parseRetryAfter(res),
      data,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, json?: unknown) => request<T>("POST", path, json === undefined ? undefined : { json }),
  put: <T>(path: string, json: unknown) => request<T>("PUT", path, { json }),
  patch: <T>(path: string, json: unknown) => request<T>("PATCH", path, { json }),
  del: <T>(path: string) => request<T>("DELETE", path),
  upload: <T>(path: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<T>("PUT", path, { form });
  },
};

/** Mensaje para errores que no son de un campo puntual. */
export function generalMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Algo salió mal. Probá de nuevo.";
  switch (error.code) {
    case "NETWORK":
      return "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.";
    case "READ_ONLY":
      return "Tu negocio está suspendido: podés ver todo, pero no guardar cambios.";
    case "FORBIDDEN":
      return "No tenés permiso para hacer esto.";
    case "NOT_FOUND":
      return "No encontramos lo que buscabas. Puede que ya no exista.";
    case "RATE_LIMITED":
      return error.retryAfter
        ? `Hiciste muchos pedidos seguidos. Esperá ${waitText(error.retryAfter)} y probá de nuevo.`
        : "Hiciste muchos pedidos seguidos. Esperá un momento y probá de nuevo.";
    case "FILE_TOO_LARGE":
      return "La imagen pesa más de 2 MB. Elegí una más liviana.";
    case "UNSUPPORTED_MEDIA_TYPE":
      return "Ese archivo no es una imagen JPG, PNG o WebP.";
    case "VALIDATION_ERROR":
      return "Revisá los campos marcados.";
    case "UNAUTHENTICATED":
      return "Tu sesión se cerró. Volvé a ingresar.";
    default:
      return "Algo salió mal. Probá de nuevo.";
  }
}

export function waitText(seconds: number): string {
  if (seconds < 60) return seconds <= 1 ? "un segundo" : `${seconds} segundos`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "un minuto" : `${minutes} minutos`;
}
