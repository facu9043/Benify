import { NextResponse, type NextRequest } from "next/server";
import { parseSlug } from "@/domain/slug";
import { describeError } from "@/server/log";
import { slugExists } from "@/server/services/slug-exists";

/**
 * D-45: 404 real para la página pública. Con `cacheComponents` la página ya mandó 200 antes de
 * poder llamar a `notFound()`, así que la existencia del slug se resuelve acá, antes de renderizar.
 * Corre en Node.js (único runtime del Proxy en Next 16), por eso puede consultar Postgres.
 *
 * Si no hay negocio, marca el pedido con `NOT_FOUND_HEADER` y el rewrite de `next.config.ts` lo
 * manda a una dirección sin ruta: Next responde 404 con `app/not-found.tsx`. No se usa `NextResponse.rewrite`: exige URL absoluta y, con
 * el servidor en 127.0.0.1, Next la toma por externa y el pedido entra en bucle.
 *
 * Quedan afuera solo las direcciones que atiende otra ruta: `/panel`, `/ingresar`, `/registro`,
 * `favicon.ico`, `/media/*` e `/invitacion/*`. Lo que tiene más segmentos no coincide con el matcher.
 * Al agregar un archivo o una ruta de un segmento (p. ej. `robots.ts`), excluirlo acá y en
 * `next.config.ts` (una prueba exige que las dos listas sean iguales).
 */
export const config = {
  matcher: [
    "/((?!(?:panel|ingresar|registro|favicon\\.ico)(?:/|\\.rsc|$))[^/]+)",
    "/((?!(?:media|invitacion)/)[^/]+)/reservar",
  ],
};

export const NOT_FOUND_HEADER = "x-beni-slug-inexistente";

async function isMissing(rawSlug: string): Promise<boolean> {
  const parsed = parseSlug(rawSlug);
  if (!parsed.ok) return true;
  try {
    return !(await slugExists(parsed.slug));
  } catch (error) {
    // Sin base no se puede saber: sigue a la página, que maneja su propio error.
    console.error(`[proxy] no se pudo consultar el slug: ${describeError(error)}`);
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  // La marca solo la puede poner el Proxy: la que mande el navegador se descarta.
  headers.delete(NOT_FOUND_HEADER);
  if (await isMissing(request.nextUrl.pathname.split("/")[1] ?? "")) headers.set(NOT_FOUND_HEADER, "1");
  return NextResponse.next({ request: { headers } });
}
