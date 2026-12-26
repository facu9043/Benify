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

Seguridad (re-auditoría 2026-12-26), ya parados: `beni-wt-db-1` (stop + rm, volumen conservado) y `next start` 127.0.0.1:3120 (PID 7336). Veredicto final etapas 4-5: apto con reservas (SEG-E45-12 Baja nuevo; encabezado de IP a fijar antes de desplegar). Ver `docs/security/etapa-4-5.md`, sección Re-auditoría.

Seguridad (2026-12-26, auditoría etapas 4-5), ya parados: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434), stop + rm con volúmenes conservados; `next start` en 127.0.0.1:3120 (PID 13960) parado. Informe: `docs/security/etapa-4-5.md` (apto con reservas; SEG-E45-01 Media antes de desplegar).

Backend (2026-12-26), ya parados: contenedores `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434), removidos con volúmenes `beni-wt_*` conservados; `next start` en 3100 (PID 10784 y 17420) y el servidor de Playwright en 3105. Docker Desktop estaba apagado, lo inició Backend y queda encendido (al arrancar levantó solo los contenedores `supabase_*` de otro proyecto; no se tocaron).

QA etapas 4–5 (2026-12-26): informe en `docs/qa/etapa-4-5.md` (aprobado con reservas; QA-E45-01 Media y QA-E45-02 Baja, ambos Backend). Procesos de QA, ya parados: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) con stop + rm (volúmenes conservados), base `beni_qa` borrada, servidor de Playwright en 3130 (lo para Playwright). Docker Desktop sigue encendido; `supabase_*` sin tocar.

## Backend etapas 4–5 (rama `etapa-4-5/api`)
API implementada; referencia y diferencias con el contrato en `docs/api/etapa-4-5-implementacion.md`; evidencia en `docs/evidencia/etapa-4-5-backend.txt`.
Pendiente: QA actualiza `tests/e2e/auth.spec.ts` (el registro ya no inicia sesión); Frontend construye `/invitacion/{token}`; programar el cron de mantenimiento.
Volúmenes anteriores a la separación de roles: ver README, "Roles de base".

Ajustes D-29..D-35 (2026-12-26): implementados; lint, typecheck, 90 unitarias, 248 de base y build en verde. Pendiente de HU-PRO-03 para la etapa de agenda: avisar los turnos afectados por un bloqueo y pedir confirmación.
Backend levantó de nuevo `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434): parados y removidos (volúmenes conservados). Docker Desktop sigue encendido.

Correcciones de Seguridad etapas 4–5 (2026-12-26): SEG-E45-01 a 05, informativo 09 y pregunta K implementados; evidencia en `docs/evidencia/etapa-4-5-backend-correcciones.txt`. Falta re-auditoría. QA: el E2E necesita `TRUSTED_IP_HEADER` (la app no arranca sin él en producción).
Procesos de esta tanda: `beni-wt-db-1`, `beni-wt-db-test-1` y `next start` en 3100 (PID 17572, 16740 y 20280), todos parados; volúmenes conservados. Docker Desktop sigue encendido.

## Hallazgos / riesgos abiertos
- Pregunta K (nueva, para el Director): ¿la suspensión manual del super-admin sigue bloqueando reservas nuevas y deja el panel en solo lectura? Propuesta del PO: sí, solo para `suspendida`.
- Sin verificar: `btree_gist` en Neon, flujo 2FA de punta a punta, Firefox/WebKit, dominio.
- Seguridad etapa 2: SEG-E2-07 (cookie Secure en preview) y SEG-E2-14 resuelto por decisión de 30 días (a implementar en este tramo).

Correcciones de QA etapas 4–5 (2026-12-26, Backend): D-38..D-44 implementadas (QA-E45-01, QA-E45-02, OBS-1, OBS-3, OBS-4, D-42). Evidencia: `docs/evidencia/etapa-4-5-backend-correcciones-qa.txt`. lint, typecheck, 130 unitarias, 332 de base y build en verde; `defectos.spec.ts` en verde. E2E: 1 falla y 12 sin correr en `flujo-dueno.spec.ts` por expectativas anteriores a D-41/D-42 (QA actualiza las líneas 146, 536 y 579); con esas tres líneas cambiadas en una copia fuera del repo pasan las 16.
Procesos de esta tanda, ya parados: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) con stop + rm (volúmenes conservados), base `beni_qa` creada y borrada, `next start` en 127.0.0.1:3105 (lo levanta y para Playwright). Docker Desktop sigue encendido; `supabase_*` sin tocar.
Pendiente: Seguridad y QA sobre estas correcciones; `docs/api/modelo-de-datos.md` no menciona `client.phone_key` (dueño: Líder). La base de desarrollo del worktree ya tiene la migración 0006.

QA re-test etapas 4-5 (2026-12-26): APROBADO por alcance; QA-E45-01 y QA-E45-02 cerrados, OBS-1/3/4 y D-42 verificados (`docs/qa/etapa-4-5.md`, sección Re-test). Observación OBS-9: el texto de CA-TEL no está en el repo. Procesos de QA, ya parados: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) con stop + rm (volúmenes conservados), bases `beni_qa*` borradas, servidores en 3130 levantados y parados por Playwright (sin escucha al cerrar). `supabase_*` sin tocar.
