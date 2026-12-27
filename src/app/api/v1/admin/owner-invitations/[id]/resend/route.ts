import { ApiError } from "@/server/http/errors";
import { idParam, requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import type { IdContext } from "@/server/http/route";
import { findOwnerInvitation, notPending, renewOwnerInvitation } from "@/server/repos/owner-invitations";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { sendOwnerInvitation } from "@/server/services/owner-invitations";

const PER_HOUR = 3;

export const POST = adminRoute<IdContext>(async (request, context) => {
  const admin = await requireSuperAdmin(request);
  const id = await idParam(context);
  if ((await findOwnerInvitation(id)).status !== "pendiente") throw notPending();
  try {
    await enforceRateLimit(`owner-invite-resend:${id}`, PER_HOUR, 60 * 60);
  } catch (error) {
    // CA-07.3: el texto es propio; el último link sigue valiendo.
    if (error instanceof ApiError) {
      throw new ApiError(429, error.code, "Ya enviamos un email hace poco. Esperá unos minutos para reenviar.", undefined, error.headers);
    }
    throw error;
  }
  return Response.json(await sendOwnerInvitation(await renewOwnerInvitation(id, admin)));
}, { body: "none" });
