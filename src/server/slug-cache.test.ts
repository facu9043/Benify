import { describe, expect, it, vi } from "vitest";
import { createCachedSlugLookup, SLUG_CACHE_NEGATIVE_MS, SLUG_CACHE_POSITIVE_MS } from "./slug-cache";

function setup(existing: string[], maxEntries?: number) {
  const clock = { t: 1_000 };
  const query = vi.fn(async (slug: string) => existing.includes(slug));
  return { clock, query, lookup: createCachedSlugLookup(query, { now: () => clock.t, maxEntries }) };
}

describe("caché de existencia de slugs", () => {
  it("guarda los que existen 60 s", async () => {
    const { clock, query, lookup } = setup(["hay"]);
    expect(await lookup("hay")).toBe(true);
    clock.t += SLUG_CACHE_POSITIVE_MS - 1;
    expect(await lookup("hay")).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
    clock.t += 1;
    await lookup("hay");
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("guarda los que no existen 10 s, y un alta se ve al vencer", async () => {
    const existing: string[] = [];
    const { clock, query, lookup } = setup(existing);
    expect(await lookup("nuevo")).toBe(false);
    existing.push("nuevo");
    clock.t += SLUG_CACHE_NEGATIVE_MS - 1;
    expect(await lookup("nuevo")).toBe(false);
    clock.t += 1;
    expect(await lookup("nuevo")).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("no pasa del tamaño máximo: descarta lo más viejo", async () => {
    const { query, lookup } = setup([], 2);
    for (const slug of ["uno", "dos", "tres"]) await lookup(slug);
    await lookup("tres");
    await lookup("dos");
    expect(query).toHaveBeenCalledTimes(3);
    await lookup("uno");
    expect(query).toHaveBeenCalledTimes(4);
  });

  it("un error de la consulta no queda guardado", async () => {
    const query = vi.fn<(slug: string) => Promise<boolean>>().mockRejectedValueOnce(new Error("sin base")).mockResolvedValue(true);
    const lookup = createCachedSlugLookup(query);
    await expect(lookup("hay")).rejects.toThrow("sin base");
    expect(await lookup("hay")).toBe(true);
  });
});
