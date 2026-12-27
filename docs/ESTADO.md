# BENi: estado

Actualizado el 2026-12-27 por el Líder Técnico. El historial anterior está en git (`docs/ESTADO.md` en `b6c8dc3`).

## PAUSA ORDENADA (2026-12-27, pedida por el Director)
No retomar hasta el OK del Director (vía coordinador). Nada levantado por el equipo: `beni-wt-db-1` y `beni-wt-db-test-1` detenidos (volúmenes conservados). No tocar 3100, 5435 ni `beni-be-hc1..5`.
- **Hecho y verificado:** servidor de la campanita con los 8 tipos (migraciones 0013, 0014, 0015), redacción de auditoría DIR-14, `demo:avisos`; `npm test` 356/356, `test:db` 693/693, E2E de Frontend 120 pasan / 0 fallan, `campanita.spec.ts` 14/14, recorrido real del aviso de reserva (aparece sin recargar a los 55 s).
- **Hecho sin verificar del todo:** `npm run test:e2e` completo dio 423 pasan / 8 fallan / 196 saltadas / 18 sin correr: 3 por axe `label-content-name-mismatch` en la campana (regresión real), 3 por el email de soporte fijo en `campanita.spec.ts:350`, 2 sin analizar en escritorio (`admin-negocios.spec.ts:201`, `invitaciones.spec.ts:103`).
- **Falta:** (1) Frontend corrige las 3 cosas de arriba y re-corre `test:e2e`; (2) fase 2: Seguridad (toda la v1 + lista "Para la revisión final", con foco en la redacción de auditoría: probar si se puede redactar antes de 6 meses y, si se confirma, que la función exija la antigüedad), QA (regresión completa con Firefox y WebKit de Playwright, recorridos de punta a punta, accesibilidad, rendimiento D-69 y la guía entera), una ronda general de correcciones, re-verificación y `docs/ANTES-DE-PUBLICAR.md` (CSP se resuelve ya); (3) privacidad: propuesta concreta para el email de quien pidió acceso y luego fue invitado; (4) informe final.
- **Cómo retomar:** retomar a Frontend (`a730d95ec6c7ecf6a`) con SendMessage para los 3 puntos, en primer plano; después Seguridad y QA. Decisiones visibles a confirmar con el Director: textos de los avisos, la franja nueva de escritorio con la campana, "Datos borrados por antigüedad", leído compartido entre dueños, aviso por email no enviado por tope (propuesta).

## Paso actual
**Revisión v1** (DIR-15), rama `revision/v1` desde main `d3b1b30`, worktree `BENi-wt-backend`.
- Fase 1 (construir): campanita del dueño, redacción de auditoría (DIR-14) y plural en Suspender. Contrato `docs/api/revision-v1-fase-1.md`. Servidor hecho por Backend (`docs/api/revision-v1-implementacion.md`). Backend terminó también la ampliación "A bis" (DIR-16, D-79; migración 0015, `npm run demo:avisos`). Frontend en PAUSA ORDENADA (2026-12-27): campanita, auditoría redactada, plural §C, E2E, capturas `campanita-*`, §11 de la dirección de arte y guía hechos y commiteados (evidencia `docs/evidencia/revision-v1-frontend.txt`). Abierto de Frontend antes de la fase 2: (1) axe `label-content-name-mismatch` en `.campana` (regresión real, la detectan `qa-etapa-6.spec.ts:664` y `:765`); (2) `campanita.spec.ts:350` fija `soporte-fe@` y falla con el config de QA (`soporte-qa@`); (3) re-correr `npm run test:e2e` y mirar `admin-negocios.spec.ts:201` e `invitaciones.spec.ts:103` (fallaron solo en escritorio, posible intermitencia). Para retomar `test:e2e` en el rango de Frontend: config temporal con PORT 3114 y `E2E_DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5433/beni` (sin esa variable los helpers escriben en `beni_qa`, sin migrar). Después, fase 2.
- Fase 2 (pendiente): Seguridad audita toda la v1 + lista de abajo; QA regresión completa (incluye Firefox y WebKit de Playwright) y la guía entera; una ronda general de correcciones; `docs/ANTES-DE-PUBLICAR.md`.
- La PC del Director corre la etapa 9 en 3100/5435: no tocar.

