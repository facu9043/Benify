import { TZDate } from "@date-fns/tz";

/** 00:00 del día `YYYY-MM-DD` (más `addDays`) en la zona del negocio. */
export function startOfDayInZone(day: string, timeZone: string, addDays = 0): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(new TZDate(year!, month! - 1, date! + addDays, timeZone).getTime());
}

/** ISO 8601 con el offset de la zona del negocio. */
export function toZonedIso(value: Date, timeZone: string): string {
  return new TZDate(value.getTime(), timeZone).toISOString();
}

/** Días entre dos fechas `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}
