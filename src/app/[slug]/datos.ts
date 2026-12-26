import { cacheLife, cacheTag } from "next/cache";
import type { PublicBusinessDto } from "@/contracts/public";
import { ApiError } from "@/server/http/errors";
import { publicPageTag } from "@/server/public-cache";
import { getPublicBusiness, resolvePublicBusiness } from "@/server/services/public-business";

export interface PaginaPublica {
  negocio: PublicBusinessDto;
  /** Momento en que se calcularon los datos (ISO): la página muestra "hoy" respecto de este instante. */
  calculado: string;
}

/**
 * Datos de la página pública para el render en servidor (etapa-6-implementacion.md).
 * Se cachean hasta 60 s y se invalidan al guardar (contrato §2). null = el slug no existe.
 */
export async function cargarPagina(slug: string): Promise<PaginaPublica | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  try {
    // El tag va antes de leer los datos: un guardado durante la lectura también la invalida.
    cacheTag(publicPageTag((await resolvePublicBusiness(slug)).business.id));
    const negocio = await getPublicBusiness(slug);
    return { negocio, calculado: new Date().toISOString() };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
