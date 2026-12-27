import { z } from "zod";
import { inviteOwnerSchema } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import { readJson } from "@/server/http/route";
import { createOwnerInvitation, listPendingInvitations } from "@/server/repos/owner-invitations";
import { sendOwnerInvitation } from "@/server/services/owner-invitations";

const query = z.strictObject({ status: z.literal("pendiente").default("pendiente") });

export const GET = adminRoute(async (request) => {
  await requireSuperAdmin(request);
  parseInput(query, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json({ items: await listPendingInvitations() });
});

export const POST = adminRoute(async (request) => {
  const admin = await requireSuperAdmin(request);
  const input = parseInput(inviteOwnerSchema, await readJson(request));
  const invitation = await createOwnerInvitation(input, admin);
  return Response.json(await sendOwnerInvitation(invitation), { status: 201 });
});
