import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { manageToken } from "../db/schema";

/** Link de gestión (D-51): el token viaja en claro; en la base queda solo su SHA-256. */

export const TOKEN_DAYS_AFTER_END = 7;

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest();
export const managePath = (token: string) => `/gestion/${token}`;
export const tokenExpiry = (endsAt: Date) => new Date(endsAt.getTime() + TOKEN_DAYS_AFTER_END * 24 * 60 * 60 * 1000);

export async function issueManageToken(
  appointment: { id: string; businessId: string; endsAt: Date },
  executor: Pick<typeof db, "insert"> = db,
) {
  const token = newToken();
  const [row] = await executor
    .insert(manageToken)
    .values({
      businessId: appointment.businessId,
      appointmentId: appointment.id,
      tokenHash: hashToken(token),
      expiresAt: tokenExpiry(appointment.endsAt),
    })
    .returning({ id: manageToken.id });
  return { id: row!.id, token };
}

export async function revokeManageToken(id: string) {
  await db.update(manageToken).set({ revokedAt: new Date() }).where(eq(manageToken.id, id));
}
