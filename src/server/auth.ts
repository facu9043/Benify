import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { z } from "zod";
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
import { canCreateAccount, isOwnerActivation } from "./signup-gate";
import { claimLockNotification, clearLoginFailures, reserveLoginAttempt } from "./security/lockout";
import { failOpenPwnedPasswords } from "./security/pwned-passwords";

const SIGN_IN_PATH = "/sign-in/email";
const trustedIpHeader = process.env.TRUSTED_IP_HEADER?.trim();

/**
 * Rechazo único del registro cerrado: no mira si la cuenta existe ni si el email tiene invitación,
 * así la respuesta es idéntica en todos los casos (CA-01.2, D-62).
 */
const invitationRequired = () =>
  new APIError("FORBIDDEN", { code: "INVITATION_REQUIRED", message: "Para crear una cuenta necesitás una invitación." });

/** Las sesiones que valen para el panel de super-admin: las que crea la verificación del 2FA. */
const SECOND_FACTOR_PATHS = new Set(["/two-factor/verify-totp", "/two-factor/verify-backup-code"]);

const bodyEmail = (body: unknown) => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email : null;
};

/** Campo del sign-up con el token del enlace. Better Auth no lo guarda: no es un campo del usuario. */
const signUpToken = (body: unknown) => (body as { invitationToken?: unknown } | undefined)?.invitationToken;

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
    // Quien activa una invitación ya llega verificado: no se le pide otro email (CA-09.1).
    sendVerificationEmail: async ({ user, url }) => {
      if (!user.emailVerified) await emailSender().send(verificationEmail(user.email, url));
    },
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
      if (ctx.path === "/sign-up/email") {
        // Antes de que Better Auth busque el email: sin invitación no hay usuario, email ni diferencia.
        const email = bodyEmail(ctx.body);
        // Uno mal formado sigue a la validación de Better Auth (400): no puede ser de ninguna cuenta.
        if (email && z.email().safeParse(email).success && !(await canCreateAccount(email, signUpToken(ctx.body)))) {
          throw invitationRequired();
        }
      }
      // Sin "confiar en este dispositivo": cada ingreso pide el segundo factor (CA-03.2).
      if (body && ctx.path.startsWith("/two-factor/verify") && body.trustDevice) {
        return { context: { body: { ...body, trustDevice: false } } };
      }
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
  // Última barrera: cubre cualquier otra vía que cree usuarios, no solo el registro.
  databaseHooks: {
    user: {
      create: {
        before: async (user, context) => {
          if (!(await canCreateAccount(user.email, signUpToken(context?.body)))) throw invitationRequired();
          // La activación ya probó que el email es suyo; la habilitación de dueño la pone su transacción.
          return isOwnerActivation(user.email) ? { data: { ...user, emailVerified: true } } : undefined;
        },
      },
    },
    session: {
      create: {
        before: async (session, context) =>
          SECOND_FACTOR_PATHS.has(context?.path ?? "") ? { data: { ...session, twoFactorVerified: true } } : undefined,
      },
    },
  },
  user: {
    additionalFields: {
      canOwnBusiness: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: false,
      },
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
      twoFactorVerified: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: false,
      },
    },
  },
  plugins: [
    // CA-03.3: 5 códigos errados seguidos frenan la cuenta 10 minutos, sea cual sea la IP.
    twoFactor({ issuer: "BENi", accountLockout: { maxFailedAttempts: 5, durationSeconds: 10 * 60 } }),
    failOpenPwnedPasswords(),
    nextCookies(),
  ],
});
