import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { db } from "./db/client";
import * as schema from "./db/schema";

export const auth = betterAuth({
  appName: "BENi",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  user: {
    additionalFields: {
      isSuperAdmin: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: false,
      },
    },
  },
  session: {
    additionalFields: {
      activeBusinessId: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },
  plugins: [twoFactor({ issuer: "BENi" }), nextCookies()],
});
