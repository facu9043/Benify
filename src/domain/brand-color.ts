import { clampChroma, converter, formatHex, wcagContrast } from "culori";

const WHITE = "#ffffff";
const INK = "#0a0a0a";
const BLACK = "#000000";
const TEXT_MIN = 4.5;
const UI_MIN = 3;
const LIGHTNESS_STEP = 0.01;

const toOklch = converter("oklch");

export interface BrandColors {
  brandColor: string;
  brandForeground: string;
  brandStrong: string;
  contrast: { foregroundOnBrand: number; brandOnWhite: number; strongOnWhite: number };
  adjusted: boolean;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function pickForeground(brandColor: string): string {
  const best = wcagContrast(WHITE, brandColor) >= wcagContrast(INK, brandColor) ? WHITE : INK;
  // Entre blanco y tinta hay una franja de grises y medios (p. ej. #777777) donde ninguno llega
  // a 4,5:1. Ahí solo alcanza el negro puro.
  return wcagContrast(best, brandColor) >= TEXT_MIN ? best : BLACK;
}

function strengthen(brandColor: string): string {
  if (wcagContrast(brandColor, WHITE) >= UI_MIN) return brandColor;
  const base = toOklch(brandColor)!;
  for (let lightness = base.l - LIGHTNESS_STEP; lightness > 0; lightness -= LIGHTNESS_STEP) {
    const candidate = formatHex(clampChroma({ ...base, l: lightness }, "oklch"));
    if (wcagContrast(candidate, WHITE) >= UI_MIN) return candidate;
  }
  return BLACK;
}

/** Recibe un color ya validado como `#rrggbb`. */
export function computeBrandColors(input: string): BrandColors {
  const brandColor = input.toLowerCase();
  const brandForeground = pickForeground(brandColor);
  const brandStrong = strengthen(brandColor);
  return {
    brandColor,
    brandForeground,
    brandStrong,
    contrast: {
      foregroundOnBrand: round2(wcagContrast(brandForeground, brandColor)),
      brandOnWhite: round2(wcagContrast(brandColor, WHITE)),
      strongOnWhite: round2(wcagContrast(brandStrong, WHITE)),
    },
    adjusted: brandStrong !== brandColor,
  };
}
