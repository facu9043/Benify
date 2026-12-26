export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export const RESERVED_SLUGS: readonly string[] = [
  "admin",
  "api",
  "panel",
  "login",
  "logout",
  "registro",
  "signup",
  "ingresar",
  "gestion",
  "turno",
  "turnos",
  "reservar",
  "cancelar",
  "ayuda",
  "soporte",
  "precios",
  "planes",
  "terminos",
  "privacidad",
  "legal",
  "static",
  "public",
  "assets",
  "_next",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "beni",
  "www",
  "mail",
  "app",
  "dashboard",
  "cuenta",
  "config",
  "auth",
  "super-admin",
  "media",
  "invitacion",
  "invitacion-negocio",
];

const RESERVED_SET: ReadonlySet<string> = new Set(RESERVED_SLUGS);

export type SlugRejection = "format" | "reserved";

export type SlugResult =
  | { readonly ok: true; readonly slug: string }
  | { readonly ok: false; readonly reason: SlugRejection };

export function normalizeSlug(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidSlugFormat(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && !slug.includes("--");
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SET.has(slug.toLowerCase());
}

export function parseSlug(raw: string): SlugResult {
  const slug = normalizeSlug(raw);
  if (!isValidSlugFormat(slug)) return { ok: false, reason: "format" };
  if (isReservedSlug(slug)) return { ok: false, reason: "reserved" };
  return { ok: true, slug };
}
