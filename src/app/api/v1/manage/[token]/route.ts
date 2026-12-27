import { manageRead, type TokenContext } from "@/server/http/manage-guard";
import { route } from "@/server/http/route";
import { getManageView } from "@/server/services/manage";

export const GET = route<TokenContext>(async (request, context) => {
  const link = await manageRead(request, context);
  return Response.json(await getManageView(link));
});