## Para la revisión final (D-71)
**No se publica ni se cargan datos reales de clientes antes de esta revisión.**
- Etapa 8 (ya auditada antes de D-71: Seguridad "Apto" tras re-auditoría; QA "Aprobado con reservas"; se re-verifica en la ronda final):
  - QA8-06 (Baja, Frontend): corregido en etapa 9 (`3c2e7a1`); se re-verifica en la ronda final. Era: en la vista Semana de escritorio la etiqueta "Cancelado por el negocio" (y "Confirmado" a 1024 px) se sale de la tarjeta. Evidencia `docs/evidencia/etapa-8-qa-retest-semana-badge.png`.
  - Detalle del turno: "Ver ficha del cliente" pegado al nombre del cliente (Baja, Frontend). Corregido en etapa 9 (`3c2e7a1`).
  - Cambio visible sin aprobar: badges partidos en dos renglones en la semana (`globals.css`, `.grilla--semana .turno__marcas .badge`).
  - QA8-P2 (`gestion.spec.ts:239` intermitente en celular) y QA8-P3 (axe `target-size` en `.wordmark`): no se repitieron; no cerrados.
  - SEG-E8-02 (D-68: el link viejo sigue vivo al mover; confirmar con el Director), SEG-E8-03 (anonimizar no alcanza emails ya enviados ni respaldos: va al texto de privacidad), SEG-E8-04 (403 en vez de READ_ONLY, aceptado), SEG-E8-05 (ventana fija del tope D-70: hasta 60+60 en el borde) y un tope diario de altas manuales junto con SEG-E6-04.
  - Informativo previo: `POST /api/auth/sign-in/email` devuelve `token` sin `no-store` (extender la regla a `/api/auth/*`).
  - Rendimiento (D-69): con CPU x4 y red lenta la carga completa del panel ronda 2,4-2,5 s (JS del panel y fuente; `/me` y `/agenda` en serie).
  - No probado: celular real, Safari y Firefox reales, `admin:crear` en terminal real.
- Reservas abiertas de etapas anteriores:
  - SEG-E6-04 / SEG-E6-05 / SEG-E6-13 (emails a terceros, reservas falsas, bloqueo por teléfono): decisión anti-bots del Director.
  - D-65: SEG-INV-01 residual (tope global de "Solicitar acceso").
  - D-58: SEG-E7-03 (largo mínimo de `CRON_SECRET`) y SEG-E7-04 (remitente y "responder a"), antes de desplegar.
  - D-49 (CSP completa), D-50 (proxy y CGNAT), I15 (cabeceras privadas en `/ingresar/restablecer`), cookie Secure, `btree_gist` en el hosting, caché con varias instancias, cron programado (D-53), dominio.
  - D-59: `npm audit` con 4 moderadas de `drizzle-kit`/`esbuild` (herramientas de desarrollo).
- Etapa 9 (construida, sin auditar): todo el alcance (spec `docs/specs/etapa-9.md`, contrato `docs/api/etapa-9.md`), con foco en permisos por ruta, privacidad de clientes finales (05.7), auditoría transaccional y fechas en hora argentina. Además:
  - S-3: la búsqueda del listado viaja en la URL (registros del hosting).
  - "1 confirmados" en la ventana de Suspender (plural sin ajustar, Baja, Frontend).
  - En celular el menú del admin ocupa dos renglones; los filtros se desplazan en su fila. Chrome muestra los campos de fecha como mm/dd/aaaa.
  - A 1024 px "Cancelado por el negocio" se parte dentro de la palabra en la vista Semana (queda dentro de la tarjeta; visible, a confirmar).
  - Sin E2E del caso `changed:false` al extender. El estado previo a reactivar se calcula en el navegador.
  - `admin_audit_log` conserva filas de pruebas en las bases de desarrollo (la tabla no permite borrar).
  - La base `beni_qa` (5433) está sin migrar: migrarla (y `db:seed`) antes de la ronda de QA. La base `beni` ya tiene 0013, 0014 y 0015.
  - Textos nuevos fuera de la spec: listados en el informe de Frontend y en `docs/api/etapa-9-implementacion.md`.
- Limpieza pendiente (la hace una persona; a Backend se lo frenó el control de permisos): contenedores detenidos `beni-be-hc1` a `beni-be-hc5` con sus volúmenes de prueba. Desde el worktree: `docker compose -p beni-be-hc1 down -v` (y 2 a 5).

## Puertos y bases
| Agente | App | Postgres |
|---|---|---|
| Director (no tocar) | 3100 | 5435 (`beni-fe`) |
| Backend (worktree, `COMPOSE_PROJECT_NAME=beni-wt`) | 3101–3109 | 5433 dev, 5434 test |
| Frontend (mismo worktree, después de Backend) | 3110–3119 | 5433 / 5434 |
| Seguridad | 3120–3129 | 5433 / 5434 |
| QA | 3130–3139 | 5433 / 5434 (bases aparte dentro del contenedor si hace falta) |

