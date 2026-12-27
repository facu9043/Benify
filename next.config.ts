import type { NextConfig } from "next";

// SEG-E2-04. La CSP de scripts y estilos se define en la etapa 6 con Frontend y Seguridad.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const privateLinkHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // QA-G-04: en `next dev` el indicador y el aviso de "Insights" tapaban el pie del menú del panel.
  // `devIndicators` no oculta los Insights: para eso, solo se validan las rutas que exportan `instant`.
  devIndicators: false,
  experimental: { instantInsights: { validationLevel: "manual-warning" } },
  // `next dev` registra cada URL: las que llevan un token (invitación o gestión) o una búsqueda del
  // super-admin (etapa 9, S-3) quedan afuera.
  logging: { incomingRequests: { ignore: [/\/api\/v1\/(invitations|owner-invitations|manage)\//, /\/(invitacion|invitacion-negocio|gestion)\//, /\/(api\/v1\/admin|admin)\/[^?]*\?/] } },
  async headers() {
    // La regla posterior gana: el link de gestión no sale en el referer, ni se guarda, ni se indexa (I16).
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/gestion/:path*", headers: privateLinkHeaders },
      { source: "/invitacion-negocio/:path*", headers: privateLinkHeaders },
      // SEG-INV-04 y D-64: su `?siguiente=` puede llevar el token de una invitación.
      { source: "/ingresar", headers: privateLinkHeaders.filter((h) => h.key !== "X-Robots-Tag") },
      { source: "/registro", headers: privateLinkHeaders.filter((h) => h.key !== "X-Robots-Tag") },
      // D-70 (SEG-E8-P1): la clave del 2FA y los códigos de respaldo no se guardan.
      { source: "/api/auth/two-factor/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
  // D-45: lo que `src/proxy.ts` marcó como inexistente va a una dirección sin ruta, que responde 404. Las
  // direcciones son las mismas de su matcher, así ningún pedido llega acá sin pasar por el Proxy.
  async rewrites() {
    return {
      beforeFiles: [
        "/((?!(?:admin|panel|ingresar|registro|favicon\\.ico)(?:/|\\.rsc|$))[^/]+)",
        "/((?!(?:media|invitacion|invitacion-negocio)/)[^/]+)/reservar",
      ].map((source) => ({
        source,
        has: [{ type: "header" as const, key: "x-beni-slug-inexistente" }],
        destination: "/negocio--no-encontrado/sin-ruta",
      })),
      afterFiles: [],
      fallback: [],
    };
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
