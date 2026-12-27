import { clientListQuerySchema } from "@/contracts/clients";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { listClients } from "@/server/services/panel-clients";

export const GET = route(async (request) => {
  const { businessId } = await requireMembership(request, OWNER);
  const { q, cursor } = parseInput(clientListQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listClients(businessId, q, cursor));
});
