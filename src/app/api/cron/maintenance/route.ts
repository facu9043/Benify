import { cronRoute } from "@/server/http/cron";
import { purgeManageTokens, purgeRateLimits, purgeSessionMetadata } from "@/server/maintenance";

export const POST = cronRoute(async () => {
  const sessions = await purgeSessionMetadata();
  await purgeRateLimits();
  await purgeManageTokens();
  return sessions;
});
