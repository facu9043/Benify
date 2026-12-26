/**
 * Caché en memoria de "este slug existe" para el Proxy (D-45). Solo guarda sí o no.
 * Es por proceso: con varias instancias cada una tiene la suya.
 */
export const SLUG_CACHE_POSITIVE_MS = 60_000;
export const SLUG_CACHE_NEGATIVE_MS = 10_000;
export const SLUG_CACHE_MAX_ENTRIES = 5_000;

export interface SlugCacheOptions {
  now?: () => number;
  maxEntries?: number;
}

export function createCachedSlugLookup(
  query: (slug: string) => Promise<boolean>,
  { now = Date.now, maxEntries = SLUG_CACHE_MAX_ENTRIES }: SlugCacheOptions = {},
) {
  const entries = new Map<string, { exists: boolean; expiresAt: number }>();

  return async function lookup(slug: string): Promise<boolean> {
    const hit = entries.get(slug);
    if (hit && hit.expiresAt > now()) return hit.exists;

    // Si la consulta falla no se guarda nada.
    const exists = await query(slug);
    entries.delete(slug);
    // Tope de tamaño: se descarta lo que entró primero (el Map conserva el orden de alta).
    if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
    entries.set(slug, { exists, expiresAt: now() + (exists ? SLUG_CACHE_POSITIVE_MS : SLUG_CACHE_NEGATIVE_MS) });
    return exists;
  };
}
