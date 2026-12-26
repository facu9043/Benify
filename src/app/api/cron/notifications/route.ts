import { cronRoute } from "@/server/http/cron";
import { processDueNotifications } from "@/server/services/notification-queue";

export const POST = cronRoute(() => processDueNotifications());
