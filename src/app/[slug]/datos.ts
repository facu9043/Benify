import { cacheLife } from "next/cache";
import type { PublicBusinessDto } from "@/contracts/public";
import { ApiError } from "@/server/http/errors";
import { getPublicBusiness } from "@/server/services/public-business";

export interface PaginaPublica {
  negocio: PublicBusinessDto;
  /** Momento en que se calcularon los datos (ISO): la página muestra "hoy" respecto de este instante. */
  calculado: string;
}

/**
 * Datos de la página pública para el render en servidor (etapa-6-implementacion.md).
 * Se cachean hasta 60 s como `GET /public/{slug}` (contrato §2). null = el slug no existe.
 */
export async function cargarPagina(slug: string): Promise<PaginaPublica | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  try {
    const negocio = await getPublicBusiness(slug);
    return { negocio, calculado: new Date().toISOString() };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
