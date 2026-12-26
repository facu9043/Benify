import { clientIp } from "../security/client-ip";
import { hashToken } from "../security/manage-token";
import { enforceRateLimit } from "../security/rate-limit";
import { resolveManageLink } from "../services/manage";

export interface TokenContext {
  params: Promise<{ token: string }>;
}

/**
 * D-54: límites por IP y, en las acciones, por link (la clave es el hash, nunca el token).
 * D-57: además por turno, porque reprogramar entrega un link nuevo.
 */
export async function manageRead(request: Request, context: TokenContext) {
  await enforceRateLimit(`manage-get:${clientIp(request)}`, 60, 60);
  return resolveManageLink((await context.params).token);
}

export async function manageAction(request: Request, context: TokenContext) {
  await enforceRateLimit(`manage-action:${clientIp(request)}`, 30, 60);
  const { token } = await context.params;
  const link = await resolveManageLink(token);
  await enforceRateLimit(`manage-token:${hashToken(token).toString("hex")}`, 10, 60 * 60);
  await enforceRateLimit(`manage-turn:${link.appointmentId}`, 10, 60 * 60);
  return { link, token };
}
