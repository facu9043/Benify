import { cancelPanelAppointmentSchema } from "@/contracts/agenda";
import { parseInput } from "@/server/http/errors";
import { idParam, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { cancelFromPanel } from "@/server/services/panel-appointments";
import { panelContext } from "@/server/services/panel-viewer";

export const POST = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request));
  const id = await idParam(context);
  const result = await cancelFromPanel(panel, id, parseInput(cancelPanelAppointmentSchema, await readJson(request)));
  invalidatePublicPage(panel.businessId);
  return Response.json(result);
});
