import { addDays, dayInZone, startOfDayInZone, weekdayOf, zonedTime } from "../time";

/** Motor de disponibilidad (docs/api/etapa-6.md §1). Puro: no lee la base ni el reloj. */

export interface AvailabilitySettings {
  slotIntervalMin: number;
  bufferMin: number;
  minAdvanceMin: number;
  maxAdvanceDays: number;
}

export interface AvailabilityProfessional {
  id: string;
  sortOrder: number;
  displayName: string;
  weekly: ReadonlyArray<{ weekday: number; start: string; end: string }>;
  /** Bloqueos propios y del negocio. */
  timeOff: ReadonlyArray<{ startsAt: Date; endsAt: Date }>;
  /** Turnos que ocupan (D-66). */
  busy: ReadonlyArray<{ startsAt: Date; occupiedUntil: Date }>;
}

export interface AvailabilityInput {
  now: Date;
  timeZone: string;
  /** `YYYY-MM-DD` en la zona del negocio. */
  fromDate: string;
  days: number;
  service: { durationMin: number };
  settings: AvailabilitySettings;
  professionals: ReadonlyArray<AvailabilityProfessional>;
}

export interface Slot {
  startsAt: Date;
  /** Profesionales libres en ese inicio, por `sortOrder` y nombre. */
  professionalIds: string[];
}

export interface DayAvailability {
  date: string;
  /** Algún profesional atiende ese día: tiene tramos no tapados del todo y el día está en la ventana. */
  attends: boolean;
  slots: Slot[];
}

const MINUTE = 60_000;

export interface Range {
  from: number;
  to: number;
}

const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to;

/** ¿Los bloqueos tapan el tramo entero? */
export function fullyCovered(interval: Range, blocks: Range[]): boolean {
  let covered = interval.from;
  for (const block of [...blocks].sort((a, b) => a.from - b.from)) {
    if (block.from > covered) break;
    covered = Math.max(covered, block.to);
  }
  return covered >= interval.to;
}

/** Límites de anticipación: `earliest` inclusivo, `latest` excluyente. */
export function bookingWindow(now: Date, timeZone: string, settings: AvailabilitySettings) {
  const today = dayInZone(now, timeZone);
  return {
    today,
    /** Primer día que ya queda fuera. */
    endDay: addDays(today, settings.maxAdvanceDays),
    earliest: new Date(now.getTime() + settings.minAdvanceMin * MINUTE),
    latest: startOfDayInZone(today, timeZone, settings.maxAdvanceDays),
  };
}

export function computeAvailability(input: AvailabilityInput): DayAvailability[] {
  const { now, timeZone, fromDate, days, service, settings } = input;
  const window = bookingWindow(now, timeZone, settings);
  const earliest = window.earliest.getTime();
  const latest = window.latest.getTime();
  const duration = service.durationMin * MINUTE;
  const occupied = duration + settings.bufferMin * MINUTE;
  const step = settings.slotIntervalMin * MINUTE;

  const professionals = [...input.professionals]
    .sort((a, b) => a.sortOrder - b.sortOrder || compareName(a, b))
    .map((pro) => ({
      id: pro.id,
      weekly: pro.weekly,
      timeOff: pro.timeOff.map((t) => ({ from: t.startsAt.getTime(), to: t.endsAt.getTime() })),
      busy: pro.busy.map((b) => ({ from: b.startsAt.getTime(), to: b.occupiedUntil.getTime() })),
    }));

  return Array.from({ length: days }, (_, offset) => {
    const date = addDays(fromDate, offset);
    if (date < window.today || date >= window.endDay) return { date, attends: false, slots: [] };

    const weekday = weekdayOf(date);
    const free = new Map<number, string[]>();
    let attends = false;

    for (const pro of professionals) {
      for (const tramo of pro.weekly) {
        if (tramo.weekday !== weekday) continue;
        const interval = {
          from: zonedTime(date, tramo.start, timeZone).getTime(),
          to: zonedTime(date, tramo.end, timeZone).getTime(),
        };
        const blocks = pro.timeOff.filter((block) => overlaps(block, interval));
        if (fullyCovered(interval, blocks)) continue;
        attends = true;
        const busy = pro.busy.filter((turn) => overlaps(turn, interval));

        // La grilla se cuenta desde el inicio del tramo; duración + buffer tienen que caber enteros.
        for (let start = interval.from; start + occupied <= interval.to; start += step) {
          if (start < earliest || start >= latest) continue;
          const serviceRange = { from: start, to: start + duration };
          const occupiedRange = { from: start, to: start + occupied };
          if (blocks.some((block) => overlaps(serviceRange, block))) continue;
          if (busy.some((turn) => overlaps(occupiedRange, turn))) continue;
          const ids = free.get(start);
          if (ids) ids.push(pro.id);
          else free.set(start, [pro.id]);
        }
      }
    }

    const slots = [...free]
      .sort(([a], [b]) => a - b)
      .map(([start, professionalIds]) => ({ startsAt: new Date(start), professionalIds }));
    return { date, attends, slots };
  });
}

/** `closed`: nadie atiende; `full`: atienden pero no queda lugar. */
export function dayStatus(day: DayAvailability): "open" | "full" | "closed" {
  if (day.slots.length > 0) return "open";
  return day.attends ? "full" : "closed";
}

const compareName = (a: { id: string; displayName: string }, b: { id: string; displayName: string }) =>
  a.displayName.localeCompare(b.displayName, "es-AR") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Orden de asignación con "cualquiera" (decisión 21): menos turnos ese día, después
 * orden alfabético y después id. `dayStart`/`dayEnd` delimitan el día en la zona del negocio.
 */
export function rankByLoad(
  professionals: ReadonlyArray<AvailabilityProfessional>,
  candidateIds: ReadonlyArray<string>,
  dayStart: Date,
  dayEnd: Date,
): string[] {
  const load = (pro: AvailabilityProfessional) =>
    pro.busy.filter((b) => b.startsAt >= dayStart && b.startsAt < dayEnd).length;
  return professionals
    .filter((pro) => candidateIds.includes(pro.id))
    .map((pro) => ({ pro, load: load(pro) }))
    .sort((a, b) => a.load - b.load || compareName(a.pro, b.pro))
    .map(({ pro }) => pro.id);
}

export type SlotProblem = "outside_window" | "outside_hours" | "taken";

/**
 * ¿Se puede reservar exactamente ese inicio? Si no, por qué. El motivo se decide recalculando sin
 * turnos: si ahí aparece, lo que falta es lugar.
 */
export function checkStart(
  input: Omit<AvailabilityInput, "fromDate" | "days">,
  startsAt: Date,
): { ok: true; professionalIds: string[] } | { ok: false; reason: SlotProblem } {
  const window = bookingWindow(input.now, input.timeZone, input.settings);
  if (startsAt < window.earliest || startsAt >= window.latest) return { ok: false, reason: "outside_window" };

  const fromDate = dayInZone(startsAt, input.timeZone);
  const find = (professionals: AvailabilityInput["professionals"]) =>
    computeAvailability({ ...input, professionals, fromDate, days: 1 })[0]!.slots.find(
      (slot) => slot.startsAt.getTime() === startsAt.getTime(),
    );

  const slot = find(input.professionals);
  if (slot) return { ok: true, professionalIds: slot.professionalIds };
  return { ok: false, reason: find(input.professionals.map((p) => ({ ...p, busy: [] }))) ? "taken" : "outside_hours" };
}