## Procesos levantados
- Del Director, levantados por el coordinador, no por los agentes: `npm run dev` en 3100 y `beni-fe-db-1` en 5435.
- Los agentes anotan acá lo que levantan y lo paran al terminar.
- Backend, revisión v1 fase 1 (2026-12-27): `next start` en 127.0.0.1:3101 (PID 23796, parado) y app de E2E en 3105 (la levanta y cierra Playwright). Base propia `beni_be_rv1`, borrada; `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) detenidos (`docker compose --profile test stop`). No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.
- Frontend, revisión v1 fase 1 (2026-12-27): `next dev` en 127.0.0.1:3110 (PID 25152 y luego 10820, parados), apps de E2E en 3111 y 3114 (las levanta y cierra Playwright; 3114 con un config temporal, ya borrado). `beni-wt-db-1` (5433, base `beni`, migrada hasta 0015) y `beni-wt-db-test-1` (5434, no usado) detenidos con `docker compose --profile test stop`. En `beni` quedó el negocio `demo-avisos-3546a6` (de `npm run demo:avisos`, datos inventados) y filas de auditoría de prueba (tabla solo de agregado; las de pedidos descartados quedaron redactadas). No se tocó el 3100, el 5435, supabase_*, beni-be-hc* ni el checkout principal.
- Backend, revisión v1 "A bis" (2026-12-27): `next start` en 127.0.0.1:3101 (PID 24004 y 13644, parados) y app de E2E en 3105 (la levanta y cierra Playwright). Bases propias `beni_be_rv1` y `beni_be_perf`, borradas; `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) detenidos. En `beni` quedó un negocio `demo-avisos-*`. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.
- Backend, etapa 9 (2026-12-27): `next start` en 127.0.0.1:3101 (PID 21056, parado) y app de E2E en 3105 (la levanta y cierra Playwright). Bases propias `beni_be_e9` y `beni_be_e9e2e`, borradas; `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) detenidos (`docker compose --profile test stop`). No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.
- Backend (2026-12-26): `next start` en 127.0.0.1:3101 (PID 14412, parado); `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado.
- Frontend (2026-12-26): `next start` (build de producción) en 127.0.0.1:3111 (PID 8696, parado); `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) levantados para las E2E, parados y eliminados, volúmenes conservados. No quedó nada levantado.
- Backend, etapa 7 (2026-12-26): `next start` en 127.0.0.1:3102 (PID 20848 y 19752) y 3103 (PID 2772), y el de las E2E de QA en 3130 (lo cierra Playwright); todos parados. `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado.

- Frontend, etapa 7 gestión (2026-12-26): `next start` (build de producción) en 127.0.0.1:3111 (PID 12536 y 9056), parados. `beni-wt-db-1` (5433) levantado para las E2E, parado y eliminado, volumen conservado; `beni-wt-db-test-1` no se usó. No quedó nada levantado.
- Backend, D-57 (2026-12-26): solo `beni-wt-db-test-1` (5434), parado y eliminado, volumen conservado. No se levantó la app. No quedó nada levantado.
- Seguridad, etapa 7 (2026-12-26): `next start` (build de producción) en 127.0.0.1:3120 (PID 2092, padre cmd 20516), parado. `beni-wt-db-1` (5433, base propia `beni_seg_e7`, borrada al terminar) y `beni-wt-db-test-1` (5434, pruebas de integración) parados y eliminados, volúmenes conservados. Se borraron los 121 emails del outbox de la sesión. No quedó nada levantado.
- QA, etapa 7 (2026-12-26): app en 127.0.0.1:3130 (la levanta y cierra Playwright) y `next start` propio en 3131 (PID 8044, parado). `beni-wt-db-1` (5433, base `beni_qa`) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100 ni el 5435.
- Frontend, QA-E7-01 (2026-12-26): `beni-wt-db-1` (5433, base propia `beni_fe_e7q`, borrada al terminar) parado y eliminado, volumen conservado. Apps de prueba en 3111 (E2E de Frontend) y 3130 (`npm run test:e2e`), levantadas y cerradas por Playwright. No quedó nada levantado. No se tocó el 3100 ni el 5435.
- Frontend, etapa 8 agenda (2026-12-26/27): `next dev` en 127.0.0.1:3110 (PID 15712) y `next start` (build de producción) en 127.0.0.1:3112 (PID 11908, 18836, 15964, 21812, 21592 y 7888, uno por build), todos parados; app de las E2E en 3111 (la levanta y cierra Playwright). `beni-wt-db-1` (5433, base `beni`) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. Los negocios y cuentas de prueba se borran por id (Tracker, verificado en el afterAll). No quedó nada levantado. No se tocó el 3100 ni el 5435.
- Frontend, etapa 9 (2026-12-27): `next dev` en 127.0.0.1:3110 (PID 18564) y `next start` (build de producción) en 127.0.0.1:3112 (PID 400), parados; apps de las E2E en 3111 y 3113, levantadas y cerradas por Playwright (3113 con un config temporal que solo cambiaba el puerto, ya borrado). Recorrido de la guía: clon aparte con `npm ci`, `npm run dev -- -p 3115` (PID 23628, parado) y su propio proyecto compose `beni-fe-guia` en 5436, borrado con `down -v` junto con el clon. `beni-wt-db-1` (5433, base `beni`) eliminado con `docker compose --profile test down`, volumen conservado; `beni-wt-db-test-1` no se usó. Datos de prueba borrados por id; quedan las filas de `admin_audit_log` (tabla solo de agregado). No quedó nada levantado. No se tocó el checkout principal, el 3100, el 5435, los supabase_* ni beni-be-hc*.
- Seguridad, re-auditoría D-70 (2026-12-27): `next start` (build de producción) en 127.0.0.1:3120 (PID 14412 y, con el stub de HIBP para las E2E, PID 6948), parados. `beni-wt-db-1` (5433, base propia `beni_seg_r8`, borrada) y `beni-wt-db-test-1` (5434, `test:db` de panel) eliminados con `docker compose --profile test down`, volúmenes conservados. Se borraron por nombre los 64 emails del outbox de la sesión. No quedó nada levantado. No se tocó el checkout principal, el 3100, el 5435 ni los supabase_*.
- QA, re-test etapa 7 (2026-12-26): app en 127.0.0.1:3130 (la levanta y cierra Playwright) y `next start` propio en 3131 (PID 3284, parado). `beni-wt-db-1` (5433, base propia `beni_qa_r7`, borrada al terminar) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100 ni el 5435.

