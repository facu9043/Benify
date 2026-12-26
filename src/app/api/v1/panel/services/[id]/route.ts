import { updateServiceSchema } from "@/contracts/services";
import { forbidden, notFound, parseInput } from "@/server/http/errors";
import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { noContent, readJson, route, type IdContext } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { getService, removeService, updateService } from "@/server/repos/services";

export const GET = route<IdContext>(async (request, context) => {
  const { businessId, role, professionalId } = await requireMembership(request);
  const found = await getService(businessId, await idParam(context));
  if (role !== "dueno") {
    // Uno inactivo tampoco aparece en su lista; uno activo que no hace no es "suyo".
    if (!found.active) throw notFound();
    if (!professionalId || !found.professionalIds.includes(professionalId)) throw forbidden();
  }
  return Response.json(found);
});

export const PATCH = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  const patch = parseInput(updateServiceSchema, await readJson(request));
  const updated = await updateService(businessId, id, patch);
  invalidatePublicPage(businessId);
  return Response.json(updated);
});

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const outcome = await removeService(businessId, await idParam(context));
  invalidatePublicPage(businessId);
  return outcome === "deleted" ? noContent() : Response.json({ deactivated: true });
});
