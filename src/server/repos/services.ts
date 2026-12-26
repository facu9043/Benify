import { and, asc, eq } from "drizzle-orm";
import type { CreateServiceInput, ServiceDto, UpdateServiceInput } from "@/contracts/services";
import { db } from "../db/client";
import { appointment, service, serviceProfessional } from "../db/schema";
import { notFound } from "../http/errors";
import { assertProfessionals } from "./professionals";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const scoped = (businessId: string, id: string) => and(eq(service.businessId, businessId), eq(service.id, id));

async function lockService(tx: Transaction, businessId: string, id: string) {
  const [row] = await tx.select({ id: service.id }).from(service).where(scoped(businessId, id)).for("update");
  if (!row) throw notFound();
}

async function replaceProfessionals(tx: Transaction, businessId: string, serviceId: string, ids: string[]) {
  await assertProfessionals(businessId, ids, tx);
  await tx
    .delete(serviceProfessional)
    .where(and(eq(serviceProfessional.businessId, businessId), eq(serviceProfessional.serviceId, serviceId)));
  if (ids.length > 0) {
    await tx.insert(serviceProfessional).values(ids.map((professionalId) => ({ businessId, serviceId, professionalId })));
  }
}

export async function listServices(
  businessId: string,
  options: { onlyActive?: boolean; onlyId?: string } = {},
): Promise<ServiceDto[]> {
  const rows = await db
    .select()
    .from(service)
    .where(
      and(
        eq(service.businessId, businessId),
        options.onlyActive ? eq(service.active, true) : undefined,
        options.onlyId ? eq(service.id, options.onlyId) : undefined,
      ),
    )
    .orderBy(asc(service.sortOrder), asc(service.name), asc(service.id));
  const links = await db
    .select()
    .from(serviceProfessional)
    .where(eq(serviceProfessional.businessId, businessId));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    durationMin: row.durationMin,
    priceCents: row.priceCents,
    active: row.active,
    sortOrder: row.sortOrder,
    professionalIds: links.filter((link) => link.serviceId === row.id).map((link) => link.professionalId),
  }));
}

export async function getService(businessId: string, id: string): Promise<ServiceDto> {
  const [dto] = await listServices(businessId, { onlyId: id });
  if (!dto) throw notFound();
  return dto;
}

export async function createService(businessId: string, input: CreateServiceInput) {
  const { professionalIds, ...values } = input;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(service)
      .values({ ...values, businessId })
      .returning({ id: service.id });
    if (professionalIds) await replaceProfessionals(tx, businessId, row!.id, professionalIds);
    return row!.id;
  });
  return getService(businessId, id);
}

export async function updateService(businessId: string, id: string, patch: UpdateServiceInput) {
  const { professionalIds, ...values } = patch;
  await db.transaction(async (tx) => {
    await lockService(tx, businessId, id);
    await tx
      .update(service)
      .set({ ...values, updatedAt: new Date() })
      .where(scoped(businessId, id));
    if (professionalIds) await replaceProfessionals(tx, businessId, id, professionalIds);
  });
  return getService(businessId, id);
}

/** Con turnos se desactiva para conservar el historial; sin turnos se borra. */
export async function removeService(businessId: string, id: string): Promise<"deactivated" | "deleted"> {
  return db.transaction(async (tx) => {
    await lockService(tx, businessId, id);
    const booked = await tx
      .select({ id: appointment.id })
      .from(appointment)
      .where(and(eq(appointment.businessId, businessId), eq(appointment.serviceId, id)))
      .limit(1);
    if (booked.length > 0) {
      await tx
        .update(service)
        .set({ active: false, updatedAt: new Date() })
        .where(scoped(businessId, id));
      return "deactivated";
    }
    await replaceProfessionals(tx, businessId, id, []);
    await tx.delete(service).where(scoped(businessId, id));
    return "deleted";
  });
}
