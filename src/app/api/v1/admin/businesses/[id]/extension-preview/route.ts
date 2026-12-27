import { extensionPreviewQuery } from "@/contracts/admin";
import { adminRoute, businessIdParam } from "@/server/http/admin-route";
import { parseInput } from "@/server/http/errors";
import { requireSuperAdmin } from "@/server/http/guards";
import type { IdContext } from "@/server/http/route";
import { previewExtension } from "@/server/repos/admin-businesses";

export const GET = adminRoute<IdContext>(async (request, context) => {
  await requireSuperAdmin(request);
  const id = await businessIdParam(context);
  const input = parseInput(extensionPreviewQuery, Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await previewExtension(id, input));
});
