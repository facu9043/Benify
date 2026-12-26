import { professionalServicesSchema } from "@/contracts/professionals";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { replaceProfessionalServices } from "@/server/repos/professionals";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const { serviceIds } = parseInput(professionalServicesSchema, await readJson(request));
  const updated = await replaceProfessionalServices(businessId, id, serviceIds);
  invalidatePublicPage(businessId);
  return Response.json(updated);
});
