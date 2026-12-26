import { NextResponse, type NextRequest } from "next/server";
import { parseSlug } from "@/domain/slug";
import { describeError } from "@/server/log";
import { clientIp } from "@/server/security/client-ip";
import { createMissLimiter } from "@/server/security/miss-limit";
import { slugExists, slugIsKnown } from "@/server/services/slug-exists";

/**
 * D-45: 404 real para la página pública. Con `cacheComponents` la página ya mandó 200 antes de
 * poder llamar a `notFound()`, así que la existencia del slug se resuelve acá, antes de renderizar.
 * Corre en Node.js (único runtime del Proxy en Next 16), por eso puede consultar Postgres.
 *
 * Si no hay negocio, marca el pedido con `NOT_FOUND_HEADER` y el rewrite de `next.config.ts` lo
 * manda a una dirección sin ruta: Next responde 404 con `app/not-found.tsx`. No se usa `NextResponse.rewrite`: exige URL absoluta y, con
 * el servidor en 127.0.0.1, Next la toma por externa y el pedido entra en bucle.
 *
 * Quedan afuera solo las direcciones que atiende otra ruta: `/panel`, `/ingresar`, `/registro`, `/admin`,
 * `favicon.ico`, `/media/*`, `/invitacion/*` e `/invitacion-negocio/*`. Lo que tiene más segmentos no coincide con el matcher.
 * Al agregar un archivo o una ruta de un segmento (p. ej. `robots.ts`), excluirlo acá y en
 * `next.config.ts` (una prueba exige que las dos listas sean iguales).
 */
export const config = {
  matcher: [
    "/((?!(?:admin|panel|ingresar|registro|favicon\\.ico)(?:/|\\.rsc|$))[^/]+)",
    "/((?!(?:media|invitacion|invitacion-negocio)/)[^/]+)/reservar",
  ],
};

export const NOT_FOUND_HEADER = "x-beni-slug-inexistente";

const takeMiss = createMissLimiter();

/** `slug` es null si la dirección no puede ser un negocio. */
async function isMissing(slug: string | null): Promise<boolean> {
  if (slug === null) return true;
  try {
    return !(await slugExists(slug));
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

  const parsed = parseSlug(request.nextUrl.pathname.split("/")[1] ?? "");
  const slug = parsed.ok ? parsed.slug : null;
  // Un negocio ya conocido pasa siempre, aunque la IP haya agotado su cupo de 404.
  if (slug === null || !slugIsKnown(slug)) {
    // D-48: sin IP confiable no se limita, para que un solo origen no bloquee a todos.
    const ip = clientIp(request);
    const attempt = ip === "desconocida" ? null : takeMiss(ip);
    if (attempt && "retryAfter" in attempt) return tooManyMisses(attempt.retryAfter);
    if (await isMissing(slug)) headers.set(NOT_FOUND_HEADER, "1");
    else attempt?.refund();
  }
  return NextResponse.next({ request: { headers } });
}

/** Se corta antes de consultar la base: tampoco sirve para seguir probando nombres. */
function tooManyMisses(retryAfter: number) {
  return new NextResponse("Demasiados intentos, probá de nuevo en un rato.", {
    status: 429,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": String(retryAfter),
    },
  });
}
