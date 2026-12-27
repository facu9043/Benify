import { OWNER, requireMembership } from "@/server/http/guards";
import { privateRoute } from "@/server/http/route";
import { unreadCount } from "@/server/repos/owner-notifications";

export const GET = privateRoute(async (request) => {
  const { businessId } = await requireMembership(request, { ...OWNER, allowSuspended: true });
  return Response.json(await unreadCount(businessId));
});
