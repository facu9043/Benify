import { idParam, requireMembership } from "@/server/http/guards";
import { route, type IdContext } from "@/server/http/route";
import { getAppointmentDetail } from "@/server/services/panel-agenda";
import { panelContext } from "@/server/services/panel-viewer";

export const GET = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request));
  return Response.json(await getAppointmentDetail(panel, await idParam(context)));
});
