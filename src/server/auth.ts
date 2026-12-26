import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { db } from "./db/client";
import * as schema from "./db/schema";
import { CONTROL_CHARS_MESSAGE, hasControlChars } from "../domain/text";
import { emailSender } from "./email";
import { accountLockedEmail, existingAccountEmail, resetPasswordEmail, verificationEmail } from "./email/templates";
import { appOrigin } from "./env";
import { authLog, describeError } from "./log";
import { claimLockNotification, clearLoginFailures, reserveLoginAttempt } from "./security/lockout";
import { failOpenPwnedPasswords } from "./security/pwned-passwords";

const SIGN_IN_PATH = "/sign-in/email";
const trustedIpHeader = process.env.TRUSTED_IP_HEADER?.trim();

const bodyEmail = (body: unknown) => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email : null;
};

/** Pantalla de Frontend para pedir el enlace de reseteo (bajo el slug reservado "ingresar"). */
const RESET_PAGE_PATH = "/ingresar/restablecer";
const MAX_NAME = 80;

/** Avisa solo si la cuenta existe. No se espera: la respuesta no puede depender de eso. */
function notifyLockedAccount(email: string) {
  void (async () => {
    const [account] = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.email, email.toLowerCase()));
    if (account) await emailSender().send(accountLockedEmail(account.email, `${appOrigin()}${RESET_PAGE_PATH}`));
  })().catch((error) => console.error(`[auth] no se pudo avisar un bloqueo | ${describeError(error)}`));
}

/**
 * D-43 en Better Auth: revisa todo texto del cuerpo y la consulta. Las contraseñas quedan afuera:
 * solo se hashean.
 */
function assertNoControlChars(value: unknown, key = ""): void {
  if (/password/i.test(key)) return;
  if (typeof value === "string") {
    if (hasControlChars(value.trim())) {
      throw new APIError("BAD_REQUEST", { code: "VALIDATION_ERROR", message: CONTROL_CHARS_MESSAGE });
    }
  } else if (value && typeof value === "object") {
    for (const [childKey, child] of Object.entries(value)) assertNoControlChars(child, childKey);
  }
}

/** SEG-E45-04: recorta el nombre y exige de 1 a 80 caracteres. */
function normalizedName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 1 || name.length > MAX_NAME) {
    throw new APIError("BAD_REQUEST", {
      code: "INVALID_NAME",
      message: `El nombre tiene que tener entre 1 y ${MAX_NAME} caracteres.`,
    });
  }
  return name;
}

export const auth = betterAuth({
  appName: "BENi",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  logger: { log: authLog },
  onAPIError: { throw: true },
  // Los tokens de reseteo se guardan hasheados (SEG-E45-03).
  verification: { storeIdentifier: "hashed" },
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
    // Explícito: Better Auth apaga este control solo cuando detecta pruebas, y así no se podrían probar.
    disableOriginCheck: false,
    // Sin TRUSTED_IP_HEADER no se lee ningún encabezado: X-Forwarded-For lo puede inventar cualquiera.
    ipAddress: { ipAddressHeaders: trustedIpHeader ? [trustedIpHeader] : [] },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      assertNoControlChars(ctx.body);
      assertNoControlChars(ctx.query);
      const body = ctx.body as Record<string, unknown> | undefined;
      if (body && (ctx.path === "/sign-up/email" || (ctx.path === "/update-user" && "name" in body))) {
        return { context: { body: { ...body, name: normalizedName(body.name) } } };
      }
      // D-44: sin destino, el enlace del email no funcionaría. Uno ajeno lo rechaza Better Auth.
      if (body && ctx.path === "/request-password-reset" && !body.redirectTo) {
        return { context: { body: { ...body, redirectTo: RESET_PAGE_PATH } } };
      }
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
      if (!isAPIError(result) || result.body?.code === "EMAIL_NOT_VERIFIED") {
        await clearLoginFailures(email);
      } else if (result.body?.code === "INVALID_EMAIL_OR_PASSWORD" && (await claimLockNotification(email))) {
        notifyLockedAccount(email);
      }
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
