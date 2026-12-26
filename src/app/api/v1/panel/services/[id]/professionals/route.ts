import { serviceProfessionalsSchema } from "@/contracts/services";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { updateService } from "@/server/repos/services";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const input = parseInput(serviceProfessionalsSchema, await readJson(request));
  const updated = await updateService(businessId, id, input);
  invalidatePublicPage(businessId);
  return Response.json(updated);
});
