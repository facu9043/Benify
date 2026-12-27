import { cancelFutureSchema } from "@/contracts/clients";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { cancelFutureTurns } from "@/server/services/panel-clients";
import { panelContext } from "@/server/services/panel-viewer";

export const POST = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request, OWNER));
  const id = await idParam(context);
  const result = await cancelFutureTurns(panel, id, parseInput(cancelFutureSchema, await readJson(request)));
  invalidatePublicPage(panel.businessId);
  return Response.json(result);
});
