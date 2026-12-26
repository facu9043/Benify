import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { business, membership, session, subscription } from "../db/schema";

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
 * DIR-01: quien es dueño de un negocio suspendido no puede crear otro. Es la única definición de la
 * regla: la usan el alta (`POST /panel/business`) y `GET /panel/me` (`canCreateBusiness`).
 */
export async function canCreateBusiness(userId: string): Promise<boolean> {
  const suspended = await db
    .select({ businessId: membership.businessId })
    .from(membership)
    .innerJoin(subscription, eq(subscription.businessId, membership.businessId))
    .where(and(eq(membership.userId, userId), eq(membership.role, "dueno"), eq(subscription.status, "suspendida")))
    .limit(1);
  return suspended.length === 0;
}

export async function setActiveBusiness(sessionId: string, userId: string, businessId: string) {
  await db
    .update(session)
    .set({ activeBusinessId: businessId })
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
}
