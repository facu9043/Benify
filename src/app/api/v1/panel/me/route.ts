import type { MeDto } from "@/contracts/business";
import { requireSession } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { canCreateBusiness, listMemberships } from "@/server/repos/membership";

export const GET = route(async (request) => {
  const { user, activeBusinessId } = await requireSession(request);
  const memberships = await listMemberships(user.id);
  return Response.json({
    user,
    memberships,
    activeBusinessId: memberships.some((m) => m.businessId === activeBusinessId) ? activeBusinessId : null,
    canCreateBusiness: await canCreateBusiness(user.id),
  } satisfies MeDto);
});
