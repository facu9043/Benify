import { z } from "zod";
import { accessRequestStatuses } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { listAccessRequests } from "@/server/repos/access-requests";

const query = z.strictObject({ status: z.enum(accessRequestStatuses).default("nuevo") });

export const GET = route(async (request) => {
  await requireSuperAdmin(request);
  const { status } = parseInput(query, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listAccessRequests(status));
});
