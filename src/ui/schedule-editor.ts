import type { WeeklyInterval } from "@/domain/schedule";
import { WEEK_ORDER } from "./format";

export interface Tramo {
  key: string;
  start: string;
  end: string;
}

export type WeekDraft = Record<number, Tramo[]>;

const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

let counter = 0;
export const newKey = () => `t${(counter += 1)}`;

export function emptyWeek(): WeekDraft {
  return { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
}

export function toDraft(weekly: readonly WeeklyInterval[]): WeekDraft {
  const week = emptyWeek();
  for (const interval of weekly) {
    week[interval.weekday]!.push({ key: newKey(), start: interval.start, end: interval.end });
  }
  for (const day of WEEK_ORDER) week[day]!.sort((a, b) => a.start.localeCompare(b.start));
  return week;
}

/** Lista para la API y, en el mismo orden, la clave de cada tramo (para ubicar `weekly.N`). */
export function fromDraft(week: WeekDraft): { weekly: WeeklyInterval[]; keys: string[] } {
  const weekly: WeeklyInterval[] = [];
  const keys: string[] = [];
  for (const day of WEEK_ORDER) {
    for (const tramo of week[day] ?? []) {
      weekly.push({ weekday: day, start: tramo.start, end: tramo.end });
      keys.push(tramo.key);
    }
  }
  return { weekly, keys };
}

/** Todos los problemas a la vez (el servidor informa solo el primero). Clave del tramo -> mensaje. */
export function validateDraft(week: WeekDraft): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const day of WEEK_ORDER) {
    const tramos = week[day] ?? [];
    tramos.forEach((tramo, index) => {
      if (!HHMM.test(tramo.start) || !HHMM.test(tramo.end)) {
        problems[tramo.key] = "Completá la hora de inicio y la de fin.";
      } else if (tramo.start >= tramo.end) {
        problems[tramo.key] = "El fin tiene que ser después del inicio. Un tramo no puede pasar la medianoche.";
      } else {
        const clash = tramos
          .slice(0, index)
          .find((other) => HHMM.test(other.start) && HHMM.test(other.end) && tramo.start < other.end && other.start < tramo.end);
        if (clash) problems[tramo.key] = `Se superpone con el tramo de ${clash.start} a ${clash.end}.`;
      }
    });
  }
  return problems;
}

/** Errores del servidor (`weekly.3`) llevados a la clave del tramo. */
export function serverProblems(fields: Record<string, string>, keys: readonly string[]): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const [path, message] of Object.entries(fields)) {
    const match = /^weekly\.(\d+)/.exec(path);
    const key = match ? keys[Number(match[1])] : undefined;
    if (key) problems[key] = message;
  }
  return problems;
}

/** Siguiente tramo sugerido: una hora después del último, o 09:00 a 13:00 si el día está vacío. */
export function suggestTramo(tramos: readonly Tramo[]): Tramo {
  const last = [...tramos].sort((a, b) => a.start.localeCompare(b.start)).at(-1);
  if (!last || !HHMM.test(last.end)) return { key: newKey(), start: "09:00", end: "13:00" };
  const [h] = last.end.split(":").map(Number) as [number];
  const start = Math.min(h + 1, 22);
  const end = Math.min(start + 4, 23);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { key: newKey(), start: `${pad(start)}:00`, end: end === 23 ? "23:00" : `${pad(end)}:00` };
}
