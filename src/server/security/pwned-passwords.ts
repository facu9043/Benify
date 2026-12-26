import { createHash } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { haveIBeenPwned } from "better-auth/plugins/haveibeenpwned";

const TIMEOUT_MS = 3000;
const COMPROMISED = "PASSWORD_COMPROMISED";

/**
 * El plugin oficial rechaza la operación (500) si el servicio no responde, y no tiene timeout.
 * D-26 pide lo contrario: dejar pasar y avisar en el log, sin la contraseña ni su hash.
 */
export function failOpenPwnedPasswords(timeoutMs = TIMEOUT_MS): BetterAuthPlugin {
  const official = haveIBeenPwned({
    customPasswordCompromisedMessage: "Esa contraseña apareció en filtraciones conocidas. Elegí otra.",
  });
  return {
    ...official,
    init(ctx) {
      const checkedHash = official.init(ctx).context.password.hash;
      const plainHash = ctx.password.hash;
      return {
        context: {
          password: {
            ...ctx.password,
            async hash(password: string) {
              let timer: NodeJS.Timeout | undefined;
              const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
              });
              try {
                return await Promise.race([checkedHash(password), timeout]);
              } catch (error) {
                if ((error as { body?: { code?: string } }).body?.code === COMPROMISED) throw error;
                console.warn("[auth] haveIBeenPwned no respondió; se acepta la contraseña sin verificar (D-26)");
                return plainHash(password);
              } finally {
                clearTimeout(timer);
              }
            },
          },
        },
      };
    },
  };
}

/** La misma consulta por k-anonimato fuera de Better Auth (script de super-admin), también fail-open. */
export async function isPasswordPwned(password: string, timeoutMs = TIMEOUT_MS): Promise<boolean> {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(String(response.status));
    const suffix = hash.slice(5);
    return (await response.text()).split("\n").some((line) => {
      const [found, times] = line.trim().split(":");
      return found === suffix && Number(times) > 0;
    });
  } catch {
    console.warn("haveIBeenPwned no respondió; se acepta la contraseña sin verificar (D-26)");
    return false;
  }
}
