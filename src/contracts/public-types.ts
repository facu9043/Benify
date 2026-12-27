import type { businessCategories } from "./business";
import type { ApiErrorBody } from "./errors";

/** Respuestas de la API pública (docs/api/etapa-6.md §2). */

export type PublicBusinessCategory = (typeof businessCategories)[number];
export type BookingClosedReason = "paused" | "unavailable";

export interface PublicServiceDto {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  /** null cuando el negocio oculta los precios. 0 = "Consultar". */
  priceCents: number | null;
  professionalIds: string[];
}

export interface PublicBusinessDto {
  slug: string;
  name: string;
  category: PublicBusinessCategory;
  description: string | null;
  address: string | null;
  phone: string | null;
  /** Solo celulares (`+549…`): un fijo no lleva botón de WhatsApp. */
  whatsapp: string | null;
  instagram: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  brand: { brandColor: string; brandForeground: string; brandStrong: string };
  timeZone: string;
  /** Solo los días que se atiende; 0 = domingo. */
  weeklySummary: { weekday: number; ranges: [string, string][] }[];
  services: PublicServiceDto[];
  professionals: { id: string; displayName: string; photoUrl: string | null }[];
  showPrices: boolean;
  bookingOpen: boolean;
  bookingClosedReason: BookingClosedReason | null;
  nextFreeSlot: { startsAt: string; serviceId: string; professionalId: string } | null;
}

export interface AvailabilityDto {
  timeZone: string;
  days: {
    date: string;
    status: "open" | "full" | "closed";
    freeCount: number;
    slots: { startsAt: string; professionalIds: string[] }[];
  }[];
  nextAvailableDate: string | null;
}

export interface PublicAppointmentDto {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  service: { id: string; name: string; durationMin: number; priceCents: number | null };
  professional: { id: string; displayName: string };
  business: { name: string; address: string | null; phone: string | null; whatsapp: string | null };
  emailSent: boolean;
  /** `/gestion/{token}`. null en el reintento idempotente (D-52). */
  manageUrl: string | null;
}

/** 409 `SLOT_TAKEN`: trae la disponibilidad del día pedido para no perder los datos cargados. */
export interface SlotTakenBody extends ApiErrorBody {
  availability: AvailabilityDto;
}
