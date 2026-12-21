import type { CSSProperties } from "react";

export type BrandColors = {
  brand: string | null | undefined;
  brandForeground: string | null | undefined;
  brandStrong: string | null | undefined;
};

export type BrandStyle = CSSProperties & {
  "--color-brand"?: string;
  "--color-brand-foreground"?: string;
  "--color-brand-strong"?: string;
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

/**
 * Variables CSS del color de marca para el contenedor raíz del negocio (D-09).
 * Los valores ya vienen calculados y validados por el servidor; acá solo se
 * comprueba el formato #rrggbb. Si alguno no es válido devuelve {} y la página
 * cae al valor por defecto (tinta), sin mezclar colores de marca con defaults.
 */
export function brandStyle({ brand, brandForeground, brandStrong }: BrandColors): BrandStyle {
  if (!isHexColor(brand) || !isHexColor(brandForeground) || !isHexColor(brandStrong)) {
    return {};
  }
  return {
    "--color-brand": brand.toLowerCase(),
    "--color-brand-foreground": brandForeground.toLowerCase(),
    "--color-brand-strong": brandStrong.toLowerCase(),
  };
}
