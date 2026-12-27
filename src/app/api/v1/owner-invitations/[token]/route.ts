import { route } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { withMinDuration } from "@/server/security/min-duration";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { previewOwnerInvitation } from "@/server/services/owner-invitations";

const MIN_MS = 150;

interface TokenContext {
  params: Promise<{ token: string }>;
}

/** Público: la autorización es el token, que no se registra en ningún lado. No lo consume. */
export const GET = route<TokenContext>(async (request, context) => {
  await enforceRateLimit(`owner-invite-preview:${clientIp(request)}`, 30, 15 * 60);
  const { token } = await context.params;
  return withMinDuration(MIN_MS, async () => Response.json(await previewOwnerInvitation(token)));
});
