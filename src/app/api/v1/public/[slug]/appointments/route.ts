import { createPublicAppointmentSchema } from "@/contracts/public";
import { parseInput } from "@/server/http/errors";
import { readJson, route, type SlugContext } from "@/server/http/route";
import { clientIp } from "@/server/security/client-ip";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { createPublicAppointment, fakeAppointment } from "@/server/services/booking";
import { requireBookableBusiness } from "@/server/services/public-business";

export const POST = route<SlugContext>(
  async (request, context) => {
    await enforceRateLimit(`booking-ip:${clientIp(request)}`, 10, 10 * 60);
    const business = await requireBookableBusiness((await context.params).slug);
    const input = parseInput(createPublicAppointmentSchema, await readJson(request));
    if (input.website !== undefined && input.website !== null && input.website !== "") {
      console.warn("[reserva] honeypot completado: no se creó nada");
      return Response.json(await fakeAppointment(business, input), { status: 201 });
    }
    return Response.json(await createPublicAppointment(business, input), { status: 201 });
  },
  { public: true },
);
