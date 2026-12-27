/**
 * Estado y fechas de una suscripción (D-72, D-73). Única definición: la usan listado, detalle,
 * filtros, orden y extensión. Todo en días de calendario de Argentina; el `status` guardado solo
 * distingue `suspendida`, y el vencimiento no bloquea (pregunta K).
 */
import { ADMIN_TIME_ZONE, addDays, dayInZone, daysBetween, startOfDayInZone } from "./time";

export type SubscriptionState = "prueba" | "activa" | "prueba_vencida" | "vencida" | "suspendida";

export interface SubscriptionDates {
  status: string;
  trialEndsAt: Date;
  currentPeriodEnd: Date | null;
}

export interface SubscriptionSnapshot {
  state: SubscriptionState;
  /** Fecha vigente `YYYY-MM-DD` (último día incluido). */
  currentEnd: string;
  daysLeft: number;
}

export type ExtensionInput = { mode: "days" | "months"; value: number } | { mode: "date"; date: string };

export type ExtensionPlan =
  | { ok: true; currentEnd: string; base: string; newEnd: string; newDaysLeft: number; state: SubscriptionState }
  | { ok: false; field: "value" | "date"; message: string };

/** La fecha nueva no puede pasar de hoy más estos días (D-73). */
export const MAX_EXTENSION_DAYS = 3650;

export const argentinaDay = (value: Date) => dayInZone(value, ADMIN_TIME_ZONE);

/** Instante que se guarda para un día: su último milisegundo en Argentina (D-73). */
export const endOfArgentinaDay = (day: string) => new Date(startOfDayInZone(day, ADMIN_TIME_ZONE, 1).getTime() - 1);

function stateFor(status: string, hasPeriod: boolean, daysLeft: number): SubscriptionState {
  if (status === "suspendida") return "suspendida";
  if (hasPeriod) return daysLeft >= 0 ? "activa" : "vencida";
  return daysLeft >= 0 ? "prueba" : "prueba_vencida";
}

export function subscriptionSnapshot(subscription: SubscriptionDates, now: Date): SubscriptionSnapshot {
  const { status, trialEndsAt, currentPeriodEnd } = subscription;
  const currentEnd = argentinaDay(currentPeriodEnd ?? trialEndsAt);
  const daysLeft = daysBetween(argentinaDay(now), currentEnd);
  return { state: stateFor(status, currentPeriodEnd !== null, daysLeft), currentEnd, daysLeft };
}

/** Spec §4.1. */
export function daysLeftText(daysLeft: number): string {
  if (daysLeft >= 2) return `Quedan ${daysLeft} días`;
  if (daysLeft === 1) return "Queda 1 día";
  if (daysLeft === 0) return "Vence hoy";
  if (daysLeft === -1) return "Venció ayer";
  return `Venció hace ${-daysLeft} días`;
}

/** Mismo día del mes de destino, o el último si no existe (06.5). */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const target = month! - 1 + months;
  const lastDate = new Date(Date.UTC(year!, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year!, target, Math.min(date!, lastDate))).toISOString().slice(0, 10);
}

export const displayDay = (day: string) => day.split("-").reverse().join("/");

/** Calcula la fecha nueva sin guardar nada: la vista previa y la extensión usan lo mismo. */
export function planExtension(subscription: SubscriptionDates, input: ExtensionInput, now: Date): ExtensionPlan {
  const { currentEnd } = subscriptionSnapshot(subscription, now);
  const today = argentinaDay(now);
  const base = currentEnd > today ? currentEnd : today;
  const newEnd =
    "date" in input ? input.date : input.mode === "days" ? addDays(base, input.value) : addMonths(base, input.value);
  const field = input.mode === "date" ? "date" : "value";
  if (newEnd <= base) return { ok: false, field, message: `Elegí una fecha posterior al ${displayDay(base)}.` };
  const limit = addDays(today, MAX_EXTENSION_DAYS);
  if (newEnd > limit) return { ok: false, field, message: `La fecha no puede pasar del ${displayDay(limit)}.` };
  return {
    ok: true,
    currentEnd,
    base,
    newEnd,
    newDaysLeft: daysBetween(today, newEnd),
    state: stateFor(subscription.status, subscription.currentPeriodEnd !== null, daysBetween(today, newEnd)),
  };
}
