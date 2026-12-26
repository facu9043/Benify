import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { noContent, route, type IdContext } from "@/server/http/route";
import { discardImage, IMAGE_SIZES, readImageUpload, storeImage } from "@/server/images";
import { invalidatePublicPage } from "@/server/public-cache";
import { getProfessional, swapProfessionalPhoto } from "@/server/repos/professionals";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  // Antes de escribir en disco: un id ajeno no tiene que dejar archivos.
  await getProfessional(businessId, id);
  const { url } = await storeImage(businessId, await readImageUpload(request), IMAGE_SIZES.photo);
  const previous = await swapProfessionalPhoto(businessId, id, url);
  invalidatePublicPage(businessId);
  await discardImage(previous);
  return Response.json({ url });
}, { body: "multipart" });

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const previous = await swapProfessionalPhoto(businessId, await idParam(context), null);
  invalidatePublicPage(businessId);
  await discardImage(previous);
  return noContent();
});
