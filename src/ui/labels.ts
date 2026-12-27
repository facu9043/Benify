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

/** Plural de la ventana Suspender (revisión v1 §C). */
export function turnosEnPie(confirmados: number): string {
  if (confirmados <= 0) return "no hay turnos confirmados de hoy en adelante";
  return confirmados === 1 ? "1 confirmado de hoy en adelante" : `${confirmados} confirmados de hoy en adelante`;
}
