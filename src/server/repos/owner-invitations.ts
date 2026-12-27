import { randomBytes } from "node:crypto";
import { and, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import type { BusinessCategory, InvitationState, PendingInvitationDto } from "@/contracts/owners";
import { toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { accessRequest, membership, ownerInvitation, user } from "../db/schema";
import { ApiError, notFound } from "../http/errors";
import { findAccount, ownsABusiness } from "./accounts";
import { alreadyResolved } from "./access-requests";
import { writeAudit } from "./audit";
import { hashToken } from "./invitations";

export const INVITATION_HOURS = 24;
/** El panel de super-admin muestra las fechas en hora de Argentina (CA-04.2). */
export const ADMIN_TIME_ZONE = "America/Argentina/Buenos_Aires";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const invitationState = (row: { status: "pendiente" | "aceptada" | "cancelada"; expiresAt: Date }): InvitationState =>
  row.status === "pendiente" && row.expiresAt <= new Date() ? "vencida" : row.status;

const alreadyOwner = () => new ApiError(409, "ALREADY_OWNER", "Ya hay una cuenta con ese email.");
const invitationExists = () =>
  new ApiError(409, "INVITATION_EXISTS", "Ya hay una invitación para ese email. Podés reenviarla desde Invitaciones pendientes.");
export const notPending = () => new ApiError(409, "NOT_PENDING", "Esa invitación ya no está pendiente.");

function freshToken() {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  return {
    token,
    values: {
      tokenHash: hashToken(token),
      lastSentAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_HOURS * 3_600_000),
      // Hasta que el proveedor confirme, no se informa como enviada (CA-07.6).
      sendStatus: "fallido" as const,
    },
  };
}

export interface Admin {
  userId: string;
  ip: string;
}

/** Lo que hace falta para mandar el email: el token solo existe en memoria. */
export interface OutgoingInvitation {
  id: string;
  email: string;
  name: string | null;
  token: string;
  tokenHash: string;
  expiresAt: Date;
  hasAccount: boolean;
}

/**
 * Invitar, desde un pedido (`requestId`) o directo por email. En los dos casos el pedido "nuevo" del
 * mismo email pasa a invitado (CA-05.6, CA-06.7) y la invitación toma sus datos.
 */
export async function createOwnerInvitation(
  source: { requestId: string } | { email: string; name?: string },
  admin: Admin,
): Promise<OutgoingInvitation> {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(accessRequest)
      .where(
        "requestId" in source
          ? eq(accessRequest.id, source.requestId)
          : and(eq(accessRequest.email, source.email), eq(accessRequest.status, "nuevo")),
      )
      .for("update");
    if ("requestId" in source) {
      if (!request) throw notFound();
      if (request.status !== "nuevo") throw alreadyResolved();
    }
    const email = "requestId" in source ? request!.email : source.email;
    if (await ownsABusiness(email, tx)) throw alreadyOwner();
    const name = ("requestId" in source ? null : source.name || null) ?? request?.name ?? null;
    const { token, values } = freshToken();
    const [created] = await tx
      .insert(ownerInvitation)
      .values({
        ...values,
        email,
        name,
        businessName: request?.businessName ?? null,
        category: request?.category ?? null,
        createdBy: admin.userId,
      })
      // Otra pendiente (o vencida) para el mismo email, incluso creada en paralelo (CA-06.3, 06.8).
      .onConflictDoNothing()
      .returning({ id: ownerInvitation.id });
    if (!created) throw invitationExists();
    await writeAudit(
      {
        actorUserId: admin.userId,
        action: "owner_invitation.create",
        targetTable: "owner_invitation",
        targetId: created.id,
        after: { email, status: "pendiente" },
        ip: admin.ip,
      },
      tx,
    );
    if (request) {
      await tx
        .update(accessRequest)
        .set({ status: "invitado", resolvedBy: admin.userId, resolvedAt: new Date(), ownerInvitationId: created.id })
        .where(eq(accessRequest.id, request.id));
      await writeAudit(
        {
          actorUserId: admin.userId,
          action: "access_request.invite",
          targetTable: "access_request",
          targetId: request.id,
          before: { email, status: "nuevo" },
          after: { email, status: "invitado" },
          ip: admin.ip,
        },
        tx,
      );
    }
    return {
      id: created.id,
      email,
      name,
      token,
      tokenHash: values.tokenHash,
      expiresAt: values.expiresAt,
      hasAccount: (await findAccount(email, tx)) !== null,
    };
  });
}

export async function findOwnerInvitation(id: string) {
  const [row] = await db.select().from(ownerInvitation).where(eq(ownerInvitation.id, id));
  if (!row) throw notFound();
  return row;
}

