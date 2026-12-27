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

/** Instante de la hora local `HH:MM` del día `YYYY-MM-DD` en la zona del negocio. */
export function zonedTime(day: string, time: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(new TZDate(year!, month! - 1, date!, hours!, minutes!, timeZone).getTime());
}

/** Día `YYYY-MM-DD` que es ese instante en la zona del negocio. */
export function dayInZone(value: Date, timeZone: string): string {
  return toZonedIso(value, timeZone).slice(0, 10);
}

export function addDays(day: string, amount: number): string {
  return new Date(Date.parse(day) + amount * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado. Es del calendario, no depende de la zona. */
export function weekdayOf(day: string): number {
  return new Date(Date.parse(day)).getUTCDay();
}

/** Zona de todo lo que muestra y calcula el panel de super-admin (CA-04.2, etapa 9 §0). */
export const ADMIN_TIME_ZONE = "America/Argentina/Buenos_Aires";
