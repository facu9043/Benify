import { requireSession } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { acceptOwnerInvitation } from "@/server/services/owner-invitations";

interface TokenContext {
  params: Promise<{ token: string }>;
}

export const POST = route<TokenContext>(async (request, context) => {
  const { user, isSuperAdmin } = await requireSession(request);
  await enforceRateLimit(`owner-invite-accept:${user.id}`, 10, 15 * 60);
  const { token } = await context.params;
  return Response.json(
    await acceptOwnerInvitation(token, { userId: user.id, email: user.email, isSuperAdmin }, clientIp(request)),
  );
}, { body: "none" });
