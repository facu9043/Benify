import { extendSchema } from "@/contracts/admin";
import { adminRoute, businessIdParam } from "@/server/http/admin-route";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { readJson, type IdContext } from "@/server/http/route";
import { extendSubscription } from "@/server/services/admin-subscription";

export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await businessIdParam(context);
  const input = parseInput(extendSchema, await readJson(request));
  return Response.json(await extendSubscription(id, input, admin));
});
