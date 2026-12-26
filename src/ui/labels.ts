import type { businessCategories } from "@/contracts/business";

export const CATEGORY_LABELS: Record<(typeof businessCategories)[number], string> = {
  barberia: "Barbería",
  unas: "Uñas",
  pestanas_cejas: "Pestañas y cejas",
  estetica: "Estética",
  peluqueria: "Peluquería",
  otro: "Otro",
};

export const TIME_OFF_LABELS = {
  bloqueo: "Bloqueo",
  vacaciones: "Vacaciones",
  feriado: "Feriado",
} as const;
