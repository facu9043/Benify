import { checkStart, rankByLoad, type AvailabilityProfessional } from "@/domain/availability";
import { dayInZone, startOfDayInZone } from "@/domain/time";
import { outsideBookingWindow, outsideWorkingHours } from "../http/errors";
import type { BusinessRow } from "../repos/public";

/**
 * Anticipación y horario del inicio pedido (422). Devuelve los profesionales libres, ordenados por
 * menor carga del día; la lista vacía significa que el hueco está tomado. La usan la reserva y la
 * reprogramación: las reglas son las mismas.
 */
export function freeProfessionals(
  business: BusinessRow,
  service: { durationMin: number },
  agendas: AvailabilityProfessional[],
  startsAt: Date,
  now: Date,
): string[] {
  const { timeZone } = business;
  const check = checkStart({ now, timeZone, service, settings: business, professionals: agendas }, startsAt);
  if (!check.ok) {
    if (check.reason === "outside_window") throw outsideBookingWindow();
    if (check.reason === "outside_hours") throw outsideWorkingHours();
    return [];
  }
  const day = dayInZone(startsAt, timeZone);
  return rankByLoad(
    agendas,
    check.professionalIds,
    startOfDayInZone(day, timeZone),
    startOfDayInZone(day, timeZone, 1),
  );
}
