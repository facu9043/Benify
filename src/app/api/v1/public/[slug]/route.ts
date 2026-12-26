import { route, type SlugContext } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getPublicBusiness } from "@/server/services/public-business";

export const GET = route<SlugContext>(async (request, context) => {
  await enforceRateLimit(`public-get:${clientIp(request)}`, 120, 60);
  const { slug } = await context.params;
  return Response.json(await getPublicBusiness(slug), { headers: { "Cache-Control": "public, max-age=60" } });
});
