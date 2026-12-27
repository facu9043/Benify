import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const API = path.join(process.cwd(), "src", "app", "api", "v1");

/** Mutaciones que no cambian nada de lo que muestra la página pública. */
const SIN_EFECTO = [
  "panel/active-business", // cambia la sesión
  "panel/business/brand/preview", // calcula y no guarda
  "panel/professionals/[id]/invite", // crea una invitación
  "invitations/[token]/accept", // vincula una cuenta a un profesional
  // Alta de dueños: pedidos, invitaciones y cuentas; ninguna toca lo que se publica.
  "access-requests",
  "admin/access-requests/[id]/discard",
  "admin/access-requests/[id]/invite",
  "admin/owner-invitations",
  "admin/owner-invitations/[id]/cancel",
  "admin/owner-invitations/[id]/resend",
  "admin/businesses/[id]/extend", // cambia la fecha de vencimiento, que no se publica
  "owner-invitations/[token]/accept",
  "owner-invitations/[token]/activate",
  "panel/clients/[id]", // ficha del cliente: nada de eso es público
  "panel/notifications/[id]/resend", // reenvía un email
  "panel/notifications/read", // marca avisos del dueño como leídos
];

describe("caché de la página pública", () => {
  it("toda ruta que guarda algo invalida la caché o está exceptuada", () => {
    const faltan = readdirSync(API, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("route.ts"))
      .map((file) => [path.dirname(file).replaceAll("\\", "/"), readFileSync(path.join(API, file), "utf8")] as const)
      .filter(([, source]) => /export const (POST|PUT|PATCH|DELETE)\b/.test(source))
      .filter(([dir, source]) => !SIN_EFECTO.includes(dir) && !source.includes("invalidatePublicPage("))
      .map(([dir]) => dir);
    expect(faltan).toEqual([]);
  });
});
