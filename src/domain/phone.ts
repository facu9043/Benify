const ALLOWED = /^\+?[\d\s().-]+$/;
const NATIONAL = /^(?:11|[23]\d)\d{8}$/;

function dropMobilePrefix(digits: string): string {
  const areaLengths = digits.startsWith("11") ? [2] : [3, 4];
  for (const length of areaLengths) {
    if (digits.slice(length, length + 2) === "15") return digits.slice(0, length) + digits.slice(length + 2);
  }
  return digits;
}

/** Normaliza un teléfono argentino a E.164 móvil (+549 + 10 dígitos). null si no se puede. */
export function normalizeArPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!ALLOWED.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");

  if (trimmed.startsWith("+")) {
    if (!digits.startsWith("54")) return null;
    digits = digits.slice(2);
  } else if (digits.startsWith("0054")) {
    digits = digits.slice(4);
  } else if (digits.startsWith("54") && digits.length >= 12) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("9") && digits.length >= 11) digits = digits.slice(1);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 12) digits = dropMobilePrefix(digits);

  return NATIONAL.test(digits) ? `+549${digits}` : null;
}
