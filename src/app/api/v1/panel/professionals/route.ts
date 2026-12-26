import { createProfessionalSchema } from "@/contracts/professionals";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { createProfessional, listProfessionals } from "@/server/repos/professionals";

export const GET = route(async (request) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  if (role === "dueno") return Response.json(await listProfessionals(businessId));
  return Response.json(professionalId ? await listProfessionals(businessId, professionalId) : []);
});

export const POST = route(async (request) => {
  const { businessId } = await requireMembership(request, OWNER);
  const input = parseInput(createProfessionalSchema, await readJson(request));
  const created = await createProfessional(businessId, input);
  invalidatePublicPage(businessId);
  return Response.json(created, { status: 201 });
});
