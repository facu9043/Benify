import { inviteSchema } from "@/contracts/professionals";
import { emailSender } from "@/server/email";
import { invitationEmail } from "@/server/email/templates";
import { appOrigin } from "@/server/env";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { createInvitation } from "@/server/repos/invitations";
import { enforceRateLimit } from "@/server/security/rate-limit";

export const POST = route<IdContext>(async (request, context) => {
  const { businessId, user } = await requireMembership(request, OWNER);
  const professionalId = await idParam(context);
  const { email } = parseInput(inviteSchema, await readJson(request));
  // Manda correo a una dirección que elige el usuario: hay que frenar el abuso.
  await enforceRateLimit(`invite:${user.id}`, 10, 60 * 60);
  const { token, expiresAt, businessName } = await createInvitation(businessId, {
    professionalId,
    email,
    createdBy: user.id,
  });
  await emailSender().send(invitationEmail(email, businessName, `${appOrigin()}/invitacion/${token}`));
  return Response.json({ email, expiresAt: expiresAt.toISOString() }, { status: 201 });
});
