import type { BookingClosedReason, PublicBusinessDto } from "@/contracts/public";
import { computeAvailability, rankByLoad, bookingWindow } from "@/domain/availability";
import { isArMobile } from "@/domain/phone";
import { startOfDayInZone, toZonedIso } from "@/domain/time";
import { bookingUnavailable, notFound } from "../http/errors";
import { findBusinessBySlug, loadAgendas, loadCatalog, type BusinessRow, type Catalog } from "../repos/public";

const NEXT_SLOT_DAYS = 14;

/**
 * Negocio del slug y por qué no toma reservas, si no las toma. El fin de la prueba no bloquea;
 * `suspendida` sí (pregunta K).
 */
export async function resolvePublicBusiness(slug: string) {
  const found = await findBusinessBySlug(slug);
  if (!found) throw notFound();
  const { business, status } = found;
  return { business, closedReason: closedReasonOf(business, status) };
}

/** Por qué el negocio no toma reservas online, o null si las toma (también lo usa la gestión). */
export function closedReasonOf(
  business: Pick<BusinessRow, "publishedAt" | "onlineBookingEnabled">,
  status: string | null,
): BookingClosedReason | null {
  if (!business.publishedAt || status === "suspendida") return "unavailable";
  return business.onlineBookingEnabled ? null : "paused";
}

export async function requireBookableBusiness(slug: string): Promise<BusinessRow> {
  const { business, closedReason } = await resolvePublicBusiness(slug);
  if (closedReason) throw bookingUnavailable();
  return business;
}

/** Unión de los tramos de todos los profesionales, por día. Tramos que se tocan se juntan. */
export function summarizeWeek(
  weekly: ReadonlyArray<{ weekday: number; start: string; end: string }>,
): PublicBusinessDto["weeklySummary"] {
  const days = new Map<number, [string, string][]>();
  for (const { weekday, start, end } of [...weekly].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start))) {
    const ranges = days.get(weekday) ?? [];
    days.set(weekday, ranges);
    const last = ranges.at(-1);
    if (last && start <= last[1]) {
      if (end > last[1]) last[1] = end;
    } else ranges.push([start, end]);
  }
  return [...days].map(([weekday, ranges]) => ({ weekday, ranges }));
}

/** Primer hueco del primer servicio reservable, con "cualquiera". */
async function nextFreeSlot(
  business: BusinessRow,
  catalog: Catalog,
  agendas: Awaited<ReturnType<typeof loadAgendas>>,
  now: Date,
): Promise<PublicBusinessDto["nextFreeSlot"]> {
  const service = catalog.services.find((row) => row.professionalIds.length > 0);
  if (!service) return null;
  const professionals = agendas.filter((pro) => service.professionalIds.includes(pro.id));
  const { timeZone } = business;
  const day = computeAvailability({
    now,
    timeZone,
    fromDate: bookingWindow(now, timeZone, business).today,
    days: NEXT_SLOT_DAYS,
    service,
    settings: business,
    professionals,
  }).find((candidate) => candidate.slots.length > 0);
  if (!day) return null;
  const slot = day.slots[0]!;
  const [professionalId] = rankByLoad(
    professionals,
    slot.professionalIds,
    startOfDayInZone(day.date, timeZone),
    startOfDayInZone(day.date, timeZone, 1),
  );
  return { startsAt: toZonedIso(slot.startsAt, timeZone), serviceId: service.id, professionalId: professionalId! };
}

/** Datos de la página pública. La usa la API y puede usarla el render en servidor. */
export async function getPublicBusiness(slug: string, now = new Date()): Promise<PublicBusinessDto> {
  const { business, closedReason } = await resolvePublicBusiness(slug);
  const catalog = await loadCatalog(business.id);
  const { today } = bookingWindow(now, business.timeZone, business);
  const agendas = await loadAgendas(
    business.id,
    catalog.professionals,
    startOfDayInZone(today, business.timeZone),
    startOfDayInZone(today, business.timeZone, NEXT_SLOT_DAYS),
  );
  const offering = new Set(catalog.services.flatMap((row) => row.professionalIds));

  return {
    slug: business.slug,
    name: business.name,
    category: business.category,
    description: business.description,
    address: business.address,
    phone: business.phone,
    whatsapp: business.whatsapp && isArMobile(business.whatsapp) ? business.whatsapp : null,
    instagram: business.instagram,
    logoUrl: business.logoUrl,
    coverUrl: business.coverUrl,
    brand: {
      brandColor: business.brandColor,
      brandForeground: business.brandForeground,
      brandStrong: business.brandStrong,
    },
    timeZone: business.timeZone,
    weeklySummary: summarizeWeek(agendas.flatMap((pro) => pro.weekly)),
    services: catalog.services.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      durationMin: row.durationMin,
      priceCents: business.showPrices ? row.priceCents : null,
      professionalIds: row.professionalIds,
    })),
    professionals: catalog.professionals
      .filter((pro) => offering.has(pro.id))
      .map((pro) => ({ id: pro.id, displayName: pro.displayName, photoUrl: pro.photoUrl })),
    showPrices: business.showPrices,
    bookingOpen: closedReason === null,
    bookingClosedReason: closedReason,
    nextFreeSlot: closedReason ? null : await nextFreeSlot(business, catalog, agendas, now),
  };
}