/** Reenviar reemplaza token y vencimiento: el link anterior muere en el acto (CA-07.2). */
export async function renewOwnerInvitation(id: string, admin: Admin): Promise<OutgoingInvitation> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(ownerInvitation).where(eq(ownerInvitation.id, id)).for("update");
    if (!row) throw notFound();
    if (row.status !== "pendiente") throw notPending();
    const { token, values } = freshToken();
    await tx.update(ownerInvitation).set(values).where(eq(ownerInvitation.id, id));
    await writeAudit(
      {
        actorUserId: admin.userId,
        action: "owner_invitation.resend",
        targetTable: "owner_invitation",
        targetId: id,
        before: { email: row.email, status: invitationState(row) },
        after: { email: row.email, status: "pendiente" },
        ip: admin.ip,
      },
      tx,
    );
    return {
      id,
      email: row.email,
      name: row.name,
      token,
      tokenHash: values.tokenHash,
      expiresAt: values.expiresAt,
      hasAccount: (await findAccount(row.email, tx)) !== null,
    };
  });
}

export async function cancelOwnerInvitation(id: string, reason: string, admin: Admin) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(ownerInvitation).where(eq(ownerInvitation.id, id)).for("update");
    if (!row) throw notFound();
    if (row.status !== "pendiente") throw notPending();
    await tx
      .update(ownerInvitation)
      .set({ status: "cancelada", cancelledAt: new Date(), cancelReason: reason })
      .where(eq(ownerInvitation.id, id));
    await writeAudit(
      {
        actorUserId: admin.userId,
        action: "owner_invitation.cancel",
        targetTable: "owner_invitation",
        targetId: id,
        before: { email: row.email, status: invitationState(row) },
        after: { email: row.email, status: "cancelada", reason },
        ip: admin.ip,
      },
      tx,
    );
  });
}

export async function markSent(id: string, tokenHash: string) {
  // Por hash: si mientras tanto se reenvió, el estado es el del envío nuevo.
  await db
    .update(ownerInvitation)
    .set({ sendStatus: "enviado" })
    .where(and(eq(ownerInvitation.id, id), eq(ownerInvitation.tokenHash, tokenHash)));
}

/** Pendientes y vencidas, con la enviada más recientemente primero. */
export async function listPendingInvitations(): Promise<PendingInvitationDto[]> {
  const rows = await db
    .select({ invitation: ownerInvitation, accountId: user.id })
    .from(ownerInvitation)
    .leftJoin(user, eq(user.email, ownerInvitation.email))
    .where(eq(ownerInvitation.status, "pendiente"))
    .orderBy(desc(ownerInvitation.lastSentAt), desc(ownerInvitation.id))
    .limit(1000);
  return rows.map(({ invitation, accountId }) => ({
    id: invitation.id,
    email: invitation.email,
    name: invitation.name,
    status: invitationState(invitation) as "pendiente" | "vencida",
    sendStatus: invitation.sendStatus,
    lastSentAt: toZonedIso(invitation.lastSentAt, ADMIN_TIME_ZONE),
    expiresAt: toZonedIso(invitation.expiresAt, ADMIN_TIME_ZONE),
    createdAt: toZonedIso(invitation.createdAt, ADMIN_TIME_ZONE),
    hasAccount: accountId !== null,
  }));
}

/** Condición de link vigente: la única definición (vencido, cancelado, usado o reemplazado no está). */
export const liveToken = (token: string) =>
  and(
    eq(ownerInvitation.tokenHash, TOKEN_PATTERN.test(token) ? hashToken(token) : ""),
    eq(ownerInvitation.status, "pendiente"),
    sql`${ownerInvitation.expiresAt} > clock_timestamp()`,
  );

/** Datos para precargar el alta (CA-12.3): solo mientras no tenga un negocio propio. */
export async function ownerInvitationPrefill(
  userId: string,
): Promise<{ businessName: string | null; category: BusinessCategory | null } | null> {
  const [owned] = await db
    .select({ id: membership.id })
    .from(membership)
    .where(and(eq(membership.userId, userId), eq(membership.role, "dueno")))
    .limit(1);
  if (owned) return null;
  const [row] = await db
    .select({ businessName: ownerInvitation.businessName, category: ownerInvitation.category })
    .from(ownerInvitation)
    .where(
      and(
        eq(ownerInvitation.acceptedUserId, userId),
        or(isNotNull(ownerInvitation.businessName), isNotNull(ownerInvitation.category)),
      ),
    )
    .orderBy(desc(ownerInvitation.acceptedAt))
    .limit(1);
  return row ?? null;
}
