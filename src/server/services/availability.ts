import type { AvailabilityDto, AvailabilityQuery } from "@/contracts/public";
import { bookingWindow, computeAvailability, dayStatus, type AvailabilityProfessional } from "@/domain/availability";
import { addDays, daysBetween, startOfDayInZone, toZonedIso } from "@/domain/time";
import { notFound, validationError } from "../http/errors";
import { loadAgendas, loadCatalog, type BusinessRow, type Catalog, type Executor } from "../repos/public";

const CHUNK_DAYS = 14;

/**
 * Servicio y profesionales que entran en la consulta. Un id que no es de este negocio (o está
 * inactivo) es 404; un profesional del negocio que no hace el servicio es 400.
 */
export function selectProfessionals(catalog: Catalog, serviceId: string, choice: string) {
  const service = catalog.services.find((row) => row.id === serviceId);
  if (!service) throw notFound();
  if (choice !== "any" && !catalog.professionals.some((pro) => pro.id === choice)) throw notFound();
  if (choice !== "any" && !service.professionalIds.includes(choice)) {
    throw validationError({ professionalId: "Ese profesional no hace este servicio" });
  }
  const ids = choice === "any" ? service.professionalIds : [choice];
  return { service, professionals: catalog.professionals.filter((pro) => ids.includes(pro.id)) };
}

/** Agendas de toda la ventana de reserva: fuera de ella no hay huecos, así que no hace falta más. */
export function loadWindow(
  business: BusinessRow,
  professionals: Catalog["professionals"],
  now: Date,
  days: number,
  executor?: Executor,
  excludeAppointmentId?: string,
) {
  const { today } = bookingWindow(now, business.timeZone, business);
  return loadAgendas(
    business.id,
    professionals,
    startOfDayInZone(today, business.timeZone),
    startOfDayInZone(today, business.timeZone, days),
    executor,
    excludeAppointmentId,
  );
}

export function buildAvailability(
  business: BusinessRow,
  durationMin: number,
  professionals: AvailabilityProfessional[],
  now: Date,
  from: string,
  days: number,
): AvailabilityDto {
  const { timeZone } = business;
  const input = { now, timeZone, service: { durationMin }, settings: business, professionals };
  const requested = computeAvailability({ ...input, fromDate: from, days });

  // Primer día con huecos desde `from`, aunque caiga fuera del rango pedido.
  const { today, endDay } = bookingWindow(now, timeZone, business);
  let nextAvailableDate: string | null = null;
  for (let start = from > today ? from : today; start < endDay && !nextAvailableDate; start = addDays(start, CHUNK_DAYS)) {
    const span = Math.min(CHUNK_DAYS, daysBetween(start, endDay));
    const found = computeAvailability({ ...input, fromDate: start, days: span }).find((day) => day.slots.length > 0);
    nextAvailableDate = found?.date ?? null;
  }

  return {
    timeZone,
    days: requested.map((day) => ({
      date: day.date,
      status: dayStatus(day),
      freeCount: day.slots.length,
      slots: day.slots.map((slot) => ({
        startsAt: toZonedIso(slot.startsAt, timeZone),
        professionalIds: slot.professionalIds,
      })),
    })),
    nextAvailableDate,
  };
}

export async function getAvailability(business: BusinessRow, query: AvailabilityQuery, now = new Date()) {
  const { service, professionals } = selectProfessionals(
    await loadCatalog(business.id),
    query.serviceId,
    query.professionalId,
  );
  const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays);
  return buildAvailability(business, service.durationMin, agendas, now, query.from, query.days);
}
