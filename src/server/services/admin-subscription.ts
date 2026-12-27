import { desc, eq } from "drizzle-orm";
import type { ExtendInput, ReactivateResultDto, SubscriptionChangeDto, SuspendResultDto } from "@/contracts/admin";
import {
  argentinaDay,
  endOfArgentinaDay,
  planExtension,
  subscriptionSnapshot,
  type SubscriptionDates,
  type SubscriptionSnapshot,
} from "@/domain/subscription-state";
import type { OwnerNotificationContent } from "@/contracts/owner-notifications";
import { daysBetween } from "@/domain/time";
import { db } from "../db/client";
import { freeExtension, subscription } from "../db/schema";
import { businessNotFound, datesChanged, validationError } from "../http/errors";
import { writeAudit } from "../repos/audit";
import { createOwnerNotification, noticeKey } from "../repos/owner-notifications";

/**
 * Acciones del super-admin sobre una suscripción. Cada una bloquea la fila, cambia y audita en la
 * misma transacción (D-74): si la auditoría no se puede guardar, el cambio no se hace (08.8).
 */

/** D-75: dentro de este plazo, repetir la misma extensión no la suma dos veces. */
export const RETRY_WINDOW_MS = 10 * 60 * 1000;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface Admin {
  userId: string;
}

async function lockSubscription(tx: Transaction, businessId: string) {
  const [row] = await tx.select().from(subscription).where(eq(subscription.businessId, businessId)).for("update");
  if (!row) throw businessNotFound();
  return row;
}

const NOTICE_KINDS = {
  "business.extend": "prueba_extendida",
  "business.suspend": "negocio_suspendido",
  "business.reactivate": "negocio_reactivado",
} as const;

/** La auditoría y el aviso al dueño (D-77), en la misma transacción que el cambio. */
async function recordChange(
  tx: Transaction,
  entry: {
    admin: Admin;
    action: keyof typeof NOTICE_KINDS;
    businessId: string;
    subscriptionId: string;
    before: SubscriptionSnapshot;
    after: SubscriptionSnapshot;
    reason: string;
    /** Solo al extender: false si lo que se corre es un período pago. */
    trial?: boolean;
  },
) {
  const { before, after, reason } = entry;
  // Sin IP (PP9-11).
  const auditId = await writeAudit(
    {
      actorUserId: entry.admin.userId,
      action: entry.action,
      businessId: entry.businessId,
      targetTable: "subscription",
      targetId: entry.subscriptionId,
      before: { state: before.state, currentEnd: before.currentEnd },
      after: { state: after.state, currentEnd: after.currentEnd, ...(reason ? { reason } : {}) },
    },
    tx,
  );
  // Al dueño no le llega el motivo ni quién lo hizo (N-4).
  const kind = NOTICE_KINDS[entry.action];
  const content: OwnerNotificationContent =
    kind === "prueba_extendida"
      ? { kind, data: { newEnd: after.currentEnd!, trial: entry.trial! } }
      : { kind, data: {} };
  await createOwnerNotification(tx, { businessId: entry.businessId, sourceKey: noticeKey.audit(auditId), ...content });
}

/** ¿Este mismo admin acaba de dejar esa fecha? Entonces es un doble toque o un reintento (06.10). */
async function isRetry(tx: Transaction, subscriptionId: string, admin: Admin, now: Date) {
  const [last] = await tx
    .select({ grantedBy: freeExtension.grantedBy, createdAt: freeExtension.createdAt })
    .from(freeExtension)
    .where(eq(freeExtension.subscriptionId, subscriptionId))
    .orderBy(desc(freeExtension.createdAt), desc(freeExtension.id))
    .limit(1);
  return last?.grantedBy === admin.userId && now.getTime() - last.createdAt.getTime() < RETRY_WINDOW_MS;
}

export async function extendSubscription(
  businessId: string,
  input: ExtendInput,
  admin: Admin,
  clock?: Date,
): Promise<SubscriptionChangeDto> {
  return db.transaction(async (tx) => {
    const row = await lockSubscription(tx, businessId);
    // La hora se toma con la fila ya bloqueada: en una carrera, quien espera ve la fecha nueva.
    const now = clock ?? new Date();
    const before = subscriptionSnapshot(row, now);
    if (before.currentEnd !== input.expectedCurrentEnd) {
      if (before.currentEnd === input.expectedNewEnd && (await isRetry(tx, row.id, admin, now))) {
        return { changed: false, ...before };
      }
      throw datesChanged();
    }
    const plan = planExtension(row, input, now);
    if (!plan.ok) {
      throw validationError({ [plan.field]: plan.message }, plan.message);
    }
    if (plan.newEnd !== input.expectedNewEnd) throw datesChanged();

    const column = row.currentPeriodEnd ? "currentPeriodEnd" : "trialEndsAt";
    const previousEnd = row.currentPeriodEnd ?? row.trialEndsAt;
    const newEnd = endOfArgentinaDay(plan.newEnd);
    const changed: SubscriptionDates = { ...row, [column]: newEnd };
    const after = subscriptionSnapshot(changed, now);
    await tx.update(subscription).set({ [column]: newEnd, updatedAt: now }).where(eq(subscription.id, row.id));
    await tx.insert(freeExtension).values({
      subscriptionId: row.id,
      days: daysBetween(plan.base, argentinaDay(newEnd)),
      reason: input.reason,
      previousEnd,
      newEnd,
      grantedBy: admin.userId,
      createdAt: now,
    });
    await recordChange(tx, {
      admin,
      action: "business.extend",
      trial: !row.currentPeriodEnd,
      businessId,
      subscriptionId: row.id,
      before,
      after,
      reason: input.reason,
    });
    return { changed: true, ...after };
  });
}

export async function suspendBusiness(
  businessId: string,
  reason: string,
  admin: Admin,
  now = new Date(),
): Promise<SuspendResultDto> {
  return db.transaction(async (tx) => {
    const row = await lockSubscription(tx, businessId);
    if (row.status === "suspendida") {
      return { changed: false, state: "suspendida", message: "Este negocio ya estaba suspendido." };
    }
    await tx
      .update(subscription)
      .set({ status: "suspendida", suspendedReason: reason, updatedAt: now })
      .where(eq(subscription.id, row.id));
    await recordChange(tx, {
      admin,
      action: "business.suspend",
      businessId,
      subscriptionId: row.id,
      before: subscriptionSnapshot(row, now),
      after: subscriptionSnapshot({ ...row, status: "suspendida" }, now),
      reason,
    });
    return { changed: true, state: "suspendida" };
  });
}

export async function reactivateBusiness(
  businessId: string,
  reason: string,
  admin: Admin,
  now = new Date(),
): Promise<ReactivateResultDto> {
  return db.transaction(async (tx) => {
    const row = await lockSubscription(tx, businessId);
    if (row.status !== "suspendida") return { changed: false, message: "Este negocio no está suspendido." };
    const status = row.currentPeriodEnd ? "activa" : "prueba";
    await tx
      .update(subscription)
      .set({ status, suspendedReason: null, updatedAt: now })
      .where(eq(subscription.id, row.id));
    const after = subscriptionSnapshot({ ...row, status }, now);
    await recordChange(tx, {
      admin,
      action: "business.reactivate",
      businessId,
      subscriptionId: row.id,
      before: subscriptionSnapshot(row, now),
      after,
      reason,
    });
    return { changed: true, ...after };
  });
}
