# BENi — Estado

Actualizado: 2026-12-26 por el Líder Técnico.

## Paso actual
TRAMO CERRADO (2026-12-26). `integracion/v1` (checkout principal, último `c522fc4` + este commit) = backend 4–5 + dirección de arte + pantallas 4–5 + etapa 6 completa (motor, API pública, página `/[slug]`, reserva, 404 real con proxy) + correcciones de Seguridad y QA. Seguridad etapa 6: "Apto con reservas" (re-auditoría `b358d7b`). QA etapa 6: "Aprobado" (re-test `c522fc4`: 241 unit, 394 db, 195 e2e de QA, 28 e2e de Frontend). Guía del Director validada por QA: `docs/PROBAR-EN-TU-PC.md`. Línea base de rendimiento: `docs/evidencia/etapa-6-rendimiento.txt`. Esperando al Director (merge a main, preguntas abiertas). El worktree `BENi-wt-backend` quedó en HEAD separado (sin trabajo pendiente).
Historial de rondas:
- Backend: etapa 6 (motor de disponibilidad y API pública), worktree `C:\Users\facundo\Desktop\tiendas web\BENi-wt-backend`, rama `etapa-6/backend`, temporales `be-`.
- Frontend: pantallas de las etapas 4–5, checkout principal `C:\Users\facundo\Desktop\tiendas web\BENi`, rama `etapa-4-6/frontend`, temporales `fe-`.
Ronda 2: Frontend página pública y reserva. Ronda 3: Seguridad, QA, línea base de rendimiento.

## Hecho y verificado
- main: etapa 1 (`06bfa39`), etapa 2 (`ae9b4a7`), dirección de arte (`4027fb8`).
- Backend 4–5 (`etapa-4-5/api`, último `e63451d`): Seguridad "Apto con reservas" (re-auditoría `0315cac`; SEG-E45-12 Baja y encabezado de IP antes de desplegar); QA "Aprobado" (re-test `e63451d`: 130 unit, 332 db, 96 e2e). Merge a main pendiente del OK del Director.
- Las correcciones de QA (D-38..D-44) no tuvieron re-auditoría de Seguridad propia: entran en el alcance de la auditoría de la ronda 3.

### Etapa 6, Backend (2026-12-26, rama `etapa-6/backend`)
- Hecho y verificado: motor `src/domain/availability/`, las 3 rutas públicas, demo `demo-pestanas`. lint, typecheck, 163 unit, 365 db, build y 96 e2e (108 omitidas). Evidencia: `docs/evidencia/etapa-6-backend.txt`; referencia: `docs/api/etapa-6-implementacion.md`.
- A decidir por el Líder: `docs/api/etapa-6.md` §5.
- Procesos: servidor de prueba en 3100 (PID 16424) detenido; contenedores `beni-wt-db-1` y `beni-wt-db-test-1` detenidos y borrados (volúmenes conservados). En el volumen queda la base `beni_qa` creada para correr los e2e.

## Puertos y bases
| Agente | App | Postgres |
|---|---|---|
| Backend (worktree, `COMPOSE_PROJECT_NAME=beni-wt`) | 3100–3109 | 5433 dev, 5434 test |
| Frontend (checkout principal, `COMPOSE_PROJECT_NAME=beni-fe`) | 3110–3119 | 5435 dev (solo si hace falta) |
| Seguridad | 3120–3129 | la del frente que audite |
| QA | 3130–3139 | la del frente que pruebe |

## Procesos levantados
Ninguno corriendo. Frontend, corrección SEG-E6-01 (etapa-6/frontend, 2026-12-26): usó `next start` en 127.0.0.1:3111 (lo levanta y cierra Playwright, 4 corridas) y `beni-fe-db-1` (127.0.0.1:5435), detenido y borrado con su volumen `beni-fe_beni_pgdata` conservado. Evidencia: `docs/evidencia/etapa-6-fe-seg-e6-01.txt`. Pendiente: re-auditoría de Seguridad.
Antes: Frontend, ronda 2 (etapa-6/frontend), usó y ya paró: `next dev` en 127.0.0.1:3110, `next start` en 127.0.0.1:3112 (E2E propios con FE_BASE_URL, capturas y Lighthouse), los E2E de QA en 3130 (Playwright lo cierra) y el contenedor `beni-fe-db-1` (127.0.0.1:5435): detenido y borrado, con su volumen `beni-fe_beni_pgdata` conservado.
- Resuelto (D-45, Backend, `etapa-6/frontend`, commits `50ff70b` y `ca88cac`): 404 real para slugs inexistentes con `src/proxy.ts` + rewrite en `next.config.ts` + `src/app/not-found.tsx`. lint, typecheck, 225 unit, 389 db, build, E2E de QA 132 ok (114 omitidas) y de Frontend 25 ok (3 omitidas), sin modificar tests. Evidencia: `docs/evidencia/etapa-6-proxy-404.txt`.
- A confirmar (Director): `app/not-found.tsx` hace que toda dirección sin ruta (p. ej. `/a/b/c`) muestre "No encontramos este negocio" en lugar del 404 en inglés de Next.
- Procesos del Backend (D-45): `next start` en 127.0.0.1:3100 y 3101 (parados por PID), E2E de QA en 3130 (lo cierra Playwright), `beni-fe-db-1` (5435) y `beni-fe-db-test-1` (5436) detenidos y borrados, con sus volúmenes `beni-fe_beni_pgdata` y `beni-fe_beni_pgdata_test` conservados.

