import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { route, type IdContext } from "@/server/http/route";
import { createOwnerInvitation } from "@/server/repos/owner-invitations";
import { sendOwnerInvitation } from "@/server/services/owner-invitations";

export const POST = route<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const invitation = await createOwnerInvitation({ requestId: await idParam(context) }, admin);
  return Response.json(await sendOwnerInvitation(invitation), { status: 201 });
}, { body: "none" });
