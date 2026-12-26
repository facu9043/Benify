import { auth } from "./auth";
import { describeError } from "./log";

/**
 * Entrada HTTP de /api/auth. Con `onAPIError.throw` los errores no previstos salen de Better Auth
 * hasta acá, en vez de que la librería o Next los impriman enteros.
 */
export async function authHandler(request: Request): Promise<Response> {
  try {
    return await auth.handler(request);
  } catch (error) {
    console.error(`[auth] error no previsto | ${describeError(error)}`);
    return Response.json(
      { code: "INTERNAL", message: "Algo salió mal. Probá de nuevo." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
