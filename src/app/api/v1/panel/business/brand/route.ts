import { brandColorSchema } from "@/contracts/business";
import { computeBrandColors } from "@/domain/brand-color";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { saveBrand } from "@/server/repos/business";

export const PUT = route(async (request) => {
  const { businessId } = await requireMembership(request, OWNER);
  const { brandColor } = parseInput(brandColorSchema, await readJson(request));
  const colors = computeBrandColors(brandColor);
  await saveBrand(businessId, colors);
  return Response.json(colors);
});
