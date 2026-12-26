import { idParam, OWNER, requireMembership } from "@/server/http/guards";
import { noContent, route, type IdContext } from "@/server/http/route";
import { discardImage, IMAGE_SIZES, readImageUpload, storeImage } from "@/server/images";
import { getProfessional, swapProfessionalPhoto } from "@/server/repos/professionals";

export const PUT = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const id = await idParam(context);
  // Antes de escribir en disco: un id ajeno no tiene que dejar archivos.
  await getProfessional(businessId, id);
  const { url } = await storeImage(businessId, await readImageUpload(request), IMAGE_SIZES.photo);
  await discardImage(await swapProfessionalPhoto(businessId, id, url));
  return Response.json({ url });
}, { body: "multipart" });

export const DELETE = route<IdContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  await discardImage(await swapProfessionalPhoto(businessId, await idParam(context), null));
  return noContent();
});
