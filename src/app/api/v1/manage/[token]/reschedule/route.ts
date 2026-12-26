import { manageRescheduleSchema } from "@/contracts/manage";
import { parseInput } from "@/server/http/errors";
import { manageAction, type TokenContext } from "@/server/http/manage-guard";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { rescheduleByLink } from "@/server/services/manage";

export const POST = route<TokenContext>(async (request, context) => {
  const { link, token } = await manageAction(request, context);
  const input = parseInput(manageRescheduleSchema, await readJson(request));
  const view = await rescheduleByLink(link, token, input);
  invalidatePublicPage(link.businessId);
  return Response.json(view);
});
