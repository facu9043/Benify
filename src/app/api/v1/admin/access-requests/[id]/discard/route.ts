import { reasonSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { noContent, readJson, route, type IdContext } from "@/server/http/route";
import { discardAccessRequest } from "@/server/repos/access-requests";

/** No le avisa nada al interesado (CA-05.4). */
export const POST = route<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await idParam(context);
  const { reason } = parseInput(reasonSchema, await readJson(request));
  await discardAccessRequest(id, reason, admin);
  return noContent();
});
