import { clientLookupQuerySchema } from "@/contracts/clients";
import { parseInput } from "@/server/http/errors";
import { requireMembership } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { lookupClients } from "@/server/services/panel-clients";
import { panelContext } from "@/server/services/panel-viewer";

export const GET = route(async (request) => {
  const context = panelContext(await requireMembership(request));
  const { q } = parseInput(clientLookupQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json({ clients: await lookupClients(context, q) });
});