Antes: Frontend (etapa-4-6/frontend) usó y ya paró: next dev en 127.0.0.1:3110, los builds de E2E en 3111 y 3130 (Playwright los cierra) y el contenedor `beni-fe-db-1` (127.0.0.1:5435, proyecto compose `beni-fe`, override fuera del repo). Quedó detenido con su volumen `beni-fe_beni_pgdata`; se borra con `docker compose -p beni-fe down -v` cuando el Líder lo decida.

- Seguridad, auditoría de la etapa 6 (2026-12-26, `etapa-6/frontend`): usó y ya paró `beni-fe-db-1` (127.0.0.1:5435; detenido y borrado, volúmenes conservados) y `next start` en 127.0.0.1:3120 (PID 19312, hijo de 17732, parado con taskkill /T). Datos de prueba `seg.e6.*` y `seg-e6-*` borrados por id. Informe: `docs/security/etapa-6.md` (Apto con reservas; SEG-E6-01 Media se corrige antes de desplegar; SEG-E6-02 y 05 Media piden decisión de producto).

- Backend, correcciones de Seguridad etapa 6 (2026-12-26, `etapa-6/frontend`): D-47 (migración 0007) y D-48, SEG-E6-02/03/06/08/09. lint, typecheck, 238 unit, 393 db, build; E2E de Frontend 28 ok (6 omitidas). E2E de QA sin modificar: 1 falla en `tests/e2e/flujo-dueno.spec.ts:407` (su INSERT no pone `client_name`, ahora NOT NULL; **a corregir por QA**); con esa línea ajustada solo para verificar, 135 ok (120 omitidas). Evidencia: `docs/evidencia/etapa-6-backend-seg.txt`. Pendiente: re-auditoría de Seguridad. Procesos, todos parados: `next start` en 127.0.0.1:3101 (PID 7856), E2E en 3130 (lo cierra Playwright), `beni-fe-db-1` (5435) y `beni-fe-db-test-1` (5436) detenidos y borrados, volúmenes conservados.

- Seguridad, re-auditoría de la etapa 6 (2026-12-26, `etapa-6/frontend`, build de `f0da1ee`): usó y ya paró `beni-fe-db-1` (127.0.0.1:5435; migrado hasta 0007, detenido y borrado, volúmenes conservados) y `next start` en 127.0.0.1:3120 (PID 20372, hijo de cmd 20760, parado con taskkill /T). Datos `seg-r6-*` y `seg.r6.*` borrados por id. Informe: `docs/security/etapa-6.md` §Re-auditoría (Apto con reservas: SEG-E6-01/02/03/06/08/09 cerrados; siguen SEG-E6-05 Media y SEG-E6-04 Baja para el Director, SEG-E6-07 diferido por D-49; nuevos SEG-E6-13 y SEG-E6-14, Baja). Evidencia: `docs/evidencia/etapa-6-seg-reaudit.txt`.

- QA, etapa 6 y pantallas 4–5 (2026-12-26, `etapa-6/frontend`): etapa 6 **Rechazada** (QA-E6-01 Media, contraste del texto de error; además QA-E6-02 y 03 Baja), pantallas 4–5 **Aprobadas**; la guía `PROBAR-EN-TU-PC.md` necesita correcciones (QA-G-01 a 04). Informe: `docs/qa/etapa-6.md`. Procesos, todos parados: `next start` en 127.0.0.1:3131 (PID 10384) y 3132 (PID 17768), E2E en 3130 (lo cierra Playwright) y, solo para validar la guía, `npm run dev` en 127.0.0.1:3100 (PIDs 2388>13060>14468). `beni-fe-db-1` (5435) y `beni-fe-db-test-1` (5436) detenidos y borrados, volúmenes conservados; base `beni_qa` creada y borrada; datos de prueba borrados por id.

