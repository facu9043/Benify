import { isAPIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { OwnerInvitationPreviewDto, SentInvitationDto } from "@/contracts/owners";
import { ADMIN_TIME_ZONE, toZonedIso } from "@/domain/time";
import { auth } from "../auth";
import { db } from "../db/client";
import { lockDb } from "../db/lock-client";
import { ownerInvitation, user } from "../db/schema";
import { emailSender } from "../email";
import { ownerInvitationEmail } from "../email/templates";
import { appOrigin } from "../env";
import { ApiError, forbidden, notFound, validationError } from "../http/errors";
import { describeError } from "../log";
import { findAccount } from "../repos/accounts";
import { writeAudit } from "../repos/audit";
import { liveToken, markSent, type OutgoingInvitation } from "../repos/owner-invitations";
import { clearLoginFailures } from "../security/lockout";
import { runAsOwnerActivation } from "../signup-gate";

export const EMAIL_TIMEOUT_MS = 5000;
const NEXT_STEP = "/panel/alta";

export const invitationUrl = (token: string) => `${appOrigin()}/invitacion-negocio/${token}`;

/** Envío sincrónico con tiempo máximo: si no sale, la invitación queda "No se pudo enviar". */
export async function sendOwnerInvitation(invitation: OutgoingInvitation): Promise<SentInvitationDto> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      emailSender().send(
        ownerInvitationEmail(invitation.email, invitation.name, invitationUrl(invitation.token), invitation.hasAccount),
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("tiempo de envío agotado")), EMAIL_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    console.error(`[invitaciones] no se pudo enviar | ${describeError(error)}`);
    throw new ApiError(502, "EMAIL_FAILED", "No pudimos enviar el email. Probá reenviar.");
  } finally {
    clearTimeout(timer);
  }
  await markSent(invitation.id, invitation.tokenHash);
  return {
    id: invitation.id,
    email: invitation.email,
    hasAccount: invitation.hasAccount,
    expiresAt: toZonedIso(invitation.expiresAt, ADMIN_TIME_ZONE),
  };
}

/** No consume el link (CA-08.1). */
export async function previewOwnerInvitation(token: string): Promise<OwnerInvitationPreviewDto> {
  const [row] = await db.select().from(ownerInvitation).where(liveToken(token));
  if (!row) throw notFound();
  return {
    email: row.email,
    name: row.name,
    hasAccount: (await findAccount(row.email)) !== null,
    businessName: row.businessName,
    category: row.category,
  };
}

const accountExists = () =>
  new ApiError(409, "ACCOUNT_EXISTS", "Ya tenés una cuenta con este email. Ingresá para aceptar la invitación.");

type Transaction = Parameters<Parameters<typeof lockDb.transaction>[0]>[0];

/** La invitación bloqueada hasta el final: dos activaciones, o cancelar y activar, van en fila. */
async function lockInvitation(tx: Transaction, token: string) {
  const [row] = await tx.select().from(ownerInvitation).where(liveToken(token)).for("update");
  if (!row) throw notFound();
  return row;
}

/** Habilita la cuenta como dueña y gasta el link, en la misma transacción. */
async function consume(tx: Transaction, invitation: { id: string; email: string }, userId: string, ip: string) {
  await tx.update(user).set({ canOwnBusiness: true, emailVerified: true }).where(eq(user.id, userId));
  await tx
    .update(ownerInvitation)
    .set({ status: "aceptada", acceptedAt: new Date(), acceptedUserId: userId })
    .where(eq(ownerInvitation.id, invitation.id));
  await writeAudit(
    {
      actorUserId: userId,
      action: "owner_invitation.accept",
      targetTable: "owner_invitation",
      targetId: invitation.id,
      before: { email: invitation.email, status: "pendiente" },
      after: { email: invitation.email, status: "aceptada", userId },
      ip,
    },
    tx,
  );
}

async function createOwnerAccount(email: string, name: string, password: string): Promise<string> {
  try {
    const created = await runAsOwnerActivation(email, () => auth.api.signUpEmail({ body: { email, name, password } }));
    return created.user.id;
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const code = error.body?.code;
    if (code === "PASSWORD_COMPROMISED") throw validationError({ password: error.body!.message! });
    if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
      throw validationError({ password: "La contraseña tiene que tener entre 10 y 128 caracteres." });
    }
    if (code === "FAILED_TO_CREATE_USER") throw accountExists();
    throw error;
  }
}

/**
 * Crea la cuenta del invitado y la deja con sesión. La cuenta la escribe Better Auth por otra
 * conexión: si algo falla después, queda una cuenta sin habilitar y la invitación sigue vigente, así
 * que entra por "ingresar y aceptar" (CL-I12).
 */
export async function activateOwnerInvitation(
  token: string,
  input: { name: string; password: string },
  client: { headers: Headers; ip: string },
): Promise<{ next: string; cookies: string[] }> {
  const email = await lockDb.transaction(async (tx) => {
    const invitation = await lockInvitation(tx, token);
    if (await findAccount(invitation.email, tx)) throw accountExists();
    const userId = await createOwnerAccount(invitation.email, input.name, input.password);
    // Con verificación obligatoria, un email ya tomado devuelve un usuario inventado, no un error.
    const [created] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId));
    if (!created) throw accountExists();
    await consume(tx, invitation, userId, client.ip);
    return invitation.email;
  });
  try {
    // Un tercero pudo dejar el email bloqueado a fuerza de intentos: quien probó tener el link entra.
    await clearLoginFailures(email);
    const signedIn = await auth.api.signInEmail({
      body: { email, password: input.password },
      headers: client.headers,
      returnHeaders: true,
    });
    return { next: NEXT_STEP, cookies: signedIn.headers.getSetCookie() };
  } catch (error) {
    console.error(`[invitaciones] cuenta creada sin poder iniciar sesión | ${describeError(error)}`);
    return { next: "/ingresar", cookies: [] };
  }
}

/** Para una cuenta que ya existe: solo con la sesión del mismo email (CA-10.4). */
export async function acceptOwnerInvitation(
  token: string,
  invitee: { userId: string; email: string; isSuperAdmin: boolean },
  ip: string,
): Promise<{ next: string }> {
  await lockDb.transaction(async (tx) => {
    const invitation = await lockInvitation(tx, token);
    if (invitee.email.toLowerCase() !== invitation.email) {
      throw new ApiError(403, "INVITATION_EMAIL_MISMATCH", "Esta invitación es para otro email.");
    }
    if (invitee.isSuperAdmin) throw forbidden("La cuenta de administración no puede ser dueña de un negocio.");
    await consume(tx, invitation, invitee.userId, ip);
  });
  return { next: NEXT_STEP };
}
