const ALLOWED = /^\+?[\d\s().-]+$/;
const NATIONAL = /^(?:11|[23]\d)\d{8}$/;

export const PHONE_MESSAGE =
  "Escribí el número con el código de área, por ejemplo 11 5555-0000 o +54 9 11 5555 0000";
export const WHATSAPP_MESSAGE =
  "WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000";

export const FOREIGN_PHONE_MESSAGE = "Por ahora solo aceptamos teléfonos de Argentina.";

/** DIR-03: escrito con prefijo internacional (+ o 00) de otro país. */
export function isForeignPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!ALLOWED.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return !digits.startsWith("54");
  return digits.startsWith("00") && !digits.startsWith("0054");
}

/** Mensaje para la persona, o null si el número sirve. */
export function phoneErrorMessage(raw: string): string | null {
  if (isForeignPhone(raw)) return FOREIGN_PHONE_MESSAGE;
  return normalizeArPhone(raw) === null ? PHONE_MESSAGE : null;
}

/** Quita el 15 que va entre el código de área y el número. null si no está. */
function dropMobilePrefix(digits: string): string | null {
  const areaLengths = digits.startsWith("11") ? [2] : [3, 4];
  for (const length of areaLengths) {
    if (digits.slice(length, length + 2) === "15") return digits.slice(0, length) + digits.slice(length + 2);
  }
  return null;
}

/**
 * Normaliza un teléfono argentino a E.164 (D-38). null si no se puede.
 * Con prefijo internacional y sin 9 es un fijo (+54); con 9, con 15 o escrito en formato nacional
 * es un celular (+549).
 */
export function normalizeArPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!ALLOWED.test(trimmed) || isForeignPhone(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");

  let international = false;
  if (trimmed.startsWith("+")) {
    digits = digits.slice(2);
    international = true;
  } else if (digits.startsWith("0054")) {
    digits = digits.slice(4);
    international = true;
  } else if (digits.startsWith("54") && digits.length >= 12) {
    digits = digits.slice(2);
    international = true;
  }
  let mobile = !international;
  if (digits.startsWith("9") && digits.length >= 11) {
    digits = digits.slice(1);
    mobile = true;
  }
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 12) {
    const withoutPrefix = dropMobilePrefix(digits);
    if (withoutPrefix) {
      digits = withoutPrefix;
      mobile = true;
    }
  }

  return NATIONAL.test(digits) ? `${mobile ? "+549" : "+54"}${digits}` : null;
}

export const isArMobile = (e164: string): boolean => e164.startsWith("+549");

/**
 * D-39: identidad del cliente, los 10 dígitos de área y número (sin 54 ni 9). La base la calcula
 * igual en la columna generada `client.phone_key`.
 */
export function phoneKey(raw: string): string | null {
  return normalizeArPhone(raw)?.slice(-10) ?? null;
}
