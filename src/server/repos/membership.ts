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
  return db
    .select({
      businessId: membership.businessId,
      businessName: business.name,
      slug: business.slug,
      role: membership.role,
    })
    .from(membership)
    .innerJoin(business, eq(business.id, membership.businessId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(business.name), asc(business.id));
}

export async function setActiveBusiness(sessionId: string, userId: string, businessId: string) {
  await db
    .update(session)
    .set({ activeBusinessId: businessId })
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
}