- Backend, correcciones de QA etapa 6 (2026-12-26, `etapa-6/frontend`): QA-E6-02 (la página se invalida al guardar), QA-E6-03 (teléfonos con formato en los emails; se actualizaron 2 aserciones de `qa-etapa-6.spec.ts` y 1 de `publico.test.ts` que pedían el formato viejo) y QA-G-04 (`devIndicators: false` e `instantInsights.validationLevel: "manual-warning"`). lint, typecheck, 241 unit, 394 db, build; E2E 189 ok, 123 omitidas, 3 fallan (QA-E6-01, Frontend). Evidencia: `docs/evidencia/etapa-6-backend-qa.txt`. Procesos, todos parados: `next dev` en 127.0.0.1:3100 (PIDs 16256, 4924, 18344), E2E en 3130 (lo cierra Playwright), `beni-fe-db-1` (5435) y `beni-fe-db-test-1` (5436) detenidos y borrados, volúmenes conservados; en el volumen queda la base `beni_qa` (migrada y con seed).

- Frontend, corrección QA-E6-01 (2026-12-26, `etapa-6/frontend`): `.msj-error` lleva placa paper propia (texto rojo solo sobre paper, 4,77:1); guarda `textoRojoSobrePaper` en cada `revisarAxe` de los E2E de Frontend. lint, typecheck, 241 unit, build; E2E de Frontend 28 ok (6 omitidas); `npm run test:e2e` 192 ok (123 omitidas), QA-E6-01 ok en los 3 perfiles sin modificar `qa-etapa-6.spec.ts`. Evidencia: `docs/evidencia/etapa-6-fe-qa.txt`. Procesos, todos parados: `next start` en 127.0.0.1:3111 y 3130 (los levantó y cerró Playwright) y `beni-fe-db-1` (5435), detenido y borrado con volúmenes conservados. Pendiente: re-test de QA.

## Abierto para el Director
- SEG-E45-12: ¿un dueño suspendido puede crear otro negocio?
- ¿El profesional puede borrar bloqueos de su agenda creados por el dueño?
- ¿Teléfonos extranjeros de clientes? (hoy no).
- Merge del backend 4–5 a main.
- Pendiente de despliegue: encabezado de IP del proveedor, cookie Secure en preview, `btree_gist` en Neon, dominio.

- QA, re-test de la etapa 6 (2026-12-26, `integracion/v1`): etapa 6 **Aprobada**, regresión 4–5 **Aprobada**, guía **Aprobada**. Informe: `docs/qa/etapa-6.md` §Re-test. Procesos, todos parados: E2E en 3130 (lo cierra Playwright), `next start` en 127.0.0.1:3131 (PID 21128), `npm run dev` en 127.0.0.1:3100 solo para la guía (PID 4060>…>4464), `beni-fe-db-1` (5435) y `beni-fe-db-test-1` (5436) detenidos y borrados, volúmenes conservados. Datos de prueba borrados por id.

## Abierto para el Director (actualizado 2026-12-26, cierre del tramo)
- SEG-E45-12, comportamiento actual: un dueño suspendido SÍ puede crear otro negocio con prueba nueva (`src/app/api/v1/panel/business/route.ts:9-10` usa `requireSession`, no la regla de solo lectura; solo lo frena D-35, 3 altas/24 h).
- Bloqueos del profesional, comportamiento actual: el profesional SÍ puede borrar cualquier bloqueo de su propia agenda aunque lo haya creado el dueño (`src/server/repos/time-off.ts:74` solo compara `professionalId`; no existe columna de autor). No puede borrar los del negocio entero (feriados). La pantalla hace lo mismo (`src/app/panel/(app)/bloqueos/bloqueos.tsx:140`).
- SEG-E6-05 / SEG-E6-13 (reservas falsas y bloqueo de un cliente con su teléfono) y SEG-E6-04 (emails a terceros): decidir antes de la etapa 7.
- Teléfonos extranjeros de clientes (hoy no se aceptan).
- Antes de desplegar: D-49 (CSP completa), D-50 (proxy y CGNAT), encabezado de IP del proveedor, cookie Secure, `btree_gist` en Neon, invalidación de caché con varias instancias.
