import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "./db/client";
import { invitation } from "./db/schema";
import { hashToken } from "./repos/invitations";

// D-61: quién puede crear una cuenta. La marca de activación vive solo en el servidor: ningún dato
// de un pedido HTTP puede encenderla. En globalThis para que todos los paquetes de Next vean la misma.
const globalForGate = globalThis as unknown as { beniOwnerActivation?: AsyncLocalStorage<{ email: string }> };
const activation = (globalForGate.beniOwnerActivation ??= new AsyncLocalStorage<{ email: string }>());

/** Solo para el servicio que activa una invitación de dueño, ya validada. */
export const runAsOwnerActivation = <T>(email: string, work: () => Promise<T>): Promise<T> =>
  activation.run({ email: email.toLowerCase() }, work);

export const isOwnerActivation = (email: string) => activation.getStore()?.email === email.toLowerCase();

/**
 * (a) activación de dueño de ese email, o (b) el token de una invitación de profesional vigente
 * para ese mismo email (D-62). El email solo no alcanza: quien lo conoce no recibió el enlace.
 */
export async function canCreateAccount(email: string, invitationToken: unknown): Promise<boolean> {
  const normalized = email.toLowerCase();
  if (isOwnerActivation(normalized)) return true;
  if (typeof invitationToken !== "string" || !invitationToken) return false;
  const [pending] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(invitation.tokenHash, hashToken(invitationToken)),
        sql`lower(${invitation.email}) = ${normalized}`,
        isNull(invitation.acceptedAt),
        gt(invitation.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return Boolean(pending);
}
