import { slugIsInUse } from "../repos/public";
import { createCachedSlugLookup } from "../slug-cache";

/**
 * ¿Hay un negocio con este slug (ya validado con `parseSlug`)? No dice nada de su estado:
 * publicado, suspendido o sin reservas cuentan igual. Eso lo resuelve la página.
 */
export const slugExists = createCachedSlugLookup(slugIsInUse);
