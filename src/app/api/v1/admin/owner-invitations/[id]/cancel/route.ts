import { reasonSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import { noContent, readJson, type IdContext } from "@/server/http/route";
import { cancelOwnerInvitation } from "@/server/repos/owner-invitations";

export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await idParam(context);
  const { reason } = parseInput(reasonSchema, await readJson(request));
  await cancelOwnerInvitation(id, reason, admin);
  return noContent();
});
