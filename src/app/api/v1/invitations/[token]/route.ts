import { route } from "@/server/http/route";
import { previewInvitation } from "@/server/repos/invitations";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";

interface TokenContext {
  params: Promise<{ token: string }>;
}

/** Público: la autorización es el token, que no se registra en ningún lado. */
export const GET = route<TokenContext>(async (request, context) => {
  await enforceRateLimit(`invite-preview:${clientIp(request)}`, 30, 15 * 60);
  return Response.json(await previewInvitation((await context.params).token));
});
