import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { noContent, route, type IdContext } from "@/server/http/route";
import { deleteTimeOff } from "@/server/repos/time-off";

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  await deleteTimeOff(businessId, await idParam(context));
  return noContent();
});
