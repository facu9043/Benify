# BENi — Estado

Actualizado: 2026-12-21 por el Líder Técnico.

## Paso actual
Etapa 1 aprobada por el Director (2026-12-21), con un cambio en la pregunta 17 (plan único, 30 días de prueba, solo lectura al vencer, avisos en el panel, super-admin con renovaciones gratis, promociones y auditoría).
PAUSA ORDENADA: el product-owner (agente a86fb816ee75a46a9) quedó actualizando `docs/specs/v1.md` con esas respuestas; su resultado no se revisó ni se commiteó todavía.
Siguiente: revisar y commitear la spec, merge `docs/etapa-1` -> main (aprobado), etapa 2 en rama nueva.

## Hecho y verificado
- Identidad git local: `Facundo <facu785@gmail.com>` (la del commit inicial).
- Node v24.22.3, npm 11.19.1, Docker 29.9.2 disponibles. Todavía no hay dependencias que instalar (no hay código).
- `docs/specs/v1.md` (product-owner): 52 historias en 13 módulos, 43 preguntas para el Director.
- `docs/STACK.md`, `docs/DECISIONES.md` (D-01..D-15), `docs/PLAN.md` (Líder).
- Paquetes npm del stack verificados con `npm view` (versiones en STACK.md).
- Precios consultados en páginas oficiales el 2026-12-21 (Vercel, Neon, Supabase, Resend, R2, Vercel Blob).

## Falta
- Respuestas del Director a las 43 preguntas de `docs/specs/v1.md` y aprobación de specs y stack.
- Si hay cambios: volver a llamar al product-owner.
- Etapa 2: contratos en `docs/api/` y proyecto base (ver PLAN.md).
- Merge de `docs/etapa-1` a `main`: solo con aprobación del Director.

## Hallazgos / riesgos abiertos
- No verificado si Vercel Hobby admite uso comercial (las páginas consultadas no lo dicen; faltan los Términos).
- Resend Free limita a 100 emails/día.
- No verificado: plazo máximo del envío programado de Resend; disponibilidad de `btree_gist` en Neon (se verifica en etapa 2).
- Costo del dominio no verificado.

## Procesos levantados
Ninguno.
