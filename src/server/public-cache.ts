import { revalidateTag } from "next/cache";

/** Tag de caché de todo lo que la página pública muestra de un negocio. */
export const publicPageTag = (businessId: string) => `pagina-publica:${businessId}`;

/**
 * HU-COL-02: toda mutación que cambie algo visible en la página pública la llama después de guardar.
 * `expire: 0` hace que la siguiente carga espere datos nuevos en vez de servir los anteriores
 * (`updateTag` solo sirve en Server Actions).
 */
export function invalidatePublicPage(businessId: string) {
  revalidateTag(publicPageTag(businessId), { expire: 0 });
}
