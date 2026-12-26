import { describe, expect, it } from "vitest";
import { brandStyle, isHexColor } from "./brand";

const valid = { brand: "#1d4ed8", brandForeground: "#ffffff", brandStrong: "#1e40af" };

describe("brandStyle", () => {
  it("devuelve las tres variables CSS con colores válidos", () => {
    expect(brandStyle(valid)).toEqual({
      "--color-brand": "#1d4ed8",
      "--color-brand-foreground": "#ffffff",
      "--color-brand-strong": "#1e40af",
    });
  });

  it("normaliza a minúsculas", () => {
    expect(brandStyle({ brand: "#1D4ED8", brandForeground: "#FFFFFF", brandStrong: "#1E40AF" })).toEqual({
      "--color-brand": "#1d4ed8",
      "--color-brand-foreground": "#ffffff",
      "--color-brand-strong": "#1e40af",
    });
  });

  it.each([
    ["brand", { ...valid, brand: "1d4ed8" }],
    ["brandForeground", { ...valid, brandForeground: "#fff" }],
    ["brandStrong", { ...valid, brandStrong: "#1e40afff" }],
    ["brand nulo", { ...valid, brand: null }],
    ["brandStrong indefinido", { ...valid, brandStrong: undefined }],
    ["brand vacío", { ...valid, brand: "" }],
  ])("devuelve {} si %s no es #rrggbb", (_caso, colors) => {
    expect(brandStyle(colors)).toEqual({});
  });

  it.each([
    "red",
    "#gggggg",
    " #1d4ed8",
    "#1d4ed8 ",
    "#1d4ed8;background:url(x)",
    "var(--color-ink)",
    "rgb(0,0,0)",
    "#1d4ed8\n",
  ])("rechaza %j (no se puede inyectar CSS)", (value) => {
    expect(isHexColor(value)).toBe(false);
    expect(brandStyle({ ...valid, brand: value })).toEqual({});
  });
});
