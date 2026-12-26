import { weeklyScheduleSchema } from "@/contracts/professionals";
import { forbidden, parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { getProfessional } from "@/server/repos/professionals";
import { getWeeklySchedule, replaceWeeklySchedule } from "@/server/repos/schedule";

export const GET = route<IdContext>(async (request, context) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  const id = await idParam(context);
  await getProfessional(businessId, id);
  if (role !== "dueno" && id !== professionalId) throw forbidden();
  return Response.json({ weekly: await getWeeklySchedule(businessId, id) });
});

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const { weekly } = parseInput(weeklyScheduleSchema, await readJson(request));
  await replaceWeeklySchedule(businessId, id, weekly);
  return Response.json({ weekly: await getWeeklySchedule(businessId, id) });
});
