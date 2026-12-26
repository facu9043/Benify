import { api, ApiError, waitText } from "./api";

export const REGISTRO_EMAIL_KEY = "beni:registro-email";

/** Destino del link de verificación: vuelve a ingresar con el aviso de email confirmado. */
export function verificationCallback(siguiente?: string | null): string {
  const params = new URLSearchParams({ verificado: "1" });
  if (siguiente) params.set("siguiente", siguiente);
  return `/ingresar?${params.toString()}`;
}

export const authApi = {
  signUp: (body: { name: string; email: string; password: string; callbackURL: string }) =>
    api.post<unknown>("/api/auth/sign-up/email", body),
  signIn: (body: { email: string; password: string }) =>
    api.post<unknown>("/api/auth/sign-in/email", { ...body, rememberMe: true }),
  signOut: () => api.post<unknown>("/api/auth/sign-out", {}),
  resendVerification: (email: string, callbackURL: string) =>
    api.post<unknown>("/api/auth/send-verification-email", { email, callbackURL }),
  requestReset: (email: string) =>
    api.post<unknown>("/api/auth/request-password-reset", { email, redirectTo: "/ingresar/restablecer" }),
  resetPassword: (token: string, newPassword: string) =>
    api.post<unknown>("/api/auth/reset-password", { token, newPassword }),
};

/** Mensajes de las rutas de cuenta (Better Auth). Nunca revelan si un email tiene cuenta. */
export function passwordProblem(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "PASSWORD_COMPROMISED") {
    return "Esa contraseña apareció en filtraciones de datos conocidas. Elegí otra que no uses en otros sitios.";
  }
  if (error.code === "PASSWORD_TOO_SHORT") return "Usá 10 caracteres o más.";
  if (error.code === "PASSWORD_TOO_LONG") return "Usá 128 caracteres o menos.";
  return null;
}

export function rateLimitMessage(error: ApiError): string {
  const wait = error.retryAfter ? waitText(error.retryAfter) : "un rato";
  if (error.code === "TOO_MANY_ATTEMPTS") {
    return `Por seguridad, pausamos el ingreso con este email durante ${wait}. Si no te acordás la contraseña, podés restablecerla.`;
  }
  return `Hubo muchos intentos seguidos desde esta conexión. Esperá ${wait} y probá de nuevo.`;
}
