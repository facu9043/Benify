import { createHash, timingSafeEqual } from "node:crypto";
import { errorResponse, unauthenticated } from "@/server/http/errors";
import { purgeRateLimits, purgeSessionMetadata } from "@/server/maintenance";

const digest = (value: string) => createHash("sha256").update(value).digest();

export async function POST(request: Request) {
  // Fuera del try por el prerender de cacheComponents. No lleva Origin: la llama un programador de tareas.
  const given = request.headers.get("authorization") ?? "";
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) throw unauthenticated();
    const sessions = await purgeSessionMetadata();
    await purgeRateLimits();
    return Response.json(sessions, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
