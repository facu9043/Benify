import { supportEmail } from "@/config/support";
import type { MeDto } from "@/contracts/business";
import { requireSession } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { createBlockedReason, listMemberships } from "@/server/repos/membership";
import { ownerInvitationPrefill } from "@/server/repos/owner-invitations";

export const GET = route(async (request) => {
  const { user, activeBusinessId, isSuperAdmin, twoFactorEnabled } = await requireSession(request);
  const memberships = await listMemberships(user.id);
  const blocked = await createBlockedReason(user.id);
  return Response.json({
    user: { ...user, isSuperAdmin, twoFactorEnabled },
    memberships,
    activeBusinessId: memberships.some((m) => m.businessId === activeBusinessId) ? activeBusinessId : null,
    canCreateBusiness: blocked === null,
    createBlockedReason: blocked,
    ownerInvitationPrefill: await ownerInvitationPrefill(user.id),
    supportEmail: supportEmail(),
  } satisfies MeDto);
});
