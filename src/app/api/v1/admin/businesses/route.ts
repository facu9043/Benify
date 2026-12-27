import { businessListQuery } from "@/contracts/admin";
import { adminRoute } from "@/server/http/admin-route";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { listBusinesses } from "@/server/repos/admin-businesses";

export const GET = adminRoute(async (request) => {
  await requireSuperAdmin(request);
  const query = parseInput(businessListQuery, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listBusinesses(query));
});
