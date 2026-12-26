import { and, asc, eq } from "drizzle-orm";
import type { WeeklyInterval } from "@/domain/schedule";
import { db } from "../db/client";
import { professional, weeklySchedule } from "../db/schema";
import { notFound } from "../http/errors";

const ofProfessional = (businessId: string, professionalId: string) =>
  and(eq(weeklySchedule.businessId, businessId), eq(weeklySchedule.professionalId, professionalId));

export async function getWeeklySchedule(businessId: string, professionalId: string): Promise<WeeklyInterval[]> {
  const rows = await db
    .select()
    .from(weeklySchedule)
    .where(ofProfessional(businessId, professionalId))
    .orderBy(asc(weeklySchedule.weekday), asc(weeklySchedule.startTime));
  return rows.map((row) => ({ weekday: row.weekday, start: row.startTime.slice(0, 5), end: row.endTime.slice(0, 5) }));
}

export async function replaceWeeklySchedule(businessId: string, professionalId: string, weekly: WeeklyInterval[]) {
  await db.transaction(async (tx) => {
    // El bloqueo del profesional serializa dos reemplazos simultáneos.
    const [pro] = await tx
      .select({ id: professional.id })
      .from(professional)
      .where(and(eq(professional.businessId, businessId), eq(professional.id, professionalId)))
      .for("update");
    if (!pro) throw notFound();
    await tx.delete(weeklySchedule).where(ofProfessional(businessId, professionalId));
    if (weekly.length > 0) {
      await tx.insert(weeklySchedule).values(
        weekly.map(({ weekday, start, end }) => ({
          businessId,
          professionalId,
          weekday,
          startTime: start,
          endTime: end,
        })),
      );
    }
  });
}
