import { activateInvitationSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { readJson, route } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { activateOwnerInvitation } from "@/server/services/owner-invitations";

interface TokenContext {
  params: Promise<{ token: string }>;
}

/** Sin sesión, pero con Origin: deja una cookie, así que otro sitio no puede dispararlo. */
export const POST = route<TokenContext>(async (request, context) => {
  const ip = clientIp(request);
  await enforceRateLimit(`owner-invite-activate:${ip}`, 10, 15 * 60);
  const input = parseInput(activateInvitationSchema, await readJson(request));
  const { token } = await context.params;
  const { next, cookies } = await activateOwnerInvitation(token, input, { headers: request.headers, ip });
  const response = Response.json({ next });
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
  return response;
});
