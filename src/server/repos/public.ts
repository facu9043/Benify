import { and, asc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { OCCUPYING_STATUSES } from "@/domain/appointment-status";
import type { AvailabilityProfessional } from "@/domain/availability";
import { db } from "../db/client";
import {
  appointment,
  business,
  professional,
  service,
  serviceProfessional,
  subscription,
  timeOff,
  weeklySchedule,
} from "../db/schema";

/** Consultas de la API pública. Todo sale filtrado por el negocio que resolvió el slug. */

export type Executor = Pick<typeof db, "select">;
export type BusinessRow = typeof business.$inferSelect;

/** Solo existencia, sin traer datos del negocio. Usa el índice único sobre `lower(slug)`. */
export async function slugIsInUse(slug: string): Promise<boolean> {
  const rows = await db
    .select({ one: sql<number>`1` })
    .from(business)
    .where(sql`lower(${business.slug}) = ${slug}`)
    .limit(1);
  return rows.length > 0;
}

export async function findBusinessBySlug(slug: string) {
  const normalized = slug.toLowerCase();
  // Lo que no puede ser un slug no llega a la base (un NUL en la consulta daría 500).
  if (!/^[a-z0-9-]{3,40}$/.test(normalized)) return null;
  const [row] = await db
    .select({ business, status: subscription.status })
    .from(business)
    .leftJoin(subscription, eq(subscription.businessId, business.id))
    .where(sql`lower(${business.slug}) = ${normalized}`);
  return row ?? null;
}

export interface Catalog {
  /** Activos, en el orden de la página; `professionalIds` solo de profesionales activos. */
  services: (typeof service.$inferSelect & { professionalIds: string[] })[];
  /** Activos, hagan o no algún servicio. */
  professionals: (typeof professional.$inferSelect)[];
}

export async function loadCatalog(businessId: string, executor: Executor = db): Promise<Catalog> {
  const services = await executor
    .select()
    .from(service)
    .where(and(eq(service.businessId, businessId), eq(service.active, true)))
    .orderBy(asc(service.sortOrder), asc(service.name), asc(service.id));
  const professionals = await executor
    .select()
    .from(professional)
    .where(and(eq(professional.businessId, businessId), eq(professional.active, true)))
    .orderBy(asc(professional.sortOrder), asc(professional.displayName), asc(professional.id));
  const links = await executor
    .select()
    .from(serviceProfessional)
    .where(eq(serviceProfessional.businessId, businessId));
  return {
    professionals,
    services: services.map((row) => ({
      ...row,
      professionalIds: professionals
        .filter((pro) => links.some((link) => link.serviceId === row.id && link.professionalId === pro.id))
        .map((pro) => pro.id),
    })),
  };
}

/** Horarios, bloqueos y turnos que ocupan (D-66) de esos profesionales entre `from` y `to`. */
export async function loadAgendas(
  businessId: string,
  professionals: Catalog["professionals"],
  from: Date,
  to: Date,
  executor: Executor = db,
  /** Al reprogramar, el propio turno no ocupa lugar. */
  excludeAppointmentId?: string,
): Promise<AvailabilityProfessional[]> {
  if (professionals.length === 0) return [];
  const ids = professionals.map((pro) => pro.id);
  const weekly = await executor
    .select()
    .from(weeklySchedule)
    .where(and(eq(weeklySchedule.businessId, businessId), inArray(weeklySchedule.professionalId, ids)))
    .orderBy(asc(weeklySchedule.weekday), asc(weeklySchedule.startTime));
  const blocks = await executor
    .select()
    .from(timeOff)
    .where(
      and(
        eq(timeOff.businessId, businessId),
        or(isNull(timeOff.professionalId), inArray(timeOff.professionalId, ids)),
        lt(timeOff.startsAt, to),
        gt(timeOff.endsAt, from),
      ),
    );
  const turns = await executor
    .select({
      professionalId: appointment.professionalId,
      startsAt: appointment.startsAt,
      occupiedUntil: appointment.occupiedUntil,
    })
    .from(appointment)
    .where(
      and(
        eq(appointment.businessId, businessId),
        inArray(appointment.professionalId, ids),
        inArray(appointment.status, [...OCCUPYING_STATUSES]),
        excludeAppointmentId ? ne(appointment.id, excludeAppointmentId) : undefined,
        lt(appointment.startsAt, to),
        gt(appointment.occupiedUntil, from),
      ),
    );
  return professionals.map((pro) => ({
    id: pro.id,
    sortOrder: pro.sortOrder,
    displayName: pro.displayName,
    weekly: weekly
      .filter((row) => row.professionalId === pro.id)
      .map((row) => ({ weekday: row.weekday, start: row.startTime.slice(0, 5), end: row.endTime.slice(0, 5) })),
    timeOff: blocks.filter((row) => row.professionalId === null || row.professionalId === pro.id),
    busy: turns.filter((row) => row.professionalId === pro.id),
  }));
}
