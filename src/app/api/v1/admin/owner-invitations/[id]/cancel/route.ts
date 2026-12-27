import { reasonSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { noContent, readJson, route, type IdContext } from "@/server/http/route";
import { cancelOwnerInvitation } from "@/server/repos/owner-invitations";

export const POST = route<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await idParam(context);
  const { reason } = parseInput(reasonSchema, await readJson(request));
  await cancelOwnerInvitation(id, reason, admin);
  return noContent();
});
