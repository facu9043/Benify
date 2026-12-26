import { createServiceSchema } from "@/contracts/services";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { createService, listServices } from "@/server/repos/services";

export const GET = route(async (request) => {
  const { businessId, role } = await requireMembership(request);
  return Response.json(await listServices(businessId, { onlyActive: role !== "dueno" }));
});

export const POST = route(async (request) => {
  const { businessId } = await requireMembership(request, OWNER);
  const input = parseInput(createServiceSchema, await readJson(request));
  const created = await createService(businessId, input);
  invalidatePublicPage(businessId);
  return Response.json(created, { status: 201 });
});
