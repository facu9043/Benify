import { and, asc, eq, inArray } from "drizzle-orm";
import type { CreateProfessionalInput, ProfessionalDto, UpdateProfessionalInput } from "@/contracts/professionals";
import { db } from "../db/client";
import { membership, professional, service, serviceProfessional } from "../db/schema";
import { notFound } from "../http/errors";

type Executor = Pick<typeof db, "select">;

const scoped = (businessId: string, id: string) =>
  and(eq(professional.businessId, businessId), eq(professional.id, id));

/** 404 si alguno de los ids no es un profesional de este negocio. */
export async function assertProfessionals(businessId: string, ids: string[], executor: Executor = db) {
  if (ids.length === 0) return;
  const rows = await executor
    .select({ id: professional.id })
    .from(professional)
    .where(and(eq(professional.businessId, businessId), inArray(professional.id, ids)));
  if (rows.length !== ids.length) throw notFound();
}

export async function listProfessionals(businessId: string, onlyId?: string): Promise<ProfessionalDto[]> {
  const rows = await db
    .select()
    .from(professional)
    .where(onlyId ? scoped(businessId, onlyId) : eq(professional.businessId, businessId))
    .orderBy(asc(professional.sortOrder), asc(professional.displayName), asc(professional.id));
  const links = await db
    .select()
    .from(serviceProfessional)
    .where(eq(serviceProfessional.businessId, businessId));
  const logins = await db
    .select({ professionalId: membership.professionalId })
    .from(membership)
    .where(eq(membership.businessId, businessId));
  const withLogin = new Set(logins.map((row) => row.professionalId));
  return rows.map((row) => ({
    id: row.id,
    displayName: row.displayName,
    photoUrl: row.photoUrl,
    active: row.active,
    sortOrder: row.sortOrder,
    serviceIds: links.filter((link) => link.professionalId === row.id).map((link) => link.serviceId),
    hasLogin: withLogin.has(row.id),
  }));
}

export async function getProfessional(businessId: string, id: string): Promise<ProfessionalDto> {
  const [dto] = await listProfessionals(businessId, id);
  if (!dto) throw notFound();
  return dto;
}

export async function createProfessional(businessId: string, input: CreateProfessionalInput) {
  const [row] = await db
    .insert(professional)
    .values({ ...input, businessId })
    .returning({ id: professional.id });
  return getProfessional(businessId, row!.id);
}

export async function updateProfessional(businessId: string, id: string, patch: UpdateProfessionalInput) {
  const rows = await db
    .update(professional)
    .set({ ...patch, updatedAt: new Date() })
    .where(scoped(businessId, id))
    .returning({ id: professional.id });
  if (rows.length === 0) throw notFound();
  return getProfessional(businessId, id);
}

/** Inverso de services/{id}/professionals: reemplaza los servicios que hace un profesional. */
export async function replaceProfessionalServices(businessId: string, id: string, serviceIds: string[]) {
  await db.transaction(async (tx) => {
    // Orden de candados: primero servicios (como services/{id}/professionals) y después el profesional,
    // con "no key update" para no chocar con la clave foránea de esa otra ruta.
    const found =
      serviceIds.length === 0
        ? []
        : await tx
            .select({ id: service.id })
            .from(service)
            .where(and(eq(service.businessId, businessId), inArray(service.id, serviceIds)))
            .orderBy(asc(service.id))
            .for("update");
    const [pro] = await tx.select({ id: professional.id }).from(professional).where(scoped(businessId, id)).for("no key update");
    if (!pro || found.length !== serviceIds.length) throw notFound();
    await tx
      .delete(serviceProfessional)
      .where(and(eq(serviceProfessional.businessId, businessId), eq(serviceProfessional.professionalId, id)));
    if (serviceIds.length > 0) {
      await tx
        .insert(serviceProfessional)
        .values(serviceIds.map((serviceId) => ({ businessId, serviceId, professionalId: id })));
    }
  });
  return getProfessional(businessId, id);
}

export async function swapProfessionalPhoto(businessId: string, id: string, url: string | null) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(professional).where(scoped(businessId, id)).for("update");
    if (!row) throw notFound();
    await tx
      .update(professional)
      .set({ photoUrl: url, updatedAt: new Date() })
      .where(scoped(businessId, id));
    return row.photoUrl;
  });
}
