import { createPanelAppointmentSchema } from "@/contracts/agenda";
import { parseInput } from "@/server/http/errors";
import { requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { createPanelAppointment } from "@/server/services/panel-appointments";
import { panelContext } from "@/server/services/panel-viewer";

export const POST = route(async (request) => {
  const context = panelContext(await requireMembership(request));
  const input = parseInput(createPanelAppointmentSchema, await readJson(request));
  const { dto, repeated } = await createPanelAppointment(context, input);
  invalidatePublicPage(context.businessId);
  return Response.json(dto, { status: repeated ? 200 : 201 });
});
