import { reactivateSchema } from "@/contracts/admin";
import { adminRoute, businessIdParam } from "@/server/http/admin-route";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { readJson, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { reactivateBusiness } from "@/server/services/admin-subscription";

export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await businessIdParam(context);
  const { reason } = parseInput(reactivateSchema, await readJson(request));
  const result = await reactivateBusiness(id, reason, admin);
  if (result.changed) invalidatePublicPage(id);
  return Response.json(result);
});
