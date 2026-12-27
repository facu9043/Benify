import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { InvitationPreviewDto } from "@/contracts/professionals";
import { db } from "../db/client";
import { business, invitation, membership, professional, session } from "../db/schema";
import { ApiError, forbidden, notFound, validationError } from "../http/errors";
import { noticeKey, notifyOwner } from "./owner-notifications";

export const INVITATION_DAYS = 7;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const expired = () => new ApiError(410, "TOKEN_EXPIRED", "La invitación venció o ya se usó. Pedí una nueva.");
const isSpent = (row: { acceptedAt: Date | null; expiresAt: Date }) => row.acceptedAt !== null || row.expiresAt <= new Date();

/** `ana@example.com` -> `a***@example.com`; con un solo carácter antes de la arroba no muestra ninguno. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${at > 1 ? email[0] : ""}***${email.slice(at)}`;
}

const alreadyLinked = () => validationError(undefined, "Ese profesional ya tiene una cuenta vinculada.");

/** Deja una sola invitación pendiente por profesional y devuelve el token (no se guarda). */
export async function createInvitation(
  businessId: string,
  input: { professionalId: string; email: string; createdBy: string },
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_DAYS * 86_400_000);
  const businessName = await db.transaction(async (tx) => {
    const [pro] = await tx
      .select({ id: professional.id })
      .from(professional)
      .where(and(eq(professional.businessId, businessId), eq(professional.id, input.professionalId)))
      .for("update");
    if (!pro) throw notFound();
    const linked = await tx
      .select({ id: membership.id })
      .from(membership)
      .where(and(eq(membership.businessId, businessId), eq(membership.professionalId, input.professionalId)));
    if (linked.length > 0) throw alreadyLinked();
    await tx
      .delete(invitation)
      .where(
        and(
          eq(invitation.businessId, businessId),
          eq(invitation.professionalId, input.professionalId),
          isNull(invitation.acceptedAt),
        ),
      );
    await tx.insert(invitation).values({ ...input, businessId, tokenHash: hashToken(token), expiresAt });
    const [row] = await tx.select({ name: business.name }).from(business).where(eq(business.id, businessId));
    return row!.name;
  });
  return { token, expiresAt, businessName };
}

/** Lo que ve quien abre el enlace, con o sin sesión: nunca el email completo ni ids. */
export async function previewInvitation(token: string): Promise<InvitationPreviewDto> {
  if (!TOKEN_PATTERN.test(token)) throw notFound();
  const [found] = await db
    .select({
      businessName: business.name,
      professionalName: professional.displayName,
      email: invitation.email,
      expiresAt: invitation.expiresAt,
      acceptedAt: invitation.acceptedAt,
    })
    .from(invitation)
    .innerJoin(business, eq(business.id, invitation.businessId))
    .innerJoin(
      professional,
      and(eq(professional.businessId, invitation.businessId), eq(professional.id, invitation.professionalId)),
    )
    .where(eq(invitation.tokenHash, hashToken(token)));
  if (!found) throw notFound();
  if (isSpent(found)) throw expired();
  return {
    businessName: found.businessName,
    role: "profesional",
    professionalName: found.professionalName,
    expiresAt: found.expiresAt.toISOString(),
    emailHint: maskEmail(found.email),
  };
}

/** El negocio sale del token; no hay businessId del cliente. */
export async function acceptInvitation(
  token: string,
  invitee: { userId: string; email: string; emailVerified: boolean; sessionId: string },
) {
  if (!TOKEN_PATTERN.test(token)) throw notFound();
  return db.transaction(async (tx) => {
    const [found] = await tx.select().from(invitation).where(eq(invitation.tokenHash, hashToken(token))).for("update");
    if (!found) throw notFound();
    if (!invitee.emailVerified || invitee.email.toLowerCase() !== found.email) {
      throw forbidden("Esta invitación es para otro email.");
    }
    if (isSpent(found)) throw expired();
    const { businessId, professionalId } = found;
    await tx
      .select({ id: professional.id })
      .from(professional)
      .where(and(eq(professional.businessId, businessId), eq(professional.id, professionalId)))
      .for("update");
    const members = await tx.select().from(membership).where(eq(membership.businessId, businessId));
    if (members.some((m) => m.userId === invitee.userId)) {
      throw validationError(undefined, "Ya sos parte de este negocio.");
    }
    if (members.some((m) => m.professionalId === professionalId)) throw alreadyLinked();

    const [joined] = await tx
      .insert(membership)
      .values({ businessId, userId: invitee.userId, role: "profesional", professionalId })
      .returning({ id: membership.id });
    await tx
      .update(invitation)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitation.businessId, businessId), eq(invitation.id, found.id)));
    await tx
      .update(session)
      .set({ activeBusinessId: businessId })
      .where(and(eq(session.id, invitee.sessionId), isNull(session.activeBusinessId)));
    await notifyOwner(tx, {
      businessId,
      kind: "profesional_se_unio",
      data: {},
      sourceKey: noticeKey.joined(joined!.id),
      professionalId,
    });
    return { businessId, role: "profesional" as const, professionalId };
  });
}
