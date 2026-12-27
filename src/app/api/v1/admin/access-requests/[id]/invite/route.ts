import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import type { IdContext } from "@/server/http/route";
import { createOwnerInvitation } from "@/server/repos/owner-invitations";
import { sendOwnerInvitation } from "@/server/services/owner-invitations";

export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const invitation = await createOwnerInvitation({ requestId: await idParam(context) }, admin);
  return Response.json(await sendOwnerInvitation(invitation), { status: 201 });
}, { body: "none" });
