import { and, asc, count, desc, eq, gte, inArray, like, lt, sql, type SQL } from "drizzle-orm";
import {
  AUDIT_PAGE_SIZE,
  HISTORY_LIMIT,
  type AuditChangeDto,
  type AuditItemDto,
  type AuditListDto,
  type AuditQuery,
  type AuditSnapshotDto,
  type AuditType,
} from "@/contracts/admin";
import { ADMIN_TIME_ZONE, startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { adminAuditLog, business, user } from "../db/schema";
import { validationError } from "../http/errors";

export const BUSINESS_ACTIONS = ["business.extend", "business.suspend", "business.reactivate"];
const INVITATION_ACTIONS = [
  "owner_invitation.create",
  "owner_invitation.resend",
  "owner_invitation.cancel",
  "owner_invitation.accept",
  "access_request.invite",
  "access_request.discard",
];
const DENIED_ACTION = "admin.access_denied";

/**
 * Lo único que sale de `before` y `after` (08.11): nunca IP, tokens, links ni contraseñas. Una acción
 * que no está acá se devuelve sin valores y la pantalla dice "Otra acción" (08.4).
 */
const ALLOWED_FIELDS = new Map<string, readonly ("state" | "currentEnd" | "email" | "status")[]>([
  ...BUSINESS_ACTIONS.map((action) => [action, ["state", "currentEnd"]] as const),
  ...INVITATION_ACTIONS.map((action) => [action, ["email", "status"]] as const),
  ["super_admin.create", ["email"]],
]);

const columns = {
  id: adminAuditLog.id,
  action: adminAuditLog.action,
  createdAt: adminAuditLog.createdAt,
  targetId: adminAuditLog.targetId,
  before: adminAuditLog.before,
  after: adminAuditLog.after,
  actorName: user.name,
  actorEmail: user.email,
};

interface Row {
  id: number;
  action: string;
  createdAt: Date;
  targetId: string;
  before: unknown;
  after: unknown;
  actorName: string | null;
  actorEmail: string | null;
}

const fieldOf = (value: unknown, key: string): string | undefined => {
  const field = (value as Record<string, unknown> | null)?.[key];
  return typeof field === "string" ? field : undefined;
};

function pick(action: string, value: unknown): AuditSnapshotDto | null {
  const entries = (ALLOWED_FIELDS.get(action) ?? [])
    .map((key) => [key, fieldOf(value, key)] as const)
    .filter(([, field]) => field !== undefined);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** Del intento denegado se guarda "MÉTODO /ruta" en `target_id`. */
function attempted(targetId: string): AuditSnapshotDto {
  const [method = "", ...path] = targetId.split(" ");
  return { method, path: path.join(" ") };
}

const isRedacted = (value: unknown) => (value as Record<string, unknown> | null)?.redacted === true;

function toChange(row: Row): AuditChangeDto {
  return {
    ...(isRedacted(row.before) || isRedacted(row.after) ? { redacted: true as const } : {}),
    id: row.id,
    action: row.action,
    at: toZonedIso(row.createdAt, ADMIN_TIME_ZONE),
    actor: row.actorEmail === null ? null : { name: row.actorName ?? "", email: row.actorEmail },
    before: pick(row.action, row.before),
    after: row.action === DENIED_ACTION ? attempted(row.targetId) : pick(row.action, row.after),
    reason: ALLOWED_FIELDS.has(row.action) ? (fieldOf(row.after, "reason") ?? null) : null,
  };
}

/** Sobre qué fue, cuando no es un negocio: el email invitado o lo que se intentó. */
function targetOf(change: AuditChangeDto): string | null {
  if (change.action === DENIED_ACTION) return `${change.after?.method} ${change.after?.path}`;
  return change.after?.email ?? change.before?.email ?? null;
}

/** Extensiones, suspensiones y reactivaciones de un negocio, lo más nuevo primero (05.5). */
export async function businessHistory(businessId: string): Promise<AuditChangeDto[]> {
  const rows = await db
    .select(columns)
    .from(adminAuditLog)
    .leftJoin(user, eq(user.id, adminAuditLog.actorUserId))
    .where(and(eq(adminAuditLog.businessId, businessId), inArray(adminAuditLog.action, BUSINESS_ACTIONS)))
    // Por id: son del mismo negocio y se escriben de a uno, con la suscripción bloqueada.
    .orderBy(desc(adminAuditLog.id))
    .limit(HISTORY_LIMIT);
  return rows.map(toChange);
}

const TYPE_FILTERS: Record<AuditType, () => SQL | undefined> = {
  todos: () => undefined,
  negocios: () => like(adminAuditLog.action, "business.%"),
  invitaciones: () =>
    sql`(${like(adminAuditLog.action, "owner\\_invitation.%")} or ${like(adminAuditLog.action, "access\\_request.%")})`,
  denegados: () => eq(adminAuditLog.action, DENIED_ACTION),
  super_admin: () => like(adminAuditLog.action, "super\\_admin.%"),
};

export async function listAudit(query: AuditQuery): Promise<AuditListDto> {
  const { businessId, type, from, to } = query;
  if (from && to && from > to) throw validationError({ to: "Revisá las fechas." }, "Revisá las fechas.");
  const where = and(
    businessId ? eq(adminAuditLog.businessId, businessId) : undefined,
    TYPE_FILTERS[type](),
    from ? gte(adminAuditLog.createdAt, startOfDayInZone(from, ADMIN_TIME_ZONE)) : undefined,
    to ? lt(adminAuditLog.createdAt, startOfDayInZone(to, ADMIN_TIME_ZONE, 1)) : undefined,
  );
  const [totals] = await db.select({ total: count() }).from(adminAuditLog).where(where);
  const total = totals!.total;
  const pages = Math.ceil(total / AUDIT_PAGE_SIZE);
  const page = Math.min(query.page, Math.max(pages, 1));
  const rows = await db
    .select({ ...columns, businessId: adminAuditLog.businessId, businessName: business.name })
    .from(adminAuditLog)
    .leftJoin(user, eq(user.id, adminAuditLog.actorUserId))
    .leftJoin(business, eq(business.id, adminAuditLog.businessId))
    .where(where)
    .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
    .limit(AUDIT_PAGE_SIZE)
    .offset((page - 1) * AUDIT_PAGE_SIZE);
  const items: AuditItemDto[] = rows.map((row) => {
    const change = toChange(row);
    const named = row.businessId !== null && row.businessName !== null;
    return {
      ...change,
      business: named ? { id: row.businessId!, name: row.businessName! } : null,
      target: named ? null : targetOf(change),
    };
  });
  const businesses = await db.select({ id: business.id, name: business.name }).from(business).orderBy(asc(business.name), asc(business.id));
  return { items, total, page, pageSize: AUDIT_PAGE_SIZE, pages, businesses };
}
