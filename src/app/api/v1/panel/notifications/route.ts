import { ownerNotificationsQuery } from "@/contracts/owner-notifications";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { privateRoute } from "@/server/http/route";
import { listOwnerNotifications } from "@/server/repos/owner-notifications";

export const GET = privateRoute(async (request) => {
  const { businessId } = await requireMembership(request, { ...OWNER, allowSuspended: true });
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const { before } = parseInput(ownerNotificationsQuery, query);
  return Response.json(await listOwnerNotifications(businessId, before));
});
