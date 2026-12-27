import { manageCancelSchema } from "@/contracts/manage";
import { parseInput } from "@/server/http/errors";
import { manageAction, type TokenContext } from "@/server/http/manage-guard";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { cancelByLink } from "@/server/services/manage";

// Sin `public`: exige Origin propio además del Content-Type (I6).
export const POST = route<TokenContext>(async (request, context) => {
  const { link } = await manageAction(request, context);
  const { reason } = parseInput(manageCancelSchema, await readJson(request));
  const view = await cancelByLink(link, reason ?? null);
  // El hueco liberado cambia el "próximo lugar libre".
  invalidatePublicPage(link.businessId);
  return Response.json(view);
});
