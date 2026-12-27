import { agendaQuerySchema } from "@/contracts/agenda";
import { parseInput } from "@/server/http/errors";
import { requireMembership } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { getAgenda } from "@/server/services/panel-agenda";
import { panelContext } from "@/server/services/panel-viewer";

export const GET = route(async (request) => {
  const context = panelContext(await requireMembership(request));
  const query = parseInput(agendaQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await getAgenda(context, query));
});
