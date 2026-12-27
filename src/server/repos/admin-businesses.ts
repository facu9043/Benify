import { and, asc, count, eq, gte, inArray, lt, max, notInArray } from "drizzle-orm";
import {
  ADMIN_PAGE_SIZE,
  type AdminBusinessDetailDto,
  type AdminBusinessListDto,
  type AdminPersonDto,
  type BusinessListQuery,
  type BusinessStateFilter,
  type ExtensionPreviewDto,
} from "@/contracts/admin";
import {
  argentinaDay,
  planExtension,
  subscriptionSnapshot,
  type ExtensionInput,
  type SubscriptionState,
} from "@/domain/subscription-state";
import { foldText } from "@/domain/text";
import { ADMIN_TIME_ZONE, addDays, startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, business, membership, professional, subscription, user } from "../db/schema";
import { businessNotFound, validationError } from "../http/errors";
import { businessHistory } from "./admin-audit";

/** Lecturas del panel de super-admin. Nada de acá toca ni devuelve datos de clientes finales (05.7). */

/** v1 tiene un solo plan y se muestra sin precio. */
const PLAN_LABEL = "Plan único";

/** Turnos no cancelados con fecha entre hace 29 días y hoy (PP9-6). */
function lastThirtyDays(now: Date) {
  const today = argentinaDay(now);
  return and(
    notInArray(appointment.status, ["cancelado_por_cliente", "cancelado_por_negocio"]),
    gte(appointment.startsAt, startOfDayInZone(addDays(today, -29), ADMIN_TIME_ZONE)),
    lt(appointment.startsAt, startOfDayInZone(today, ADMIN_TIME_ZONE, 1)),
  );
}

async function appointmentCounts(businessIds: string[], now: Date): Promise<Map<string, number>> {
  if (businessIds.length === 0) return new Map();
  const rows = await db
    .select({ businessId: appointment.businessId, total: count() })
    .from(appointment)
    .where(and(inArray(appointment.businessId, businessIds), lastThirtyDays(now)))
    .groupBy(appointment.businessId);
  return new Map(rows.map((row) => [row.businessId, row.total]));
}

async function owners(businessId?: string): Promise<Map<string, AdminPersonDto>> {
  const rows = await db
    .select({ businessId: membership.businessId, name: user.name, email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.role, "dueno"), businessId ? eq(membership.businessId, businessId) : undefined))
    .orderBy(asc(membership.createdAt), asc(membership.id));
  const byBusiness = new Map<string, AdminPersonDto>();
  for (const { businessId: id, name, email } of rows) {
    if (!byBusiness.has(id)) byBusiness.set(id, { name, email });
  }
  return byBusiness;
}

const NO_OWNER: AdminPersonDto = { name: "", email: "" };

const matchesState = (filter: BusinessStateFilter, state: SubscriptionState) =>
  filter === "todos" || filter === state || (filter === "vencida" && state === "prueba_vencida");

const collator = new Intl.Collator("es", { sensitivity: "base" });

/**
 * El estado, los días, el filtro y el orden salen del módulo de dominio (D-72), así que se arman en
 * memoria: son decenas de negocios. Los turnos solo se cuentan para la página que se devuelve.
 */
