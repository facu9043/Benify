import { slugCheckSchema, type SlugCheckDto } from "@/contracts/business";
import { normalizeSlug, parseSlug } from "@/domain/slug";
import { parseInput } from "@/server/http/errors";
import { requireSession } from "@/server/http/guards";
import { route } from "@/server/http/route";
import { slugTakenBy } from "@/server/repos/business";
import { enforceRateLimit } from "@/server/security/rate-limit";

export const GET = route(async (request) => {
  const { user } = await requireSession(request);
  await enforceRateLimit(`slug-check:${user.id}`, 30, 60);
  const query = parseInput(slugCheckSchema, Object.fromEntries(new URL(request.url).searchParams));
  const slug = normalizeSlug(query.slug);
  const parsed = parseSlug(slug);
  const reason: SlugCheckDto["reason"] = !parsed.ok
    ? parsed.reason === "reserved"
      ? "reserved"
      : "invalid"
    : (await slugTakenBy(slug))
      ? "taken"
      : null;
  return Response.json({ slug, available: reason === null, reason } satisfies SlugCheckDto);
});
