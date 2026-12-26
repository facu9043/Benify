import { describe, expect, it } from "vitest";
import { businessCategories } from "@/contracts/business";
import { CATEGORY_ICONS } from "./rubro";

describe("CATEGORY_ICONS (DIR-04)", () => {
  it("tiene un ícono distinto para cada rubro de la lista cerrada", () => {
    expect(Object.keys(CATEGORY_ICONS).sort()).toEqual([...businessCategories].sort());
    const icons = businessCategories.map((c) => CATEGORY_ICONS[c]);
    for (const icon of icons) expect(icon).toBeTruthy();
    expect(new Set(icons).size).toBe(businessCategories.length);
  });
});
