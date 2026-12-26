export const TIME_ZONE = "America/Argentina/Buenos_Aires";

const NBSP = "\u00a0";

/** `$ 16.000` con espacio duro (direccion de arte §4). Precio 0 = "Consultar" (decision 18). */
export function formatPrice(cents: number): string {
  if (cents === 0) return "Consultar";
  const pesos = cents / 100;
  const text = new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: Number.isInteger(pesos) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(pesos);
  return `$${NBSP}${text}`;
}

/** Acepta "16000", "16.000", "16.000,50", "$ 16.000" y "16000,5". Devuelve centavos o null. */
export function parsePriceInput(raw: string): number | null {
  const text = raw.replace(/\$/g, "").replace(/\s/g, "");
  if (text === "") return null;
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(text)) return null;
  const [whole, decimals = ""] = text.replace(/\./g, "").split(",");
  const cents = Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= 2_147_483_647 ? cents : null;
}

/** Para el campo de precio al editar: 1600050 -> "16.000,50". */
export function priceInputValue(cents: number): string {
  const pesos = cents / 100;
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: Number.isInteger(pesos) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(pesos);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Sugerencia de slug a partir del nombre: "Barbería Pulgar" -> "barberia-pulgar". */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? words[0]!.slice(0, 2) : words[0]![0]! + words[1]![0]!;
  return letters.toUpperCase();
}

/**
 * Destino interno seguro para `?siguiente=`: solo rutas de la propia app.
 * Rechaza "//otro.sitio", "/\\otro", esquemas y cualquier cosa que no empiece con "/".
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/panel"): string {
  if (!raw || raw.length > 512) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, "http://beni.local");
    if (url.origin !== "http://beni.local") return fallback;
    return url.pathname + url.search;
  } catch {
    return fallback;
  }
}

const dayFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
});
const dayYearFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const keyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Fecha del negocio (AAAA-MM-DD) de un instante. */
export function businessDay(date: Date): string {
  return keyFormatter.format(date);
}

export function formatDay(date: Date, withYear = false): string {
  return (withYear ? dayYearFormatter : dayFormatter)
    .format(date)
    .replace(/\./g, "")
    .replace(/^(\p{L}+),/u, "$1");
}

export function formatTime(date: Date): string {
  return timeFormatter.format(date);
}

export const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;
/** Orden de la semana en pantalla: lunes primero. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function addDays(day: string, amount: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return date.toISOString().slice(0, 10);
}

/** Teléfono guardado (+549… o +54…) en un formato que la persona reconoce y que se vuelve a aceptar al guardar. */
export function formatArPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const mobile = e164.startsWith("+549");
  const national = e164.slice(mobile ? 4 : 3);
  if (!/^\d{10}$/.test(national)) return e164;
  const prefix = mobile ? "+54 9" : "+54";
  if (national.startsWith("11")) return `${prefix} 11 ${national.slice(2, 6)}-${national.slice(6)}`;
  return `${prefix} ${national}`;
}
