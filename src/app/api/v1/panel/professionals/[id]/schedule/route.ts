import { weeklyScheduleSchema } from "@/contracts/professionals";
import { forbidden, parseInput } from "@/server/http/errors";
import { idParam, requireMembership, type MembershipContext } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { getProfessional } from "@/server/repos/professionals";
import { getWeeklySchedule, replaceWeeklySchedule } from "@/server/repos/schedule";

/** D-41: el dueño, cualquiera del negocio; el profesional, solo el suyo. Uno de otro negocio es 404. */
async function assertCanUse({ businessId, role, professionalId }: MembershipContext, id: string) {
  await getProfessional(businessId, id);
  if (role !== "dueno" && id !== professionalId) throw forbidden();
}

export const GET = route<IdContext>(async (request, context) => {
  const membership = await requireMembership(request);
  const { businessId } = membership;
  const id = await idParam(context);
  await assertCanUse(membership, id);
  return Response.json({ weekly: await getWeeklySchedule(businessId, id) });
});

export const PUT = route<IdContext>(async (request, context) => {
  const membership = await requireMembership(request);
  const { businessId } = membership;
  const id = await idParam(context);
  await assertCanUse(membership, id);
  const { weekly } = parseInput(weeklyScheduleSchema, await readJson(request));
  await replaceWeeklySchedule(businessId, id, weekly);
  invalidatePublicPage(businessId);
  return Response.json({ weekly: await getWeeklySchedule(businessId, id) });
});
