import { reasonSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import { noContent, readJson, type IdContext } from "@/server/http/route";
import { discardAccessRequest } from "@/server/repos/access-requests";

/** No le avisa nada al interesado (CA-05.4). */
export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await idParam(context);
  const { reason } = parseInput(reasonSchema, await readJson(request));
  await discardAccessRequest(id, reason, admin);
  return noContent();
});
