import { describe, expect, it, vi } from "vitest";
import { createMissLimiter, MISS_LIMIT } from "./security/miss-limit";
import { createCachedSlugLookup, SLUG_CACHE_NEGATIVE_MS, SLUG_CACHE_POSITIVE_MS } from "./slug-cache";

function setup(existing: string[], maxEntries?: number, maxNegatives = maxEntries) {
  const clock = { t: 1_000 };
  const query = vi.fn(async (slug: string) => existing.includes(slug));
  return { clock, query, lookup: createCachedSlugLookup(query, { now: () => clock.t, maxEntries, maxNegatives }) };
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

  it("los inexistentes no desalojan a los que existen", async () => {
    const { query, lookup } = setup(["hay"], 2);
    await lookup("hay");
    for (let i = 0; i < 50; i += 1) await lookup(`nada-${i}`);
    query.mockClear();
    expect(await lookup("hay")).toBe(true);
    expect(lookup.isKnown("hay")).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it("es LRU: lo recién usado se queda", async () => {
    const { query, lookup } = setup(["uno", "dos", "tres"], 2);
    for (const slug of ["uno", "dos", "uno", "tres"]) await lookup(slug);
    query.mockClear();
    await lookup("uno");
    expect(query).not.toHaveBeenCalled();
    await lookup("dos");
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("isKnown solo dice que sí para positivos vigentes y nunca consulta", async () => {
    const { clock, query, lookup } = setup(["hay"]);
    expect(lookup.isKnown("hay")).toBe(false);
    await lookup("hay");
    await lookup("no");
    query.mockClear();
    expect([lookup.isKnown("hay"), lookup.isKnown("no")]).toEqual([true, false]);
    clock.t += SLUG_CACHE_POSITIVE_MS;
    expect(lookup.isKnown("hay")).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("un error de la consulta no queda guardado", async () => {
    const query = vi.fn<(slug: string) => Promise<boolean>>().mockRejectedValueOnce(new Error("sin base")).mockResolvedValue(true);
    const lookup = createCachedSlugLookup(query);
    await expect(lookup("hay")).rejects.toThrow("sin base");
    expect(await lookup("hay")).toBe(true);
  });
});

describe("límite de 404 por clave", () => {
  it("la ventana vence y el cupo vuelve; refund no gasta", () => {
    const clock = { t: 0 };
    const take = createMissLimiter({ now: () => clock.t });
    for (let i = 0; i < MISS_LIMIT.max; i += 1) expect(take("a")).not.toHaveProperty("retryAfter");
    clock.t = 30_000;
    expect(take("a")).toEqual({ retryAfter: 30 });
    clock.t = MISS_LIMIT.windowMs;
    for (let i = 0; i < MISS_LIMIT.max * 2; i += 1) {
      const attempt = take("a");
      if ("retryAfter" in attempt) throw new Error("no tenía que limitar");
      attempt.refund();
    }
  });
});
