import { slugIsInUse } from "../repos/public";
import { createCachedSlugLookup } from "../slug-cache";

/**
 * ¿Hay un negocio con este slug (ya validado con `parseSlug`)? No dice nada de su estado:
 * publicado, suspendido o sin reservas cuentan igual. Eso lo resuelve la página.
 */
export const slugExists = createCachedSlugLookup(slugIsInUse);

/** Respuesta ya guardada y positiva, sin ir a la base. */
export const slugIsKnown = (slug: string) => slugExists.isKnown(slug);
