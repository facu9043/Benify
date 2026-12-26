import { and, asc, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { CreateTimeOffInput, TimeOffDto } from "@/contracts/time-off";
import { startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { timeOff } from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import { getTimeZone } from "./business";
import { assertProfessionals } from "./professionals";

const toDto = (row: typeof timeOff.$inferSelect, timeZone: string): TimeOffDto => ({
  id: row.id,
  professionalId: row.professionalId,
  startsAt: toZonedIso(row.startsAt, timeZone),
  endsAt: toZonedIso(row.endsAt, timeZone),
  kind: row.kind,
  reason: row.reason,
});

/** `visibleTo`: undefined = todos; un id o null = los de ese profesional más los del negocio. */
export async function listTimeOff(businessId: string, from: string, to: string, visibleTo?: string | null) {
  const timeZone = await getTimeZone(businessId);
  const visibility =
    visibleTo === undefined
      ? undefined
      : visibleTo === null
        ? isNull(timeOff.professionalId)
        : or(isNull(timeOff.professionalId), eq(timeOff.professionalId, visibleTo));
  const rows = await db
    .select()
    .from(timeOff)
    .where(
      and(
        eq(timeOff.businessId, businessId),
        lt(timeOff.startsAt, startOfDayInZone(to, timeZone, 1)),
        gt(timeOff.endsAt, startOfDayInZone(from, timeZone)),
        visibility,
      ),
    )
    .orderBy(asc(timeOff.startsAt), asc(timeOff.id));
  return rows.map((row) => toDto(row, timeZone));
}

/**
 * `ownOnly`: undefined = el dueño; un id o null = un profesional, que solo toca su propia agenda
 * (HU-PRO-03). Un id de otro negocio sigue siendo 404.
 */
export async function createTimeOff(businessId: string, input: CreateTimeOffInput, ownOnly?: string | null) {
  if (input.professionalId) await assertProfessionals(businessId, [input.professionalId]);
  if (ownOnly !== undefined && (ownOnly === null || input.professionalId !== ownOnly)) {
    throw forbidden("Solo podés bloquear tu propia agenda.");
  }
  const timeZone = await getTimeZone(businessId);
  const range =
    "date" in input
      ? { startsAt: startOfDayInZone(input.date, timeZone), endsAt: startOfDayInZone(input.date, timeZone, 1) }
      : { startsAt: input.startsAt, endsAt: input.endsAt };
  const [row] = await db
    .insert(timeOff)
    .values({
      businessId,
      professionalId: input.professionalId,
      kind: input.kind,
      reason: input.reason ?? null,
      ...range,
    })
    .returning();
  return toDto(row!, timeZone);
}

export async function deleteTimeOff(businessId: string, id: string, ownOnly?: string | null) {
  const scoped = and(eq(timeOff.businessId, businessId), eq(timeOff.id, id));
  const [found] = await db.select({ professionalId: timeOff.professionalId }).from(timeOff).where(scoped);
  if (!found) throw notFound();
  if (ownOnly !== undefined && (ownOnly === null || found.professionalId !== ownOnly)) {
    throw forbidden("Solo podés quitar bloqueos de tu propia agenda.");
  }
  await db.delete(timeOff).where(scoped);
}
