import { createHash, timingSafeEqual } from "node:crypto";
import { errorResponse, unauthenticated } from "./errors";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Rutas de tareas programadas: `Authorization: Bearer CRON_SECRET`. No llevan Origin ni sesión. */
export function cronRoute(task: () => Promise<unknown>) {
  return async (request: Request): Promise<Response> => {
    // Fuera del try por el prerender de cacheComponents.
    const given = request.headers.get("authorization") ?? "";
    try {
      const secret = process.env.CRON_SECRET;
      if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) throw unauthenticated();
      return Response.json(await task(), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
