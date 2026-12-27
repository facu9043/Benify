import { resendSchema } from "@/contracts/agenda";
import { parseInput } from "@/server/http/errors";
import { idParam, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { resendNotification } from "@/server/services/panel-emails";
import { panelContext } from "@/server/services/panel-viewer";

export const POST = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request));
  const id = await idParam(context);
  const { version } = parseInput(resendSchema, await readJson(request));
  return Response.json(await resendNotification(panel, id, version));
});
