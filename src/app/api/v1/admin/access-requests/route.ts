import { z } from "zod";
import { accessRequestStatuses } from "@/contracts/owners";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { adminRoute } from "@/server/http/admin-route";
import { listAccessRequests } from "@/server/repos/access-requests";

const query = z.strictObject({ status: z.enum(accessRequestStatuses).default("nuevo") });

export const GET = adminRoute(async (request) => {
  await requireSuperAdmin(request);
  const { status } = parseInput(query, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await listAccessRequests(status));
});
