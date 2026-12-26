import { brandColorSchema } from "@/contracts/business";
import { computeBrandColors } from "@/domain/brand-color";
import { parseInput } from "@/server/http/errors";
import { OWNER, requireMembership } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";

export const POST = route(async (request) => {
  // Solo calcula: también vale con el negocio suspendido.
  await requireMembership(request, { ...OWNER, writes: false });
  const { brandColor } = parseInput(brandColorSchema, await readJson(request));
  return Response.json(computeBrandColors(brandColor));
});
