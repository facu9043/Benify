import { professionalServicesSchema } from "@/contracts/professionals";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { replaceProfessionalServices } from "@/server/repos/professionals";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const { serviceIds } = parseInput(professionalServicesSchema, await readJson(request));
  return Response.json(await replaceProfessionalServices(businessId, id, serviceIds));
});