## Backend en `invitaciones/duenos` (alta de dueños por invitación)
- Parte servidor hecha y probada (§1–§6 del contrato): `docs/evidencia/invitaciones-backend.txt`. Uso y ejemplos: `docs/api/invitaciones-duenos-implementacion.md`.
- B12 y B13 (D-62) aplicados y probados. B14 y B15 son de Frontend; B16 espera al Director.
- Falta Frontend (§7). Después, Seguridad y QA.
- Para Frontend: el sign-up exige `invitationToken`; hasta que `/registro` lo mande, el alta de profesional da 403 (`invitaciones-duenos-implementacion.md` §1).
- E2E pendientes de sus dueños: fallan las que crean cuentas por el registro abierto (detalle en la evidencia); helper nuevo `tests/e2e/support/owners.ts`.
- La base de desarrollo necesita `npm run db:migrate` (migración 0010) antes de usar la rama.
- DIR-05 ya no está bloqueada (lo de "Pendiente bloqueado por el Director" quedó viejo).
- Procesos (2026-12-26): `next start` en 3101 (PID 14372) y 3106 (PID 7484), parados; app de E2E en 3105 (la cierra Playwright). `beni-wt-db-1` (5433, base propia `beni_be_inv`, borrada) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100 ni el 5435.
- Procesos B12/B13 (2026-12-26): `next start` en 3101 (PID 14456), parado. `beni-wt-db-1` (5433, base propia `beni_be_b12`, borrada) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100 ni el 5435.

- Frontend (2026-12-26): pantallas hechas y probadas: Solicitar acceso, `/invitacion-negocio/[token]`, `/ingresar` con 2FA, bloqueo y precarga en `/panel/alta`, y `/admin` (2FA, Pedidos de acceso, Invitaciones). El alta de profesional manda `invitationToken` (B12). Evidencia: `docs/evidencia/invitaciones-frontend.txt`; capturas `docs/design/capturas-app/inv-*.png`. Sin QR: no hay librería en el proyecto, se muestra la clave para escribirla a mano (decisión pendiente). Falta Seguridad y QA.
- Procesos de Frontend (2026-12-26): `next dev` en 127.0.0.1:3110 (PID 12828 y 13340) y `next start` en 3111 (PID 20924), parados. `beni-wt-db-1` (5433, base `beni`) parado y eliminado, volumen conservado. No quedó nada levantado. No se tocó el 3100 ni el 5435.

- Seguridad (2026-12-26): auditoría hecha, `docs/security/invitaciones-duenos.md`: **Apto con reservas**. Sin críticos ni altos. SEG-INV-01 (Media, decide Líder/Director: el tope global de pedidos se puede agotar a propósito), SEG-INV-02 (Baja, Backend: sesión de admin de 7 días) y 5 informativas (03 a 07). Evidencia: `docs/evidencia/invitaciones-seg-*.txt`. Falta QA.
- Procesos de Seguridad (2026-12-26): `next start` en 127.0.0.1:3120 (PID 10312, padre cmd 8476), parado. `beni-wt-db-1` (5433, base propia `beni_seg_inv`, borrada) y `beni-wt-db-test-1` (5434, `npm run test:db`) parados y eliminados, volúmenes conservados. Se borraron los 45 emails del outbox de la sesión. No quedó nada levantado. No se tocó el 3100 ni el 5435.
- Backend, D-64 (2026-12-26): SEG-INV-01, 02, 04, 05 y 07 corregidos y probados (`docs/evidencia/invitaciones-backend.txt`, último bloque). Falta: SEG-INV-06 y el 401 en los `POST` de `/admin` (Frontend), SEG-INV-03 (guía del primer ingreso), re-auditoría de Seguridad y QA.
- Seguridad, re-auditoría D-64 (2026-12-26): **Apto con reservas** (`docs/security/invitaciones-duenos.md`, "Re-auditoría"; evidencia `docs/evidencia/invitaciones-seg-reaudit.txt`). Cerrados: SEG-INV-02, 03 (local), 04, 05 (super-admin), 06 y 07. Abierto: SEG-INV-01 (Media, parcial: con IPv6, 6 /64 de una sola /48 agotan el tope; decide Líder/Director). Nuevo: SEG-INV-08 (Informativa, Frontend: sin sesión `/admin` lleva a ingresar). Preexistente: `/ingresar/restablecer?token=` sin cabeceras privadas (Informativa). Falta QA.
- Procesos de Seguridad, re-auditoría (2026-12-26): `next start` en 127.0.0.1:3120 (PID 13716), parado. `beni-wt-db-1` (5433, base propia `beni_seg_reinv`, borrada) y `beni-wt-db-test-1` (5434, `npm run test:db`) eliminados con `docker compose --profile test down`, volúmenes conservados. Se borraron los 2 emails del outbox de la sesión. No quedó nada levantado. No se tocó el 3100, el 5435 ni el checkout principal.
- Procesos de D-64 (2026-12-26): `next start` en 127.0.0.1:3101 (PID 2436), parado. `beni-wt-db-1` (5433, base propia `beni_be_seg64`, borrada) y `beni-wt-db-test-1` (5434) parados y eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100 ni el 5435.