export async function listBusinesses(query: BusinessListQuery, now = new Date()): Promise<AdminBusinessListDto> {
  const rows = await db
    .select({
      id: business.id,
      name: business.name,
      slug: business.slug,
      category: business.category,
      createdAt: business.createdAt,
      status: subscription.status,
      trialEndsAt: subscription.trialEndsAt,
      currentPeriodEnd: subscription.currentPeriodEnd,
    })
    .from(business)
    .innerJoin(subscription, eq(subscription.businessId, business.id));

  const needle = foldText(query.q);
  const found = rows
    .filter((row) => foldText(row.name).includes(needle) || foldText(row.slug).includes(needle))
    .map((row) => ({ ...row, ...subscriptionSnapshot(row, now) }));

  const counts = { todos: found.length, prueba: 0, activa: 0, vencida: 0, suspendida: 0 };
  for (const { state } of found) counts[state === "prueba_vencida" ? "vencida" : state] += 1;

  type Found = (typeof found)[number];
  const byName = (a: Found, b: Found) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id);
  const order = {
    // Primero lo que vence de hoy en adelante, de cerca a lejos; después lo vencido, lo reciente antes (PP9-5).
    vence: (a: Found, b: Found) =>
      Number(a.daysLeft < 0) - Number(b.daysLeft < 0) || Math.abs(a.daysLeft) - Math.abs(b.daysLeft) || byName(a, b),
    nuevos: (a: Found, b: Found) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
    nombre: byName,
  }[query.sort];

  const matching = found.filter((row) => matchesState(query.state, row.state)).sort(order);
  const pages = Math.ceil(matching.length / ADMIN_PAGE_SIZE);
  const page = Math.min(query.page, Math.max(pages, 1));
  const shown = matching.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE);
  const appointments = await appointmentCounts(shown.map((row) => row.id), now);
  const ownerOf = shown.length > 0 ? await owners() : new Map<string, AdminPersonDto>();

  return {
    items: shown.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      category: row.category,
      owner: ownerOf.get(row.id) ?? NO_OWNER,
      createdAt: toZonedIso(row.createdAt, ADMIN_TIME_ZONE),
      plan: PLAN_LABEL,
      state: row.state,
      currentEnd: row.currentEnd,
      daysLeft: row.daysLeft,
      appointmentsLast30Days: appointments.get(row.id) ?? 0,
    })),
    counts,
    total: matching.length,
    page,
    pageSize: ADMIN_PAGE_SIZE,
    pages,
  };
}

async function findWithSubscription(businessId: string) {
  const [row] = await db
    .select({ business, subscription })
    .from(business)
    .innerJoin(subscription, eq(subscription.businessId, business.id))
    .where(eq(business.id, businessId));
  if (!row) throw businessNotFound();
  return row;
}

async function activity(businessId: string, now: Date): Promise<AdminBusinessDetailDto["activity"]> {
  const [professionals] = await db
    .select({ total: count() })
    .from(professional)
    .where(and(eq(professional.businessId, businessId), eq(professional.active, true)));
  const [last] = await db
    .select({ createdAt: max(appointment.createdAt) })
    .from(appointment)
    .where(eq(appointment.businessId, businessId));
  const [upcoming] = await db
    .select({ total: count() })
    .from(appointment)
    .where(
      and(eq(appointment.businessId, businessId), eq(appointment.status, "confirmado"), gte(appointment.startsAt, now)),
    );
  return {
    activeProfessionals: professionals!.total,
    appointmentsLast30Days: (await appointmentCounts([businessId], now)).get(businessId) ?? 0,
    lastAppointmentCreatedAt: last!.createdAt ? toZonedIso(last!.createdAt, ADMIN_TIME_ZONE) : null,
    upcomingConfirmed: upcoming!.total,
  };
}

export async function getBusinessDetail(businessId: string, now = new Date()): Promise<AdminBusinessDetailDto> {
  const { business: b, subscription: s } = await findWithSubscription(businessId);
  const { state, currentEnd, daysLeft } = subscriptionSnapshot(s, now);
  return {
    business: {
      id: b.id,
      name: b.name,
      slug: b.slug,
      publicUrl: `/${b.slug}`,
      category: b.category,
      address: b.address,
      phone: b.phone,
      whatsapp: b.whatsapp,
      instagram: b.instagram,
      createdAt: toZonedIso(b.createdAt, ADMIN_TIME_ZONE),
    },
    owner: (await owners(businessId)).get(businessId) ?? NO_OWNER,
    subscription: {
      plan: PLAN_LABEL,
      state,
      startedAt: toZonedIso(s.createdAt, ADMIN_TIME_ZONE),
      trialEndsOn: argentinaDay(s.trialEndsAt),
      periodEndsOn: s.currentPeriodEnd ? argentinaDay(s.currentPeriodEnd) : null,
      currentEnd,
      daysLeft,
    },
    activity: await activity(businessId, now),
    history: await businessHistory(businessId),
  };
}

export async function previewExtension(
  businessId: string,
  input: ExtensionInput,
  now = new Date(),
): Promise<ExtensionPreviewDto> {
  const { subscription: s } = await findWithSubscription(businessId);
  const plan = planExtension(s, input, now);
  if (!plan.ok) throw validationError({ [plan.field]: plan.message }, plan.message);
  const { currentEnd, base, newEnd, newDaysLeft, state } = plan;
  return { currentEnd, base, newEnd, newDaysLeft, state, suspended: s.status === "suspendida" };
}
