import { notFound } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { noContent, route } from "@/server/http/route";
import { discardImage, IMAGE_SIZES, readImageUpload, storeImage } from "@/server/images";
import { invalidatePublicPage } from "@/server/public-cache";
import { swapBusinessImage } from "@/server/repos/business";

interface KindContext {
  params: Promise<{ kind: string }>;
}

async function imageKind(context: KindContext) {
  const { kind } = await context.params;
  if (kind !== "logo" && kind !== "cover") throw notFound();
  return kind;
}

export const PUT = route<KindContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const kind = await imageKind(context);
  const { url } = await storeImage(businessId, await readImageUpload(request), IMAGE_SIZES[kind]);
  const previous = await swapBusinessImage(businessId, kind, url);
  invalidatePublicPage(businessId);
  await discardImage(previous);
  return Response.json({ url });
}, { body: "multipart" });

export const DELETE = route<KindContext>(async (request, context) => {
  const { businessId } = await requireMembership(request, OWNER);
  const kind = await imageKind(context);
  const previous = await swapBusinessImage(businessId, kind, null);
  invalidatePublicPage(businessId);
  await discardImage(previous);
  return noContent();
});