## Backend en `etapa-7/decisiones`
- DIR-01 a DIR-03, parte servidor, hecha y probada: `docs/evidencia/etapa-7-decisiones-backend.txt`.
- Revisión del contrato en `docs/api/etapa-7.md` §9: espera decisiones del Líder (B1 a B9).
- Frontend de DIR-01..04 hecho y probado (E2E en 375 y 1280 con axe): `docs/evidencia/etapa-7-decisiones-frontend.txt`. Ícono por rubro en `src/ui/rubro.ts`, documentado en `direccion-de-arte.md`.
- Revisión de Frontend del contrato en `docs/api/etapa-7.md` §9 (F1 a F16): espera decisiones del Líder y textos del Director.
- Siguen desactualizadas dos E2E de QA (`tests/e2e/flujo-dueno.spec.ts:53`, `tests/e2e/solo-lectura.spec.ts:106-135`): son de QA y no se tocaron.

## Backend en `etapa-7/gestion`
- Parte servidor de la etapa 7 hecha y probada: `docs/evidencia/etapa-7-backend.txt`. Desvíos y ejemplos: `docs/api/etapa-7-implementacion.md`.
- Frontend hecho y probado: `/gestion/[token]` con todos los estados, selector de horarios reutilizable (`src/ui/horarios.tsx`) y link de gestión en la confirmación. Evidencia: `docs/evidencia/etapa-7-frontend.txt`; capturas `docs/design/capturas-app/gestion-*.png`. Textos nuevos para el Director en el informe de Frontend.
- Para QA: `qa-etapa-6.spec.ts` tiene que borrar `manage_token` antes que los turnos; `flujo-dueno.spec.ts:53` y `solo-lectura.spec.ts:106-135` siguen por DIR-01.
- D-57 hecha y probada: 10 acciones por turno y hora, y 10 avisos al negocio por turno cada 24 h (`tope_turno`). No se volvieron a correr las E2E.
- Quedó la base `beni_be_e2e` en el volumen de 5433 (datos de prueba).

## QA de la etapa 7 y de DIR-01..04
- Informe: `docs/qa/etapa-7.md`. **Etapa 7: RECHAZADA** por QA-E7-01 (Media, Frontend: reprogramar a un horario dentro del plazo de cancelación no confirma el cambio ni muestra el link). **DIR-01..04: APROBADAS.**
- QA-E7-01 corregido por Frontend: la E2E de QA pasa en los tres perfiles sin modificarla. Evidencia: `docs/evidencia/etapa-7-frontend-qa.txt`. QA lo cerró en el re-test.
- **Re-test de QA: etapa 7 APROBADA y DIR-01..04 APROBADAS** (`docs/qa/etapa-7.md`, "Re-test 2026-12-26"; `docs/evidencia/etapa-7-qa-retest.txt`).
- Para la etapa 8: mostrar al dueño los emails `fallido` en el detalle del turno (HU-EML-06).

## Seguridad, re-auditoría D-70 (etapa 8)
- **Apto** por alcance (`docs/security/etapa-8.md`, "Re-auditoría"; `docs/evidencia/etapa-8-seg-reaudit.txt`). SEG-E8-01 y SEG-E8-P1 cerrados en ejecución. Nuevo SEG-E8-05 (Informativa: ventana fija, hasta 60+60 en el borde). Prueba inestable para QA/Frontend: `agenda.spec.ts:555` (negocio suspendido).

## Pendiente bloqueado por el Director
- (DIR-05 desbloqueada el 2026-12-26: alta de dueños por invitación en construcción, rama `invitaciones/duenos`.)

## Abierto para el Director
- SEG-E6-05 y SEG-E6-13 (reservas falsas, y bloquear a un cliente usando su teléfono) y SEG-E6-04 (emails a terceros). El Líder le presenta opciones.
- D-55: ¿se puede reprogramar un turno con las reservas pausadas? Propuesta: no.
- D-46: revisarla con el PO.
- Antes de desplegar:
  - D-49 (CSP completa) y D-50 (proxy y CGNAT);
  - encabezado de IP del proveedor;
  - cookie Secure;
  - `btree_gist` en Neon;
  - invalidación de caché con varias instancias;
  - programador del cron de emails (D-53);
  - dominio.
