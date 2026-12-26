import { updateProfessionalSchema } from "@/contracts/professionals";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { updateProfessional } from "@/server/repos/professionals";

export const PATCH = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const patch = parseInput(updateProfessionalSchema, await readJson(request));
  return Response.json(await updateProfessional(businessId, id, patch));
});
