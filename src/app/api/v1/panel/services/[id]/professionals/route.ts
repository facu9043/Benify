import { serviceProfessionalsSchema } from "@/contracts/services";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { updateService } from "@/server/repos/services";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const input = parseInput(serviceProfessionalsSchema, await readJson(request));
  return Response.json(await updateService(businessId, id, input));
});
