import { adminRoute, businessIdParam } from "@/server/http/admin-route";
import { requireSuperAdmin } from "@/server/http/guards";
import type { IdContext } from "@/server/http/route";
import { getBusinessDetail } from "@/server/repos/admin-businesses";

export const GET = adminRoute<IdContext>(async (request, context) => {
  await requireSuperAdmin(request);
  return Response.json(await getBusinessDetail(await businessIdParam(context)));
});
