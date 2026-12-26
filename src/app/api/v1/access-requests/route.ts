import { accessRequestSchema } from "@/contracts/owners";
import { ApiError, parseInput } from "@/server/http/errors";
import { readJson, route } from "@/server/http/route";
import { saveAccessRequest, tooManyRequests } from "@/server/repos/access-requests";
import { clientIp } from "@/server/security/client-ip";
import { withMinDuration } from "@/server/security/min-duration";
import { enforceRateLimit } from "@/server/security/rate-limit";

/** Todo pedido aceptado tarda al menos esto, se haya guardado o no (CA-02.2). */
const MIN_MS = 400;
const PER_IP_PER_HOUR = 5;

/** Público y sin sesión, pero solo desde las páginas de BENi (Origin). No manda ningún email. */
export const POST = route(async (request) => {
  const { website, ...input } = parseInput(accessRequestSchema, await readJson(request));
  return withMinDuration(MIN_MS, async () => {
    try {
      await enforceRateLimit(`access-request:${clientIp(request)}`, PER_IP_PER_HOUR, 60 * 60);
    } catch (error) {
      if (error instanceof ApiError) throw tooManyRequests(Number(error.headers?.["Retry-After"]));
      throw error;
    }
    await saveAccessRequest(input, Boolean(website));
    return Response.json({}, { status: 202 });
  });
});
