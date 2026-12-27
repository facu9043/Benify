import { auditQuery } from "@/contracts/admin";
import { adminRoute } from "@/server/http/admin-route";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import { listAudit } from "@/server/repos/admin-audit";

export const GET = adminRoute(async (request) => {
  await requireSuperAdmin(request);
  return Response.json(await listAudit(parseInput(auditQuery, Object.fromEntries(new URL(request.url).searchParams))));
});
