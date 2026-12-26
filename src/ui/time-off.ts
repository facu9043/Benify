import { TZDate } from "@date-fns/tz";
import type { TimeOffDto } from "@/contracts/time-off";
import { startOfDayInZone, toZonedIso } from "@/domain/time";
import { businessDay, formatDay, formatTime, TIME_ZONE } from "./format";

export type TimeOffMode = "horas" | "dia" | "vacaciones" | "feriado";

export interface TimeOffDraft {
  mode: TimeOffMode;
  professionalId: string | null;
  date: string;
  start: string;
  end: string;
  to: string;
  reason: string;
}

/** Instante ISO con offset para una fecha y hora del negocio. */
export function zonedInstant(day: string, time: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return new TZDate(y, m - 1, d, hh, mm, TIME_ZONE).toISOString();
}

/** Cuerpo de POST /panel/time-off según lo que eligió la persona. */
export function timeOffBody(draft: TimeOffDraft): Record<string, unknown> {
  const reason = draft.reason.trim() || null;
  switch (draft.mode) {
    case "horas":
      return {
        professionalId: draft.professionalId,
        startsAt: zonedInstant(draft.date, draft.start),
        endsAt: zonedInstant(draft.date, draft.end),
        kind: "bloqueo",
        reason,
      };
    case "dia":
      return { professionalId: draft.professionalId, allDay: true, date: draft.date, kind: "bloqueo", reason };
    case "vacaciones":
      return {
        professionalId: draft.professionalId,
        startsAt: toZonedIso(startOfDayInZone(draft.date, TIME_ZONE), TIME_ZONE),
        endsAt: toZonedIso(startOfDayInZone(draft.to, TIME_ZONE, 1), TIME_ZONE),
        kind: "vacaciones",
        reason,
      };
    case "feriado":
      return { professionalId: null, allDay: true, date: draft.date, kind: "feriado", reason };
  }
}

/** "mié 14 ene", "lun 11 ene al dom 17 ene" o "mié 14 ene, 13:00 a 14:00". */
export function describeTimeOff(item: Pick<TimeOffDto, "startsAt" | "endsAt">): string {
  const start = new Date(item.startsAt);
  const end = new Date(item.endsAt);
  const startDay = businessDay(start);
  const lastMoment = new Date(end.getTime() - 1);
  const endDay = businessDay(lastMoment);
  const fullDays = formatTime(start) === "00:00" && formatTime(end) === "00:00";
  if (fullDays) {
    return startDay === endDay ? `${formatDay(start)}, todo el día` : `${formatDay(start)} al ${formatDay(lastMoment)}`;
  }
  if (startDay === businessDay(end)) return `${formatDay(start)}, ${formatTime(start)} a ${formatTime(end)}`;
  return `${formatDay(start)} ${formatTime(start)} al ${formatDay(end)} ${formatTime(end)}`;
}
