import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { BusinessDto, CreateBusinessInput, MembershipRole, UpdateBusinessInput } from "@/contracts/business";
import type { BrandColors } from "@/domain/brand-color";
import { toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { business, membership, plan, professional, session, subscription } from "../db/schema";
import { notFound, rateLimited } from "../http/errors";

export async function getTimeZone(businessId: string): Promise<string> {
  const [row] = await db.select({ timeZone: business.timeZone }).from(business).where(eq(business.id, businessId));
  if (!row) throw notFound();
  return row.timeZone;
}

export async function getBusinessRow(businessId: string) {
  const [row] = await db
    .select({ business, trialEndsAt: subscription.trialEndsAt, status: subscription.status })
    .from(business)
    .innerJoin(subscription, eq(subscription.businessId, business.id))
    .where(eq(business.id, businessId));
  if (!row) throw notFound();
  return row;
}

export async function getBusinessDto(businessId: string, role: MembershipRole): Promise<BusinessDto> {
  const { business: b, trialEndsAt, status } = await getBusinessRow(businessId);
  return {
    id: b.id,
    slug: b.slug,
    name: b.name,
    category: b.category,
    description: b.description,
    address: b.address,
    phone: b.phone,
    whatsapp: b.whatsapp,
    instagram: b.instagram,
    contactEmail: b.contactEmail,
    logoUrl: b.logoUrl,
    coverUrl: b.coverUrl,
    brand: {
      brandColor: b.brandColor,
      brandForeground: b.brandForeground,
      brandStrong: b.brandStrong,
      brandContrast: Number(b.brandContrast),
    },
    settings: {
      slotIntervalMin: b.slotIntervalMin,
      bufferMin: b.bufferMin,
      minAdvanceMin: b.minAdvanceMin,
      maxAdvanceDays: b.maxAdvanceDays,
      cancelLimitHours: b.cancelLimitHours,
      reminderEnabled: b.reminderEnabled,
      reminderHoursBefore: b.reminderHoursBefore,
      maxFuturePerPhone: b.maxFuturePerPhone,
      showPrices: b.showPrices,
      onlineBookingEnabled: b.onlineBookingEnabled,
    },
    publishedAt: b.publishedAt ? toZonedIso(b.publishedAt, b.timeZone) : null,
    trialEndsAt: toZonedIso(trialEndsAt, b.timeZone),
    suspended: status === "suspendida",
    role,
  };
}

export async function slugTakenBy(slug: string): Promise<boolean> {
  const rows = await db
    .select({ id: business.id })
    .from(business)
    .where(sql`lower(${business.slug}) = ${slug}`)
    .limit(1);
  return rows.length > 0;
}

export const BUSINESSES_PER_DAY = 3;
const DAY_MS = 86_400_000;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * D-35: cuenta altas concretadas (no intentos fallidos), así un slug repetido no gasta cupo.
 * El candado por usuario evita que varios pedidos en paralelo pasen el límite.
 */
async function enforceCreationLimit(tx: Transaction, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"business-create:" + userId}, 0))`);
  const recent = await tx
    .select({ createdAt: membership.createdAt })
    .from(membership)
    .where(
      and(
        eq(membership.userId, userId),
        eq(membership.role, "dueno"),
        gt(membership.createdAt, sql`now() - interval '24 hours'`),
      ),
    )
    .orderBy(desc(membership.createdAt))
    .limit(BUSINESSES_PER_DAY);
  if (recent.length < BUSINESSES_PER_DAY) return;
  const freesAt = recent.at(-1)!.createdAt.getTime() + DAY_MS;
  throw rateLimited(Math.max(1, Math.ceil((freesAt - Date.now()) / 1000)));
}

/** Alta completa en una transacción: negocio, dueño, su profesional, prueba y negocio activo. */
export async function createBusiness(
  owner: { userId: string; userName: string; sessionId: string },
  input: CreateBusinessInput,
): Promise<string> {
  return db.transaction(async (tx) => {
    await enforceCreationLimit(tx, owner.userId);
    const [activePlan] = await tx.select().from(plan).where(eq(plan.active, true)).orderBy(plan.createdAt).limit(1);
    if (!activePlan) throw new Error("No hay un plan activo cargado (ver npm run db:seed)");

    const [created] = await tx
      .insert(business)
      // D-33: el alta ya exige email verificado, así que la página nace publicada.
      .values({ ...input, publishedAt: new Date() })
      .returning({ id: business.id });
    const businessId = created!.id;
    const [pro] = await tx
      .insert(professional)
      .values({ businessId, displayName: owner.userName.trim().slice(0, 60).trim() || "Profesional" })
      .returning({ id: professional.id });
    await tx
      .insert(membership)
      .values({ businessId, userId: owner.userId, role: "dueno", professionalId: pro!.id });
    await tx.insert(subscription).values({
      businessId,
      planId: activePlan.id,
      status: "prueba",
      trialEndsAt: new Date(Date.now() + activePlan.trialDays * 86_400_000),
    });
    await tx.update(session).set({ activeBusinessId: businessId }).where(eq(session.id, owner.sessionId));
    return businessId;
  });
}

export async function updateBusiness(businessId: string, patch: UpdateBusinessInput) {
  await db
    .update(business)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(business.id, businessId));
}

export async function saveBrand(businessId: string, colors: BrandColors) {
  await db
    .update(business)
    .set({
      brandColor: colors.brandColor,
      brandForeground: colors.brandForeground,
      brandStrong: colors.brandStrong,
      brandContrast: colors.contrast.foregroundOnBrand.toFixed(2),
      updatedAt: new Date(),
    })
    .where(eq(business.id, businessId));
}

/** Guarda la URL nueva y devuelve la anterior, con la fila bloqueada para no perder archivos. */
export async function swapBusinessImage(businessId: string, kind: "logo" | "cover", url: string | null) {
  const column = kind === "logo" ? "logoUrl" : "coverUrl";
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(business).where(eq(business.id, businessId)).for("update");
    if (!row) throw notFound();
    await tx
      .update(business)
      .set({ [column]: url, updatedAt: new Date() })
      .where(eq(business.id, businessId));
    return row[column];
  });
}
