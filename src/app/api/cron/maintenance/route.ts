import { cronRoute } from "@/server/http/cron";
import { purgeManageTokens, purgeRateLimits, purgeRetention, purgeSessionMetadata } from "@/server/maintenance";

export const POST = cronRoute(async () => {
  const sessions = await purgeSessionMetadata();
  await purgeRateLimits();
  await purgeManageTokens();
  await purgeRetention();
  return sessions;
});
