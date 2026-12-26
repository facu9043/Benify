/**
 * Caché en memoria de "este slug existe" para el Proxy (D-45). Solo guarda sí o no.
 * Positivos y negativos van por separado (D-48), cada uno LRU y con su tope: un barrido de slugs
 * inventados no desaloja a los negocios reales. Es por proceso: con varias instancias cada una
 * tiene la suya.
 */
export const SLUG_CACHE_POSITIVE_MS = 60_000;
export const SLUG_CACHE_NEGATIVE_MS = 10_000;
export const SLUG_CACHE_MAX_ENTRIES = 5_000;
export const SLUG_CACHE_MAX_NEGATIVES = 5_000;

export interface SlugCacheOptions {
  now?: () => number;
  maxEntries?: number;
  maxNegatives?: number;
}

export function createCachedSlugLookup(
  query: (slug: string) => Promise<boolean>,
  { now = Date.now, maxEntries = SLUG_CACHE_MAX_ENTRIES, maxNegatives = SLUG_CACHE_MAX_NEGATIVES }: SlugCacheOptions = {},
) {
  // slug -> vencimiento. El Map conserva el orden de alta: el primero es el usado hace más tiempo.
  const positives = new Map<string, number>();
  const negatives = new Map<string, number>();

  function fresh(entries: Map<string, number>, slug: string): boolean {
    const expiresAt = entries.get(slug);
    if (expiresAt === undefined) return false;
    entries.delete(slug);
    if (expiresAt <= now()) return false;
    entries.set(slug, expiresAt);
    return true;
  }

  function store(entries: Map<string, number>, max: number, slug: string, ttl: number) {
    entries.delete(slug);
    if (entries.size >= max) entries.delete(entries.keys().next().value!);
    entries.set(slug, now() + ttl);
  }

  async function lookup(slug: string): Promise<boolean> {
    if (fresh(positives, slug)) return true;
    if (fresh(negatives, slug)) return false;

    // Si la consulta falla no se guarda nada.
    const exists = await query(slug);
    if (exists) store(positives, maxEntries, slug, SLUG_CACHE_POSITIVE_MS);
    else store(negatives, maxNegatives, slug, SLUG_CACHE_NEGATIVE_MS);
    return exists;
  }
  /** ¿Está guardado como existente y vigente? No consulta nada. */
  lookup.isKnown = (slug: string) => fresh(positives, slug);
  return lookup;
}
