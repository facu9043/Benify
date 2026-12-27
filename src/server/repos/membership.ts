import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { business, membership, session, subscription, user } from "../db/schema";

export async function findMembership(businessId: string, userId: string) {
  const [row] = await db
    .select({
      role: membership.role,
      professionalId: membership.professionalId,
      subscriptionStatus: subscription.status,
    })
    .from(membership)
    .leftJoin(subscription, eq(subscription.businessId, membership.businessId))
    .where(and(eq(membership.businessId, businessId), eq(membership.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Consulta por usuario (no por negocio): son los negocios entre los que puede elegir. */
export async function listMemberships(userId: string) {
  const rows = await db
    .select({
      businessId: membership.businessId,
      businessName: business.name,
      slug: business.slug,
      role: membership.role,
      subscriptionStatus: subscription.status,
    })
    .from(membership)
    .innerJoin(business, eq(business.id, membership.businessId))
    .leftJoin(subscription, eq(subscription.businessId, membership.businessId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(business.name), asc(business.id));
  return rows.map(({ subscriptionStatus, ...row }) => ({ ...row, suspended: subscriptionStatus === "suspendida" }));
}

/**
 * Por qué no puede crear un negocio, o null. Es la única definición de la regla: la usan el alta
 * (`POST /panel/business`) y `GET /panel/me`. DIR-01: con un negocio suspendido no puede crear otro.
 * CA-01.6: hace falta la habilitación de dueño. El super-admin nunca es dueño (D-64), la tenga o no.
 */
export async function createBlockedReason(userId: string): Promise<"suspended" | "invitation_required" | null> {
  const suspended = await db
    .select({ businessId: membership.businessId })
    .from(membership)
    .innerJoin(subscription, eq(subscription.businessId, membership.businessId))
    .where(and(eq(membership.userId, userId), eq(membership.role, "dueno"), eq(subscription.status, "suspendida")))
    .limit(1);
  if (suspended.length > 0) return "suspended";
  const [account] = await db
    .select({ canOwnBusiness: user.canOwnBusiness, isSuperAdmin: user.isSuperAdmin })
    .from(user)
    .where(eq(user.id, userId));
  return account?.canOwnBusiness && !account.isSuperAdmin ? null : "invitation_required";
}

export async function setActiveBusiness(sessionId: string, userId: string, businessId: string) {
  await db
    .update(session)
    .set({ activeBusinessId: businessId })
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
}
