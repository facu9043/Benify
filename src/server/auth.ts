import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { db } from "./db/client";
import * as schema from "./db/schema";
import { emailSender } from "./email";
import { existingAccountEmail, resetPasswordEmail, verificationEmail } from "./email/templates";
import { clearLoginFailures, reserveLoginAttempt } from "./security/lockout";
import { failOpenPwnedPasswords } from "./security/pwned-passwords";

const SIGN_IN_PATH = "/sign-in/email";
const trustedIpHeader = process.env.TRUSTED_IP_HEADER?.trim();

const bodyEmail = (body: unknown) => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email : null;
};

export const auth = betterAuth({
  appName: "BENi",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    requireEmailVerification: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => emailSender().send(resetPasswordEmail(user.email, url)),
    onPasswordReset: async ({ user }) => clearLoginFailures(user.email),
    onExistingUserSignUp: async ({ user }) => emailSender().send(existingAccountEmail(user.email)),
  },
  emailVerification: {
    sendOnSignUp: true,
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => emailSender().send(verificationEmail(user.email, url)),
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/request-password-reset": { window: 15 * 60, max: 3 },
    },
  },
  advanced: {
    // Sin TRUSTED_IP_HEADER no se lee ningún encabezado: X-Forwarded-For lo puede inventar cualquiera.
    ipAddress: { ipAddressHeaders: trustedIpHeader ? [trustedIpHeader] : [] },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== SIGN_IN_PATH) return;
      const email = bodyEmail(ctx.body);
      if (!email) return;
      const attempt = await reserveLoginAttempt(email);
      if (!attempt.allowed) {
        throw new APIError(
          "TOO_MANY_REQUESTS",
          { code: "TOO_MANY_ATTEMPTS", message: "Demasiados intentos. Probá de nuevo más tarde." },
          { "Retry-After": String(attempt.retryAfter) },
        );
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== SIGN_IN_PATH) return;
      const email = bodyEmail(ctx.body);
      if (!email) return;
      const result = ctx.context.returned;
      // EMAIL_NOT_VERIFIED solo se responde con la contraseña correcta.
      if (!isAPIError(result) || result.body?.code === "EMAIL_NOT_VERIFIED") await clearLoginFailures(email);
    }),
  },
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
  plugins: [twoFactor({ issuer: "BENi" }), failOpenPwnedPasswords(), nextCookies()],
});