- (Hecho en etapa 8: el nombre del servicio no se corta en turnos de 15, 30, 45 y 60 minutos.)
- Frontend, D-64 (2026-12-26): SEG-INV-06 (quien no es super-admin ve el 404 general, sin títulos ni estructura de admin), 401 en los `POST` de `/admin` lleva a reingresar, y `/registro` con `no-referrer` y `no-store`. Evidencia: `docs/evidencia/invitaciones-frontend.txt`, último bloque. Falta re-auditoría de Seguridad y QA.
- Procesos de Frontend, D-64 (2026-12-26): `next start` en 127.0.0.1:3112 (PID 9876, parado) y app de E2E en 3111 (la levanta y cierra Playwright). `beni-wt-db-1` (5433, base `beni`, migrada) parado y eliminado, volumen conservado; `beni-wt-db-test-1` no se usó. No quedó nada levantado. No se tocó el 3100 ni el 5435.

## QA de invitaciones (2026-12-26)
- Informe: `docs/qa/invitaciones-duenos.md`. **Invitaciones: APROBADO** (abiertos QAI-01 Baja y QAI-02 Media, Frontend). **Guía `PROBAR-EN-TU-PC.md`: RECHAZADA** (GUIA-01 Alta: el link copiado como dice la guía da 404; GUIA-02 Media: comprobar `BETTER_AUTH_URL=http://127.0.0.1:3100` en la carpeta del Director).
- Procesos de QA: app de E2E en 127.0.0.1:3130 (la levanta y cierra Playwright); E2E de Frontend en 3111 (puerto de su config, también lo cierra Playwright). Guía en 127.0.0.1:3135: `next dev` (tres arranques; PID 21056 y 22168 entre ellos) y `cron:local` (PID 7880), parados. Proyecto `beni-qa-guia` eliminado con su volumen. `beni-wt-db-1` (5433, base propia `beni_qa_inv`, borrada) y `beni-wt-db-test-1` (5434) eliminados, volúmenes conservados. No quedó nada levantado. No se tocó el 3100, el 5435 ni el checkout principal.

## GUIA-01 y GUIA-02, Backend (2026-12-26)
- GUIA-01: `npm run ultimo-link -- [email]` imprime el link limpio del email más reciente de `.data/outbox`. Falta (Líder): cambiar el paso 2 de "Como el amigo que acepta la invitación" en `PROBAR-EN-TU-PC.md` para usarlo, y que QA lo re-pruebe.
- GUIA-02: `.env.example` y README usan `127.0.0.1:3100`. Falta: comprobar el `.env.local` del Director (no se tocó); el de este worktree también dice `localhost`.
- Evidencia: final de `docs/evidencia/invitaciones-backend.txt`.
- Procesos: no se levantó ningún servidor ni base. No quedó nada levantado. No se tocó el 3100, el 5435 ni el checkout principal.

- Frontend, QAI-01 y QAI-02 (2026-12-26): corregidos en `0581370` (Formulario común: foco al primer error y región viva; GrupoCampos) y `52c1131` (emails largos cortan en avisos). Lint, typecheck, `npm test` (283) y build bien; E2E de Frontend 76 pasadas, 6 salteadas. Evidencia al final de `docs/evidencia/invitaciones-frontend.txt`. Falta re-test de QA: QAI-01 y QAI-02 de `qa-invitaciones.spec.ts` ahora deberían fallar por "pasar inesperadamente" hasta que QA quite `test.fail`.
- Procesos de Frontend, QAI (2026-12-26): `beni-wt-db-1` (5433, base `beni`) parado y eliminado, volumen conservado. App de E2E en 3111 (la levanta y cierra Playwright). No quedó nada levantado. No se tocó el 3100 ni el 5435.

## Re-test de QA de invitaciones (2026-12-26)
- **Invitaciones APROBADO, regresión de formularios APROBADO, guía APROBADA** (`docs/qa/invitaciones-duenos.md`, "Re-test 2026-12-26"). QAI-01, QAI-02, GUIA-01 y GUIA-02 cerrados. Preexistente abierto: QAI-03 (Baja, Frontend: tarjeta "¿Quiénes lo hacen?" sin margen interior).
- Antes de entregar la guía (Líder): dejar la carpeta `BENi` en la rama con las invitaciones (hoy `integracion/v1`) y con su `npm run dev` detenido.
- Procesos de QA: E2E en 3130 (Playwright) y 3131 (`next start`, PID 22228, parado). Guía en 3135: `next dev` (árbol 16560) y `cron:local` (árbol 11820), parados. Proyecto `beni-qa-guia` eliminado con su volumen. `beni-wt` eliminado (volúmenes conservados), base `beni_qa_inv` borrada, 13 emails de prueba del outbox del worktree borrados. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.

