import type { MeDto } from "@/contracts/business";
import { api, ApiError, generalMessage, waitText } from "./api";

export const REGISTRO_EMAIL_KEY = "beni:registro-email";

/** Destino del link de verificación: vuelve a ingresar con el aviso de email confirmado. */
export function verificationCallback(siguiente?: string | null): string {
  const params = new URLSearchParams({ verificado: "1" });
  if (siguiente) params.set("siguiente", siguiente);
  return `/ingresar?${params.toString()}`;
}

/** Con 2FA, el ingreso con contraseña no abre sesión: pide el código (Better Auth `twoFactor`). */
export interface SignInResult {
  twoFactorRedirect?: boolean;
}

export interface TwoFactorSetup {
  totpURI: string;
  backupCodes: string[];
}

export const authApi = {
  /** El registro solo existe para profesionales invitados: `invitationToken` es el de su link (D-62). */
  signUp: (body: { name: string; email: string; password: string; callbackURL: string; invitationToken: string }) =>
    api.post<unknown>("/api/auth/sign-up/email", body),
  signIn: (body: { email: string; password: string }) =>
    api.post<SignInResult>("/api/auth/sign-in/email", { ...body, rememberMe: true }),
  signOut: () => api.post<unknown>("/api/auth/sign-out", {}),
  resendVerification: (email: string, callbackURL: string) =>
    api.post<unknown>("/api/auth/send-verification-email", { email, callbackURL }),
  requestReset: (email: string) =>
    api.post<unknown>("/api/auth/request-password-reset", { email, redirectTo: "/ingresar/restablecer" }),
  resetPassword: (token: string, newPassword: string) =>
    api.post<unknown>("/api/auth/reset-password", { token, newPassword }),
  enableTwoFactor: (password: string) => api.post<TwoFactorSetup>("/api/auth/two-factor/enable", { password }),
  verifyTotp: (code: string) => api.post<unknown>("/api/auth/two-factor/verify-totp", { code }),
  verifyBackupCode: (code: string) => api.post<unknown>("/api/auth/two-factor/verify-backup-code", { code }),
};

/** Token de la invitación de profesional dentro de `siguiente=/invitacion/{token}`; null si no es eso. */
export function professionalInvitationToken(siguiente: string | null): string | null {
  const match = siguiente ? /^\/invitacion\/([^/?#]+)/.exec(siguiente) : null;
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

/** Después de ingresar: el destino pedido, o el panel de super-admin, o el panel del negocio. */
export async function destinationAfterSignIn(siguiente: string | null): Promise<string> {
  if (siguiente) return siguiente;
  try {
    const me = await api.get<MeDto>("/api/v1/panel/me");
    return me.user.isSuperAdmin ? "/admin" : "/panel";
  } catch {
    return "/panel";
  }
}

/** Mensajes de las rutas de cuenta (Better Auth). Nunca revelan si un email tiene cuenta. */
export function passwordProblem(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "PASSWORD_COMPROMISED") return PASSWORD_COMPROMISED_MESSAGE;
  if (error.code === "PASSWORD_TOO_SHORT") return "Usá 10 caracteres o más.";
  if (error.code === "PASSWORD_TOO_LONG") return "Usá 128 caracteres o menos.";
  return null;
}

export const PASSWORD_COMPROMISED_MESSAGE =
  "Esa contraseña apareció en filtraciones de datos conocidas. Elegí otra que no uses en otros sitios.";

export function rateLimitMessage(error: ApiError): string {
  const wait = error.retryAfter ? waitText(error.retryAfter) : "un rato";
  if (error.code === "TOO_MANY_ATTEMPTS") {
    return `Por seguridad, pausamos el ingreso con este email durante ${wait}. Si no te acordás la contraseña, podés restablecerla.`;
  }
  return `Hubo muchos intentos seguidos desde esta conexión. Esperá ${wait} y probá de nuevo.`;
}

/** Errores del código de 2FA (al ingresar y al configurarlo). `expired`: el desafío venció y hay que volver a ingresar. */
export function twoFactorProblem(error: unknown): { message: string; expired?: boolean } {
  if (error instanceof ApiError) {
    if (error.code === "INVALID_CODE" || error.code === "INVALID_BACKUP_CODE") {
      return { message: "El código no es correcto. Revisalo y probá de nuevo." };
    }
    if (error.code === "ACCOUNT_TEMPORARILY_LOCKED") {
      return { message: "Hubo varios códigos incorrectos seguidos. Por seguridad, esperá 10 minutos y probá de nuevo." };
    }
    if (error.code === "INVALID_TWO_FACTOR_COOKIE") {
      return { message: "Pasaron más de 10 minutos desde que pusiste la contraseña. Ingresá de nuevo.", expired: true };
    }
    if (error.status === 429) return { message: rateLimitMessage(error) };
  }
  return { message: generalMessage(error) };
}

/** Clave manual del `otpauth://` (parámetro `secret`), en grupos de 4 para copiarla sin errores. */
export function totpSecret(totpURI: string): string | null {
  try {
    return new URL(totpURI).searchParams.get("secret");
  } catch {
    return null;
  }
}

export function groupSecret(secret: string): string {
  return secret.replace(/=+$/, "").match(/.{1,4}/g)?.join(" ") ?? secret;
}
