import { updateProfessionalSchema } from "@/contracts/professionals";
import { forbidden, parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { getProfessional, updateProfessional } from "@/server/repos/professionals";

/** El dueño, cualquiera del negocio; el profesional, solo el suyo. Uno de otro negocio es 404. */
export const GET = route<IdContext>(async (request, context) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  const id = await idParam(context);
  const found = await getProfessional(businessId, id);
  if (role !== "dueno" && id !== professionalId) throw forbidden();
  return Response.json(found);
});

export const PATCH = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const patch = parseInput(updateProfessionalSchema, await readJson(request));
  const updated = await updateProfessional(businessId, id, patch);
  invalidatePublicPage(businessId);
  return Response.json(updated);
});
