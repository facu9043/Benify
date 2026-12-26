import { updateServiceSchema } from "@/contracts/services";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { noContent, readJson, route, type IdContext } from "@/server/http/route";
import { removeService, updateService } from "@/server/repos/services";

export const PATCH = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const patch = parseInput(updateServiceSchema, await readJson(request));
  return Response.json(await updateService(businessId, id, patch));
});

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const outcome = await removeService(businessId, await idParam(context));
  return outcome === "deleted" ? noContent() : Response.json({ deactivated: true });
});