## Backend, etapa 8 (`etapa-8/agenda`)
- Parte servidor de §1 a §6 hecha y probada: `docs/evidencia/etapa-8-backend.txt`. Uso y ejemplos: `docs/api/etapa-8-implementacion.md`. Observaciones: `docs/api/etapa-8.md` §9.
- **Espera al Líder:** BE-1 (D-66 contradice la spec en "No vino"), BE-2 (con D-68 el link puede pisar un cambio del negocio) y BE-13 (límites).
- La base de desarrollo necesita `npm run db:migrate` (migración 0011) antes de usar la rama. Las filas existentes no se borran; la migración se corta si hay turnos encimados.
- Falta Frontend (§7), y después Seguridad y QA.
- Prueba intermitente anterior a esta etapa: `tests/db/schema.test.ts`, "20 inserciones concurrentes" (deadlock 40P01).
- Procesos (2026-12-26): `next start` en 127.0.0.1:3101 (PID 2828 y 4496), parados; app de E2E en 3130 (la cierra Playwright). `beni-wt-db-1` (5433, bases propias `beni_be_e8` y `beni_be_ex`, borradas) y `beni-wt-db-test-1` (5434) eliminados con `docker compose --profile test down`, volúmenes conservados. No quedó nada levantado. No se tocó el 3100, el 5435 ni el checkout principal.

## Backend, etapa 8: ajustes BE-1 y BE-2 (2026-12-26)
- Hecho y verificado (lint, typecheck, `npm test`, `test:db` 597/597, build; final de `docs/evidencia/etapa-8-backend.txt`): "No vino" libera el horario (migración 0012), `reschedule` exige `expectedStartsAt`, y la prueba de 20 inserciones acepta `40P01` o `23P01`.
- Falta Frontend: `/gestion` manda `expectedStartsAt` y maneja `409 APPOINTMENT_CHANGED` (hasta entonces reprogramar desde el link da `400`); la agenda muestra un "No vino" superpuesto con el turno nuevo.
- Falta QA: `tests/e2e/qa-etapa-7.spec.ts` llama a `reschedule` sin `expectedStartsAt`. E2E no corridos.
- La base de desarrollo necesita `npm run db:migrate` (0011 y 0012).
- Procesos: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) levantados y eliminados con `docker compose --profile test down`, volúmenes conservados. No se levantó ningún servidor de app. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.

## Backend, etapa 8: "No vino" corregible (`etapa-8/agenda`)
- `bcdd29c`: `can.attendance` vuelve a ser `true` en un `no_vino` empezado (regla `admitsAttendance`, separada de la ocupación). Lint, typecheck, `npm test` 301/301, `test:db` 599/599 y build bien (final de `docs/evidencia/etapa-8-backend.txt`). E2E no corridos.
- Frontend: el `[hallazgo]` de `tests/e2e/frontend/agenda.spec.ts` pasa a informar `true`.
- Procesos: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) levantados y eliminados con `docker compose --profile test down`, volúmenes conservados. No se levantó servidor de app. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.

## Seguridad, etapa 8 + DIR-06..08 (2026-12-27)
- Informe: `docs/security/etapa-8.md`. **Apto con reservas.** Sin críticos, altos ni medios.
  - SEG-E8-01 (Baja, Backend; el tope lo decide el Líder con SEG-E6-04): el turno manual manda confirmaciones a cualquier dirección sin límite de altas.
  - SEG-E8-02 (Informativa, Director): costo de D-68.
  - SEG-E8-03 (Informativa, Líder): anonimizar no alcanza emails enviados, proveedor ni respaldos; va al texto de privacidad.
  - SEG-E8-04 (Informativa, Backend, opcional): FORBIDDEN antes que READ_ONLY.
  - Preexistente: SEG-E8-P1 (Informativa): `two-factor/enable` sin `no-store`.
- Evidencia: `docs/evidencia/etapa-8-seg-*.txt` (dinámico, navegador, deps y scripts). E2E de Frontend contra build de producción: 72/72.
- Procesos de Seguridad:
  - `next start` (build de producción) en 127.0.0.1:3120, dos arranques: PID 23120 (padre cmd 20880) y PID 12680 (padre cmd 22588, con stub HIBP); los dos parados.
  - `beni-wt-db-1` (5433, base propia `beni_seg_e8`, borrada) eliminado con `docker compose --profile test down`, volúmenes conservados; `beni-wt-db-test-1` no se usó.
  - Se borraron los 90 emails del outbox de la sesión (todos a `@example.com`).
  - No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.

