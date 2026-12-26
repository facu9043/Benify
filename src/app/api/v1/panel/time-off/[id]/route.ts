import { idParam, requireMembership } from "@/server/http/guards";
import { noContent, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { deleteTimeOff } from "@/server/repos/time-off";

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  await deleteTimeOff(businessId, await idParam(context), role === "dueno" ? undefined : professionalId);
  invalidatePublicPage(businessId);
  return noContent();
});
