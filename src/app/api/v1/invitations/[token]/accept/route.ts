import { requireSession } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { acceptInvitation } from "@/server/repos/invitations";
import { enforceRateLimit } from "@/server/security/rate-limit";

interface TokenContext {
  params: Promise<{ token: string }>;
}

export const POST = route<TokenContext>(async (request, context) => {
  const { user, sessionId } = await requireSession(request);
  await enforceRateLimit(`accept-invite:${user.id}`, 10, 15 * 60);
  const { token } = await context.params;
  return Response.json(
    await acceptInvitation(token, {
      userId: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      sessionId,
    }),
  );
}, { body: "none" });
