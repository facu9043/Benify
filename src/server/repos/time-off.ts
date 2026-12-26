import { and, asc, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { CreateTimeOffInput, TimeOffDto } from "@/contracts/time-off";
import { startOfDayInZone, toZonedIso } from "@/domain/time";
import { canDeleteTimeOff, type TimeOffViewer } from "@/domain/time-off";
import { db } from "../db/client";
import { timeOff } from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import { getTimeZone } from "./business";
import { assertProfessionals } from "./professionals";

const toDto = (row: typeof timeOff.$inferSelect, timeZone: string, viewer: TimeOffViewer): TimeOffDto => ({
  id: row.id,
  professionalId: row.professionalId,
  startsAt: toZonedIso(row.startsAt, timeZone),
  endsAt: toZonedIso(row.endsAt, timeZone),
  kind: row.kind,
  reason: row.reason,
  canDelete: canDeleteTimeOff(viewer, row),
});

/** El dueño ve todos; un profesional, los de su agenda más los del negocio. */
export async function listTimeOff(businessId: string, from: string, to: string, viewer: TimeOffViewer) {
  const timeZone = await getTimeZone(businessId);
  const visibility =
    viewer.role === "dueno"
      ? undefined
      : viewer.professionalId === null
        ? isNull(timeOff.professionalId)
        : or(isNull(timeOff.professionalId), eq(timeOff.professionalId, viewer.professionalId));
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
  return rows.map((row) => toDto(row, timeZone, viewer));
}

/** Un profesional solo bloquea su propia agenda (HU-PRO-03). Un id de otro negocio sigue siendo 404. */
export async function createTimeOff(businessId: string, input: CreateTimeOffInput, viewer: TimeOffViewer) {
  if (input.professionalId) await assertProfessionals(businessId, [input.professionalId]);
  if (viewer.role !== "dueno" && (viewer.professionalId === null || input.professionalId !== viewer.professionalId)) {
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
      createdBy: viewer.userId,
      ...range,
    })
    .returning();
  return toDto(row!, timeZone, viewer);
}

export async function deleteTimeOff(businessId: string, id: string, viewer: TimeOffViewer) {
  const scoped = and(eq(timeOff.businessId, businessId), eq(timeOff.id, id));
  const [found] = await db
    .select({ professionalId: timeOff.professionalId, createdBy: timeOff.createdBy })
    .from(timeOff)
    .where(scoped);
  if (!found) throw notFound();
  if (!canDeleteTimeOff(viewer, found)) throw forbidden("Solo podés quitar bloqueos que cargaste vos.");
  await db.delete(timeOff).where(scoped);
}
