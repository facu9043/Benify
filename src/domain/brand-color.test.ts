import { wcagContrast } from "culori";
import { describe, expect, it } from "vitest";
import { brandColorSchema } from "../contracts/business";
import { computeBrandColors } from "./brand-color";

const QA_COLORS = ["#e7000b", "#f5e642", "#1d4ed8", "#ffffff", "#000000"];

describe("computeBrandColors", () => {
  it("valores calculados de los cinco colores de QA", () => {
    expect(QA_COLORS.map(computeBrandColors)).toMatchInlineSnapshot(`
      [
        {
          "adjusted": false,
          "brandColor": "#e7000b",
          "brandForeground": "#ffffff",
          "brandStrong": "#e7000b",
          "contrast": {
            "brandOnWhite": 4.77,
            "foregroundOnBrand": 4.77,
            "strongOnWhite": 4.77,
          },
        },
        {
          "adjusted": true,
          "brandColor": "#f5e642",
          "brandForeground": "#0a0a0a",
          "brandStrong": "#a19500",
          "contrast": {
            "brandOnWhite": 1.29,
            "foregroundOnBrand": 15.35,
            "strongOnWhite": 3.08,
          },
        },
        {
          "adjusted": false,
          "brandColor": "#1d4ed8",
          "brandForeground": "#ffffff",
          "brandStrong": "#1d4ed8",
          "contrast": {
            "brandOnWhite": 6.7,
            "foregroundOnBrand": 6.7,
            "strongOnWhite": 6.7,
          },
        },
        {
          "adjusted": true,
          "brandColor": "#ffffff",
          "brandForeground": "#0a0a0a",
          "brandStrong": "#929292",
          "contrast": {
            "brandOnWhite": 1,
            "foregroundOnBrand": 19.8,
            "strongOnWhite": 3.11,
          },
        },
        {
          "adjusted": false,
          "brandColor": "#000000",
          "brandForeground": "#ffffff",
          "brandStrong": "#000000",
          "contrast": {
            "brandOnWhite": 21,
            "foregroundOnBrand": 21,
            "strongOnWhite": 21,
          },
        },
      ]
    `);
  });

  it.each(QA_COLORS)("%s cumple texto 4,5:1 y componentes 3:1", (color) => {
    const { brandForeground, brandStrong } = computeBrandColors(color);
    expect(wcagContrast(brandForeground, color)).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrast(brandStrong, "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(brandStrong).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("cumple los dos umbrales en todo el cubo sRGB muestreado", () => {
    const steps = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, "0"));
    for (const r of steps)
      for (const g of steps)
        for (const b of steps) {
          const color = `#${r}${g}${b}`;
          const { brandForeground, brandStrong } = computeBrandColors(color);
          expect(wcagContrast(brandForeground, color), color).toBeGreaterThanOrEqual(4.5);
          expect(wcagContrast(brandStrong, "#ffffff"), color).toBeGreaterThanOrEqual(3);
        }
  });

  it("#777777: ni blanco ni #0a0a0a llegan a 4,5:1 y se usa negro puro", () => {
    expect(wcagContrast("#ffffff", "#777777")).toBeLessThan(4.5);
    expect(wcagContrast("#0a0a0a", "#777777")).toBeLessThan(4.5);
    expect(computeBrandColors("#777777").brandForeground).toBe("#000000");
  });

  it("normaliza mayúsculas y rechaza otros formatos", () => {
    expect(brandColorSchema.parse({ brandColor: "#1D4ED8" })).toEqual({ brandColor: "#1d4ed8" });
    for (const bad of ["#fff", "1d4ed8", "red", "#1d4ed8;}", " #1d4ed8", "#1d4ed8ff"]) {
      expect(brandColorSchema.safeParse({ brandColor: bad }).success, bad).toBe(false);
    }
  });
});
