# BENi — Estado

Actualizado: 2026-12-26 por el Líder Técnico.

## Paso actual
Tramo etapa 3 + etapas 4–5 (backend). Contratos listos en `docs/api/etapa-4-5.md`. Delegando en paralelo:
- Frontend: dirección de arte y maquetas estáticas — checkout principal, rama `etapa-3/direccion-de-arte`, temporales `fe-`.
- Backend: API etapas 4–5 — worktree `C:\Users\facundo\Desktop\tiendas web\BENi-wt-backend`, rama `etapa-4-5/api`, temporales `be-`.
Frontend TERMINADO (ad68664, faa9861, 11fa362): dirección de arte y 14 maquetas en docs/design/, esperando aprobación del Director (22 decisiones en docs/design/direccion-de-arte.md §decisiones; la 12 la resolvió el Líder con D-29 en la rama de Backend).
Backend: entregó las etapas 4–5; aplicando ajustes D-29..D-35. Luego: Seguridad y QA sobre el backend.

## Hecho y verificado
- Etapa 1 y etapa 2 en `main` (merges `06bfa39`, `ae9b4a7`). Seguridad etapa 2 apto con reservas aceptadas por el Director; QA aprobado.
- Decisiones del Director del 2026-12-26 registradas (DECISIONES.md, D-26..D-28); spec actualizada (bloque pagos diferido, 54 historias en v1, 7 diferidas).
- Rama `docs/etapa-3-plan` con estos documentos (sin merge; la base de las ramas de Frontend y Backend).

## Puertos y bases
| Agente | App | Postgres |
|---|---|---|
| Backend (worktree) | 3100–3109 | 5433 (dev), 5434 (test) — proyecto compose del worktree |
| Frontend | 3110–3119 | no usa base |
| Seguridad | 3120–3129 | usa la del worktree de Backend |
| QA | 3130–3139 | usa la del worktree de Backend |

## Procesos levantados
Ninguno.

## Hallazgos / riesgos abiertos
- Pregunta K (nueva, para el Director): ¿la suspensión manual del super-admin sigue bloqueando reservas nuevas y deja el panel en solo lectura? Propuesta del PO: sí, solo para `suspendida`.
- Sin verificar: `btree_gist` en Neon, flujo 2FA de punta a punta, Firefox/WebKit, dominio.
- Seguridad etapa 2: SEG-E2-07 (cookie Secure en preview) y SEG-E2-14 resuelto por decisión de 30 días (a implementar en este tramo).
