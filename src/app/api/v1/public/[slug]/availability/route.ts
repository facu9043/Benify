import { availabilityQuerySchema } from "@/contracts/public";
import { parseInput } from "@/server/http/errors";
import { route, type SlugContext } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getAvailability } from "@/server/services/availability";
import { requireBookableBusiness } from "@/server/services/public-business";

export const GET = route<SlugContext>(async (request, context) => {
  // El mismo contador que la página: 120 lecturas públicas por minuto y por IP.
  await enforceRateLimit(`public-get:${clientIp(request)}`, 120, 60);
  const business = await requireBookableBusiness((await context.params).slug);
  const query = parseInput(availabilityQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await getAvailability(business, query));
});
