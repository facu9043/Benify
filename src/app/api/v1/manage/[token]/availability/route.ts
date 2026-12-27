import { manageAvailabilityQuerySchema } from "@/contracts/manage";
import { parseInput } from "@/server/http/errors";
import { manageRead, type TokenContext } from "@/server/http/manage-guard";
import { route } from "@/server/http/route";
import { getManageAvailability } from "@/server/services/manage";

export const GET = route<TokenContext>(async (request, context) => {
  const link = await manageRead(request, context);
  const query = parseInput(manageAvailabilityQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await getManageAvailability(link, query));
});
