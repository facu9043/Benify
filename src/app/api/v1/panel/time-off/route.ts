import { createTimeOffSchema, timeOffQuerySchema } from "@/contracts/time-off";
import { parseInput } from "@/server/http/errors";
import { requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { createTimeOff, listTimeOff } from "@/server/repos/time-off";

export const GET = route(async (request) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  const { from, to } = parseInput(timeOffQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listTimeOff(businessId, from, to, role === "dueno" ? undefined : professionalId));
});

export const POST = route(async (request) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  const input = parseInput(createTimeOffSchema, await readJson(request));
  const ownOnly = role === "dueno" ? undefined : professionalId;
  const created = await createTimeOff(businessId, input, ownOnly);
  invalidatePublicPage(businessId);
  return Response.json(created, { status: 201 });
});
