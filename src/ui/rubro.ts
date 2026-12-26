import { Eye, Flower2, MirrorRound, PaintbrushVertical, Scissors, Store, type LucideIcon } from "lucide-react";
import type { businessCategories } from "@/contracts/business";

/** DIR-04: un ícono por rubro. Mapeo documentado en docs/design/direccion-de-arte.md. */
export const CATEGORY_ICONS: Record<(typeof businessCategories)[number], LucideIcon> = {
  barberia: Scissors,
  unas: PaintbrushVertical,
  pestanas_cejas: Eye,
  estetica: Flower2,
  peluqueria: MirrorRound,
  otro: Store,
};
