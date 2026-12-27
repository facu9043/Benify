import { markNotificationsReadSchema } from "@/contracts/owner-notifications";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { privateRoute, readJson } from "@/server/http/route";
import { markOwnerNotificationsRead } from "@/server/repos/owner-notifications";

export const POST = privateRoute(async (request) => {
  const { businessId } = await requireMembership(request, { ...OWNER, allowSuspended: true });
  const input = parseInput(markNotificationsReadSchema, await readJson(request));
  return Response.json(await markOwnerNotificationsRead(businessId, input));
});
