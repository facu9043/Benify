import { activeBusinessSchema } from "@/contracts/business";
import { notFound, parseInput } from "@/server/http/errors";
import { requireSession } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { findMembership, setActiveBusiness } from "@/server/repos/membership";

export const PUT = route(async (request) => {
  const { user, sessionId } = await requireSession(request);
  const { businessId } = parseInput(activeBusinessSchema, await readJson(request));
  if (!(await findMembership(businessId, user.id))) throw notFound();
  await setActiveBusiness(sessionId, user.id, businessId);
  return Response.json({ activeBusinessId: businessId });
});