## Backend, etapa 8: D-70 (2026-12-27)
- Hecho y verificado: tope de 60 turnos manuales por negocio por hora (429 `RATE_LIMITED` con `Retry-After`; cuentan solo los que se guardan) y `Cache-Control: no-store` en `/api/auth/two-factor/*` (curl contra `next start`). Lint, typecheck, `npm test`, `test:db` 600/600 y build bien (final de `docs/evidencia/etapa-8-backend.txt`). E2E no corridos.
- Falta: Seguridad re-audita SEG-E8-01 y SEG-E8-P1. El texto de pantalla propuesto para el tope (`etapa-8-implementacion.md`) lo decide el Director; sin cambios de Frontend se ve el genérico de 429.
- Procesos: `next start` en 127.0.0.1:3101 (PID 23516, parado); `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) levantados y eliminados con `docker compose --profile test down`, volúmenes conservados. La cuenta de prueba creada en la base `beni` se borró. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.

## QA, etapa 8 + DIR-06..08 + guía (2026-12-27)
- Informe: `docs/qa/etapa-8.md`. **Etapa 8: Rechazado. DIR-06..08: Aprobado. Guía: Rechazado.** Evidencia: `docs/evidencia/etapa-8-qa-*`.
- Abiertos: QA8-01 (Bloqueante, Frontend: en `npm run dev` el detalle del turno se cierra solo), QA8-02 (Media), QA8-03 a 05 (Baja), QA8-T1 a T3 (Media, pruebas de Frontend). Ya existía: QA8-P1 (Media, Backend: `db:migrate` en volumen nuevo), QA8-P2 y P3 (Baja).
- Procesos: app de las E2E en 3130 y 3111 (las levanta y cierra Playwright). Copia de la guía: `npm run dev` y `npm start` en 127.0.0.1:3135 (PID 15804 y el del build de producción) y `cron:local`, terminados por PID; proyecto `beni-qa-guia` (5437) borrado con su volumen. `beni-wt-db-1` (5433, base propia `beni_qa_e8`, borrada) y `beni-wt-db-test-1` (5434) eliminados con `docker compose --profile test down`, volúmenes conservados. Se borraron los emails de prueba de la sesión en el outbox. No quedó nada levantado de QA. No se tocó el checkout principal, el 3100, el 5435 ni los supabase_*.

## Backend, etapa 8: búsqueda con ñ y tildes, y QA8-P1 (2026-12-27)
- Hecho y verificado: la búsqueda de clientes (lista y buscador del turno manual) no distingue ñ, tildes, diéresis ni mayúsculas; el orden alfabético no cambia. El healthcheck de `db` y `db-test` prueba por TCP (5 de 5 volúmenes nuevos migraron bien). Sin migración. Lint, typecheck, `npm test` 301/301, `test:db` 601/601 y build bien (final de `docs/evidencia/etapa-8-backend.txt`). E2E no corridos.
- Pendiente de una persona (un control de seguridad impidió borrar): quedan detenidos los contenedores `beni-be-hc1-db-1` a `beni-be-hc5-db-1` con sus volúmenes `beni-be-hc1_beni_pgdata` a `beni-be-hc5_beni_pgdata` (solo datos de esquema, temporales). Para borrarlos: `docker compose -p beni-be-hcN down -v`, con N de 1 a 5, desde el repo.
- Procesos: `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434) levantados y detenidos con `docker compose --profile test stop`. No se levantó servidor de app. No quedó nada levantado. No se tocó el 3100, el 5435, supabase_* ni el checkout principal.
- Frontend, correcciones de QA etapa 8 (2026-12-27): QA8-01..05, semana con medianoche y QA8-T1..T3 corregidos (`docs/evidencia/etapa-8-frontend.txt`, último bloque). Procesos: `next dev` en 127.0.0.1:3113 y `next start` en 3111 (los levanta y cierra Playwright), y el de `npm run test:e2e` en 3130 (también Playwright); ninguno quedó levantado. `beni-wt-db-1` (5433, base `beni`) y `beni-wt-db-test-1` (5434, no se usó) eliminados con `docker compose --profile test down`, volúmenes conservados. Los negocios y cuentas de prueba se borran por id (Tracker). No se tocó el checkout principal, el 3100, el 5435 ni los supabase_*. Falta: re-test de QA.

## QA, re-test etapa 8 y guía (2026-12-27)
- Informe: `docs/qa/etapa-8.md`, "Re-test 2026-12-27". **Etapa 8: Aprobado con reservas. DIR-06..08: Aprobado. Guía: Aprobado.** Evidencia: `docs/evidencia/etapa-8-qa-retest*`.
- Cerrados: QA8-01 a 05, semana con medianoche, búsqueda, QA8-P1, QA8-T1 a T3. Abierto: QA8-06 (Baja, Frontend: etiqueta "Cancelado por el negocio" sale de la tarjeta en la vista Semana).
- Antes de entregar la guía (Líder): la carpeta `BENi` está en `invitaciones/duenos` y `etapa-8/agenda` está tomada por el worktree; hay un proceso en 3100 que hay que detener antes de `npm ci`.
- Procesos: E2E en 3130, 3131 y 3132 (los levanta y cierra Playwright). Guía en 3135: `npm run dev` y `cron:local`, parados por PID. Proyecto `beni-qa-guia` (5437) borrado con su volumen. `beni-wt-db-1` (5433, base propia `beni_qa_re8`, borrada) y `beni-wt-db-test-1` (5434) eliminados con `docker compose --profile test down`, volúmenes conservados. 13 emails de prueba del outbox borrados. No quedó nada levantado de QA. No se tocó el checkout principal, el 3100, el 5435 ni los supabase_*. Siguen detenidos los `beni-be-hc*` de Backend.
