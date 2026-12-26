import type { PublicBusinessDto } from "@/contracts/public";
import { WEEK_ORDER, WEEKDAYS } from "./format";
import { diaDe, horaDe } from "./reserva";

type Semana = PublicBusinessDto["weeklySummary"];

/** "09:00 a 13:00 y 14:00 a 19:00" */
export function tramosTexto(tramos: [string, string][]): string {
  const partes = tramos.map(([desde, hasta]) => `${desde} a ${hasta}`);
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;
}

/** Día de la semana (0 = domingo) de una fecha `AAAA-MM-DD`. */
const diaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

/** Filas de la tabla de horarios, de lunes a domingo, con el día de hoy marcado. */
export function filasHorario(semana: Semana, ahora: Date) {
  const hoy = diaSemana(diaDe(ahora));
  return WEEK_ORDER.map((weekday) => {
    const tramos = semana.find((d) => d.weekday === weekday)?.ranges ?? [];
    return { weekday, nombre: WEEKDAYS[weekday], hoy: weekday === hoy, texto: tramos.length ? tramosTexto(tramos) : null };
  });
}

/**
 * Una línea sobre el horario de hoy, o null si hoy no atiende o ya cerró.
 * Se calcula con la unión de los horarios del equipo, en hora de Argentina.
 */
export function estadoDeHoy(semana: Semana, ahora: Date): string | null {
  const tramos = semana.find((d) => d.weekday === diaSemana(diaDe(ahora)))?.ranges ?? [];
  if (tramos.length === 0) return null;
  const hora = horaDe(ahora);
  const abre = tramos[0]![0];
  const cierra = tramos.at(-1)![1];
  if (hora >= cierra) return null;
  if (hora < abre) return `Hoy abre a las ${abre}`;
  const abierto = tramos.some(([desde, hasta]) => hora >= desde && hora < hasta);
  if (abierto) return `Abierto hoy hasta las ${cierra}`;
  const vuelve = tramos.find(([desde]) => desde > hora);
  return vuelve ? `Hoy vuelve a abrir a las ${vuelve[0]}` : null;
}
