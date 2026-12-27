import { fullyCovered, type Range } from "./availability";
import { addDays, dayInZone, weekdayOf, zonedTime } from "./time";

/** Reglas del turno cargado o movido desde el panel (spec etapa 8, 02.4 a 02.8). */

export interface WeeklyRow {
  weekday: number;
  start: string;
  end: string;
}

/** ¿El turno (sin el descanso) queda entero dentro del horario de atención? */
export function withinWorkingHours(weekly: ReadonlyArray<WeeklyRow>, startsAt: Date, endsAt: Date, timeZone: string) {
  const first = dayInZone(startsAt, timeZone);
  const ranges: Range[] = [first, addDays(first, 1)].flatMap((date) =>
    weekly
      .filter((row) => row.weekday === weekdayOf(date))
      .map((row) => ({
        from: zonedTime(date, row.start, timeZone).getTime(),
        to: zonedTime(date, row.end, timeZone).getTime(),
      })),
  );
  return fullyCovered({ from: startsAt.getTime(), to: endsAt.getTime() }, ranges);
}

export const overlapping = <T extends { startsAt: Date; endsAt: Date }>(blocks: ReadonlyArray<T>, from: Date, to: Date) =>
  blocks.filter((block) => block.startsAt < to && from < block.endsAt);
