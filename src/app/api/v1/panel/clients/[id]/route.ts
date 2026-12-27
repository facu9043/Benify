import { clientFileQuerySchema, updateClientSchema } from "@/contracts/clients";
import { parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { getClientFile, updateClient } from "@/server/services/panel-clients";
import { panelContext } from "@/server/services/panel-viewer";

export const GET = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request, OWNER));
  const id = await idParam(context);
  const query = parseInput(clientFileQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await getClientFile(panel, id, query.historyCursor));
});

export const PATCH = route<IdContext>(async (request, context) => {
  const panel = panelContext(await requireMembership(request, OWNER));
  const id = await idParam(context);
  return Response.json(await updateClient(panel, id, parseInput(updateClientSchema, await readJson(request))));
});
