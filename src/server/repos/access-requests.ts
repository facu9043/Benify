import { count, desc, eq, sql } from "drizzle-orm";
import type { AccessRequestListDto, AccessRequestStatus, BusinessCategory } from "@/contracts/owners";
import { toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { accessRequest, ownerInvitation, user } from "../db/schema";
import { ApiError, notFound } from "../http/errors";
import { writeAudit } from "./audit";
import { ownsABusiness } from "./accounts";
import { ADMIN_TIME_ZONE, invitationState } from "./owner-invitations";

export const DEFAULT_HOURLY_CAP = 30;
const LIST_LIMIT = 1000;

const hourlyCap = () => Number(process.env.ACCESS_REQUEST_HOURLY_CAP) || DEFAULT_HOURLY_CAP;

export const tooManyRequests = (retryAfter: number) =>
  new ApiError(429, "TOO_MANY_REQUESTS", "Estamos recibiendo muchos pedidos. Probá de nuevo en un rato.", undefined, {
    "Retry-After": String(retryAfter),
  });

export interface NewAccessRequest {
  name: string;
  email: string;
  businessName: string;
  category: BusinessCategory;
}

/**
 * Guarda el pedido si corresponde. No dice si lo guardó: repetido, dueño y trampa terminan igual.
 * El candado serializa el tope global, así 100 envíos simultáneos no pasan de él (CA-02.8), y el
 * tope se evalúa antes de mirar el email (CA-02.7).
 */
export async function saveAccessRequest(input: NewAccessRequest, trap: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('access-request-cap', 0))`);
    const [recent] = await tx
      .select({ total: count() })
      .from(accessRequest)
      .where(sql`${accessRequest.createdAt} > now() - interval '1 hour'`);
    if (recent!.total >= hourlyCap()) throw tooManyRequests(60 * 60);
    if ((await ownsABusiness(input.email, tx)) || trap) return;
    // Repetido con otro "nuevo": el índice único parcial conserva los datos del primero (CA-02.3).
    await tx.insert(accessRequest).values(input).onConflictDoNothing();
  });
}

export async function listAccessRequests(status: AccessRequestStatus): Promise<AccessRequestListDto> {
  const totals = await db.select({ status: accessRequest.status, total: count() }).from(accessRequest).groupBy(accessRequest.status);
  const rows = await db
    .select({ request: accessRequest, invitation: ownerInvitation, accountId: user.id })
    .from(accessRequest)
    .leftJoin(ownerInvitation, eq(ownerInvitation.id, accessRequest.ownerInvitationId))
    .leftJoin(user, eq(user.email, accessRequest.email))
    .where(eq(accessRequest.status, status))
    .orderBy(desc(accessRequest.createdAt), desc(accessRequest.id))
    .limit(LIST_LIMIT);
  const counts = { nuevo: 0, invitado: 0, descartado: 0 };
  for (const row of totals) counts[row.status] = row.total;
  return {
    counts,
    items: rows.map(({ request, invitation, accountId }) => ({
      id: request.id,
      name: request.name,
      email: request.email,
      businessName: request.businessName,
      category: request.category,
      status: request.status,
      createdAt: toZonedIso(request.createdAt, ADMIN_TIME_ZONE),
      resolvedAt: request.resolvedAt ? toZonedIso(request.resolvedAt, ADMIN_TIME_ZONE) : null,
      discardReason: request.discardReason,
      hasAccount: accountId !== null,
      invitation: invitation
        ? {
            id: invitation.id,
            status: invitationState(invitation),
            sendStatus: invitation.sendStatus,
            expiresAt: toZonedIso(invitation.expiresAt, ADMIN_TIME_ZONE),
          }
        : null,
    })),
  };
}

export const alreadyResolved = () => new ApiError(409, "ALREADY_RESOLVED", "Ese pedido ya se resolvió.");

export async function discardAccessRequest(id: string, reason: string, admin: { userId: string; ip: string }) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(accessRequest).where(eq(accessRequest.id, id)).for("update");
    if (!row) throw notFound();
    if (row.status !== "nuevo") throw alreadyResolved();
    await tx
      .update(accessRequest)
      .set({ status: "descartado", discardReason: reason, resolvedBy: admin.userId, resolvedAt: new Date() })
      .where(eq(accessRequest.id, id));
    await writeAudit(
      {
        actorUserId: admin.userId,
        action: "access_request.discard",
        targetTable: "access_request",
        targetId: id,
        before: { email: row.email, status: "nuevo" },
        after: { email: row.email, status: "descartado", reason },
        ip: admin.ip,
      },
      tx,
    );
  });
}
