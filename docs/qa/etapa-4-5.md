# QA etapas 4 y 5 (backend: cuentas, negocio, color, imágenes, servicios, profesionales, horarios, bloqueos)

Fecha: 2026-12-26. Worktree `BENi-wt-backend`, rama `etapa-4-5/api`, base de código `0315cac`. Alcance: la API y Better Auth de las etapas 4 y 5 (`docs/api/etapa-4-5.md`, `etapa-4-5-implementacion.md`). Fuera: pagos, reservas, emails de turnos, agenda, pantallas.

## Veredicto por alcance: APROBADO CON RESERVAS
No hay defectos Bloqueantes ni Altos. Hay 2 defectos abiertos (QA-E45-01 Media y QA-E45-02 Baja, ambos de Backend) y observaciones. Por alcance equivale a "Aprobado": los criterios de aceptación probados se cumplen; los dos defectos quedan como pruebas que fallan a propósito en `tests/e2e/defectos.spec.ts` hasta que se corrijan. Las reservas de Seguridad (SEG-E45-12 y fijar el encabezado de IP) no se evalúan acá.

## Resumen de ejecución
| Suite | Resultado | Evidencia |
|---|---|---|
| Instalación limpia: `npm ci`, base `beni_qa` nueva, migraciones 0000-0005 (6 aplicadas), seed x2 | OK. Seed idempotente; 1 plan (30 días, precio NULL), 2 negocios con suscripción `prueba`, 3 profesionales, 5 servicios, 36 tramos; `beni_app` solo tiene SELECT e INSERT sobre `admin_audit_log` | `docs/evidencia/etapa-4-5-qa-instalacion.txt` |
| `lint`, `typecheck`, `build` | OK | `etapa-4-5-qa-suites.txt` |
| `npm test` | 95/95 | ídem |
| `npm run test:db` | 284/284 | ídem |
| `npm run test:e2e` (3 proyectos) | 84 OK, 2 fallan (los defectos), 88 omitidos a propósito (los flujos de API corren solo en escritorio) | `etapa-4-5-qa-e2e.txt` |

Por proyecto: escritorio 56 OK y 2 fallas (los defectos); Pixel 7 y iPhone 13 emulado, 14 OK cada uno (`base`, `marca`, `cabeceras`) y 44 omitidas (los flujos de API corren solo en escritorio).

## Cómo quedó el E2E (para el Líder y Backend)
- `tests/e2e/auth.spec.ts` reescrito: el registro ya no abre sesión; el enlace se lee de `.data/outbox/` (`tests/e2e/support/outbox.ts`); se verifica con el navegador; se cubren los límites nuevos.
- `playwright.config.ts`: `webServer.env` ahora fija `TRUSTED_IP_HEADER=x-real-ip`, `CRON_SECRET`, `EMAIL_DRIVER`, `STORAGE_DRIVER` y usa `beni_app` sobre `beni_qa` (5433). Se puede cambiar con `E2E_DATABASE_URL`.
- IP por actor: cada persona de prueba lleva un `x-real-ip` propio (`ipFor`, derivado de la corrida y de su etiqueta; lo agrega una ruta de Playwright sobre `/api/**`, y un fetch puede pisarlo). Así los límites de 3 registros/min y 5 ingresos/min no se pisan entre pruebas. En local el cliente puede elegir ese encabezado; en producción lo fija el proveedor (ver OBS-5).
- haveIBeenPwned con doble sin red: `tests/e2e/support/hibp-stub.mjs`, cargado con `NODE_OPTIONS=--import` en el servidor de prueba (no toca `src/`). Responde "filtrada" para `clave-filtrada-qa-0001`, "503" para `servicio-caido-qa-0001` y "no aparece" para el resto, y deja en `test-results/hibp-stub.log` cada petición (solo prefijos de 5 caracteres, ver `etapa-4-5-qa-hibp-stub.log`) y el aviso de fail-open.
- Limpieza: cada archivo borra solo lo que creó, por id (`tests/e2e/support/db.ts`), y verifica que no quede nada. Quedan filas efímeras (`verification` con identificador hasheado, contadores de límite) en la base descartable `beni_qa`.

## Cobertura por historia y requisito
| Historia o requisito | Prueba (archivo) | Resultado |
|---|---|---|
| HU-NEG-01 registro, verificar email, login, recuperación | `auth.spec.ts`, `flujo-dueno` 1 | OK. Sin sesión hasta verificar (403 `EMAIL_NOT_VERIFIED`), enlace de un solo uso, reseteo de 1 uso que cierra sesiones |
| HU-NEG-01 email repetido sin revelar la cuenta | `auth.spec.ts` | OK: misma forma de respuesta, sin cuenta nueva, aviso al dueño real |
| HU-NEG-01 contraseña de menos de 10 | `auth.spec.ts` | OK (400) |
| HU-NEG-02 slug: formato, reservados, mayúsculas, tomado, carrera | `flujo-dueno` 3-4, `multi-negocio` | OK. 2 altas simultáneas: una 201 y otra 409 `SLUG_TAKEN` |
| HU-NEG-03 datos y teléfono argentino | `flujo-dueno` 4-5, `exploratorio` | OK con OBS-4 |
| HU-NEG-04 logo y portada (JPEG/PNG/WebP reales, falsos 415, más de 2 MB 413, sin EXIF, tamaño máximo, borrado) | `flujo-dueno` 8-9 | OK |
| HU-COL-01 los 5 colores de QA más `#777777`, calculados en servidor y con umbrales (D-29, D-30) | `flujo-dueno` 6-7 | OK. Se recalculan los contrastes con `culori` de forma independiente |
| HU-COL-02 vista previa no guarda; PUT guarda; el cliente no manda los calculados | `flujo-dueno` 7 | OK (lo visual de la pantalla no existe todavía) |
| HU-SRV-01 servicio: nombre, duración múltiplo de 5, precio 0 | `flujo-dueno` 11 | OK |
| HU-SRV-02 desactivar y no borrar con historial; el turno conserva precio y duración | `flujo-dueno` 11 | OK |
| HU-SRV-03 asignar profesionales (en ambos sentidos) | `flujo-dueno` 11 | OK. "No reservable sin profesional" y la advertencia en pantalla no se probaron (disponibilidad y pantalla: etapas 6-8) |
| HU-PRO-01 profesional, foto, activo, el dueño como profesional | `flujo-dueno` 4, 10 | OK |
| HU-PRO-02 horario con varios tramos; solapados, fin<=inicio, cruce de medianoche, `24:00` rechazados; reemplazo atómico | `flujo-dueno` 12 | OK |
| HU-PRO-03 bloqueos: día completo en zona argentina, rango, baja; el profesional solo sobre lo propio | `flujo-dueno` 13, 16 | OK. El aviso de turnos afectados queda para la etapa de agenda (ya registrado por Backend) |
| HU-PRO-04 vacaciones, HU-PRO-05 feriados del negocio | `flujo-dueno` 13 | OK (un feriado con profesional da 400) |
| HU-PRF-02 profesional: permisos limitados | `flujo-dueno` 14-16 | OK para lo que existe (bloqueos propios, lectura). Ver OBS-1 |
| Invitación al profesional (contrato §4): token con hash, 7 días, un solo uso, otro email 403, vencida 410 | `flujo-dueno` 14-15 | OK |
| HU-MT-01 aislamiento: datos parecidos en dos negocios; 14 rutas con ids ajenos dan 404 idéntico al de un id inexistente y no cambian nada | `multi-negocio` 4 | OK. Con control positivo (lo propio responde 200) |
| Multi-negocio: cambio explícito del activo, sesión nueva sin activo (409), activo ajeno 404 | `multi-negocio` 2-3 | OK |
| D-35 límite de altas (3 cada 24 h) | `multi-negocio` 6 | OK (429 con `Retry-After`) |
| HU-MT-02 sesión, cierre, límites y bloqueo de cuenta sin revelar si existe | `auth.spec.ts` | OK. 5 ingresos/min y 3 registros/min por IP; `X-Forwarded-For` no los saltea; 10 fallos bloquean 15 min; un solo aviso por bloqueo |
| Decisión K: `suspendida` solo lectura; vencida y prueba con fecha pasada no bloquean | `solo-lectura.spec.ts` | OK. 20 mutaciones del dueño y 2 del profesional dan 403 `READ_ONLY` (también con cuerpo inválido), los GET dan 200, la vista previa sigue, alta de otro negocio y cambio de activo siguen. Ver OBS-2 |
| RNF-SEG-01 autorización por rol y negocio | `flujo-dueno` 16, `multi-negocio` | OK |
| RNF-SEG-06 XSS | `exploratorio` 1 | OK: HTML escapado en el email de invitación; el JSON devuelve el texto tal cual |
| RNF-SEG-07 archivos | `flujo-dueno` 8-9 | OK (tipo por bytes, tamaño, renombrado, WebP; `/media` rechaza recorridos de directorio) |
| RNF-SEG-08 CSRF | `flujo-dueno` 2, `cabeceras` 4 | OK: sin Origin o con Origin ajeno 403; una página de otro origen no puede leer la API |
| RNF-SEG-11 errores sin revelar existencia | `auth.spec.ts`, `multi-negocio` | OK |
| RNF-SEG-12 contraseñas filtradas con doble | `auth.spec.ts` | OK: filtrada 400 `PASSWORD_COMPROMISED`; servicio caído acepta y deja aviso; solo salen 5 caracteres del hash. La consulta real a haveIBeenPwned no se probó (sin red) |
| RNF-SEG-13 retención de IP y user-agent a 30 días | `retencion.spec.ts` | OK: sesiones vencidas borradas; las de más de 30 días sin IP ni user-agent; las recientes intactas; sin Bearer correcto 401 |
| SEG-E2-04 cabeceras en el navegador real | `cabeceras.spec.ts` | OK: 16 recursos de `/` (documento, estilos, scripts, fuentes), el 404, la API y `/media` traen las 5 cabeceras; ninguna trae `X-Powered-By`; el navegador bloquea el marco (`X-Frame-Options`) |
| SEG-E2-01 / 02 (registro y límites) corregidos | `auth.spec.ts` | Confirmado corregido |

## Defectos
### QA-E45-01 - Un carácter NUL (`\u0000`) en un texto da 500 - Media - Dueño: Backend
- Dónde: `POST /api/v1/panel/services` (nombre y descripción), `POST /api/v1/panel/professionals` (`displayName`), `PATCH /api/v1/panel/business` (nombre, descripción, dirección), `POST /api/v1/panel/time-off` (`reason`).
- Pasos: 1) iniciar sesión como dueño con negocio activo; 2) `fetch("/api/v1/panel/services", {method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify({name:"a\u0000b", durationMin:15, priceCents:1})})`.
- Esperado (RNF-SEG-06 validación de entradas, HU-SRV-01 "se marca el campo y no se guarda"): 400 `VALIDATION_ERROR`. Obtenido: 500; el log del servidor muestra `[api] error no previsto | postgres 22021` (Postgres rechaza el byte 0).
- Evidencia: prueba `QA-E45-01` en `tests/e2e/defectos.spec.ts`; `etapa-4-5-qa-e2e.txt` (OBS: los 7 endpoints dan 500; el registro da 422, que está bien). Dato inválido de un usuario produce un 500: ensucia los logs y esconde errores reales; no filtra información (la respuesta es genérica).
- Sugerencia: rechazar `\u0000` en los esquemas de texto de `src/contracts/common.ts`.

### QA-E45-02 - Pedir el reseteo sin `redirectTo` responde 200 y el enlace del email no funciona - Baja - Dueño: Backend
- Dónde: `POST /api/auth/request-password-reset` (contrato §1: "requiere `redirectTo`").
- Pasos: 1) `POST` con `{ email }` de una cuenta real y sin `redirectTo`; 2) abrir el enlace del email.
- Esperado: 400 por falta de `redirectTo`, o un enlace que lleve a la pantalla de reseteo. Obtenido: 200 y un enlace `/api/auth/reset-password/<token>?callbackURL=` que responde 302 a `/api/auth/error?error=INVALID_TOKEN`.
- Evidencia: prueba `QA-E45-02` en `tests/e2e/defectos.spec.ts`. Mientras Frontend mande siempre `redirectTo` no se ve, pero la API deja pedir enlaces rotos. Sugerencia: exigirlo o usar `/ingresar/restablecer` por defecto.

## Observaciones (no son defectos)
- OBS-1: la matriz 2.1 de la spec dice que el profesional edita "horarios y bloqueos" (P) y el contrato §4 deja `PUT .../schedule` solo para el dueño. El profesional solo bloquea su agenda (probado). Hay que decidir cuál rige (Líder/PO).
- OBS-2: la decisión K solo cubre `suspendida`. Una suscripción `cancelada` permite mutar (200) y `vencida` también (por diseño). Confirmar que es lo querido.
- OBS-3: la API acepta un JSON con `Content-Type: text/plain` (201). Lo protegen el Origin obligatorio y las cookies SameSite=Lax; no hay explotación, pero conviene exigir `application/json`.
- OBS-4: teléfonos. Los formatos de HU-NEG-03 se normalizan bien. `+54 11 4555-1234` (fijo de CABA con +54 y sin 9) se guarda como `+5491145551234`: se le agrega el 9 de móvil a un fijo. Si el negocio carga fijos, el número queda mal; consultar al PO. `0351 4555-1234` se rechaza (el número tiene 11 dígitos: está bien).
- OBS-5: en local, quien llama puede rotar `x-real-ip` y salir del límite por IP (por diseño: es la IP confiable; en producción la fija el proveedor, ya registrado como reserva de Seguridad). `X-Forwarded-For` no se tiene en cuenta. Sin ese encabezado el servidor avisa y usa un solo contador compartido.
- OBS-6: las respuestas de `/` traen `Strict-Transport-Security: max-age=63072000; includeSubDomains` aun sobre http en local (modo producción). Inofensivo.
- OBS-7: largos de texto: rigen el contrato y la base (D-32) sobre la spec (negocio 80, descripción 500, servicio 300). Sin cambios.
- OBS-8: un JPEG con firma válida y cuerpo corrupto da 415, no 500 (bien). Tras aceptar una invitación el negocio queda activo en la sesión del invitado.

## Preexistente / fuera del alcance
Nada nuevo. Siguen las reservas de Seguridad (SEG-E45-12, encabezado de IP del proveedor) y lo diferido a etapas posteriores (CSP completa, `/invitacion/{token}` y `/ingresar/restablecer`, que son pantallas de Frontend).

## Qué no se probó
Consulta real a haveIBeenPwned; Firefox y WebKit; rendimiento y carga; pantallas (no existen); disponibilidad y reservas; flujo 2FA; cron programado (solo el endpoint); `HSTS` real sobre HTTPS; roles de base en profundidad (los cubren los 284 tests de `test:db`).

## Cómo reproducir
```
npm ci
npm run db:up && npm run db:test:up
docker exec beni-wt-db-1 psql -U beni -d postgres -c "CREATE DATABASE beni_qa OWNER beni_owner"
DATABASE_URL_OWNER=postgres://beni_owner:beni_owner_dev_only@localhost:5433/beni_qa npm run db:migrate
npm run lint && npm run typecheck && npm test && npm run test:db
npm run test:e2e        # compila y sirve en 127.0.0.1:3130; 2 pruebas de defectos.spec.ts fallan hasta corregir QA-E45-01/02
```
(`COMPOSE_PROJECT_NAME=beni-wt` en `.env` del worktree.)

## Re-test 2026-12-26

Código probado: `0c36f06` (correcciones de Backend `158fd41..47af789`). Evidencia: `docs/evidencia/etapa-4-5-qa-retest.txt`.

### Veredicto final por alcance: APROBADO
QA-E45-01 y QA-E45-02 quedan cerrados; OBS-1, OBS-3, OBS-4 y D-42 verificados. Sin defectos nuevos y con la regresión en verde. Este veredicto reemplaza al "Aprobado con reservas" de arriba. No evalúa las reservas de Seguridad ni las preguntas abiertas del Director.

### Ejecución
| Suite | Resultado |
|---|---|
| `npm ci`, `lint`, `typecheck` | OK |
| `npm test` | 130/130 |
| `npm run test:db` | 332/332 |
| `npm run test:e2e` (puerto 3130) | 96 OK, 0 fallas, 108 omitidas a propósito (escritorio 68 OK; Pixel 7 14 OK y 54 omitidas; iPhone 13 emulado 14 OK y 54 omitidas). Sin "error no previsto" en el log. El build lo hace la propia corrida |
| Migraciones 0000-0006 sobre base vacía (`beni_qa`), más seed x2 | OK, 7 aplicadas; seed idempotente |
| `db:migrate` sobre la base de desarrollo (`beni`), con datos | OK, sin cambios: ya tenía la 0006; 5 negocios, 2 clientes y 5 usuarios antes y después |
| 0006 sobre una base en 0005 con copia de los datos de dev y 2 clientes ficticios | OK: 4 clientes conservados, `phone_key` correcto en fijo y celular |
| 0006 con la misma ficha con y sin 9 | Corta con el mensaje en español; quedan las 2 fichas, 6 migraciones y sin columna `phone_key` |

### Casos re-testeados (Chromium, `tests/e2e/retest-etapa-4-5.spec.ts`)
La contraprueba corre el mismo archivo, sin modo serial, contra el código anterior a las correcciones (`6f1a150`).

| Caso | Resultado ahora | Contra el código anterior |
|---|---|---|
| NUL, SOH, DEL, NEL y ESC en los textos de negocio, servicio, profesional, bloqueo, invitación, consultas y auth; salto de línea en campos de una línea: 400 y nada guardado | OK | Falla |
| `%00` en ids y rutas, sustituto suelto: nunca 500 | OK | Pasa (resguardo) |
| Saltos de línea, tabulación y CRLF en las descripciones | OK | Pasa (resguardo) |
| Reseteo sin `redirectTo` y con `""`: enlace a `/ingresar/restablecer`, token utilizable y login con la clave nueva | OK | Falla |
| 7 `redirectTo` ajenos: 403 y sin email | OK | Pasa (ya lo rechazaba Better Auth) |
| Profesional: su horario GET/PUT 200 (inválido 400); el de otro 403; otro negocio e id inexistente 404; sin cambios en los ajenos | OK | Falla |
| CA-TEL-01..06 en `phone` y `whatsapp` (CA-TEL-02 fijo solo en `phone`; CA-TEL-05 400 sin guardar) | OK | Falla |
| CA-TEL-09/11: `whatsapp` rechaza fijo con el mensaje exacto (alta y PATCH); `phone` lo acepta | OK | Falla |
| `text/plain`, urlencoded, multipart y sin tipo en 14 mutaciones JSON: 415 y nada cambia; subidas sin multipart 415; multipart 200; `charset` y mayúsculas aceptados | OK | Falla |
| `suspended` en `me` (dueño, profesional, ajeno) y `BusinessDto`: true solo en `suspendida`; profesional suspendido PUT 403 `READ_ONLY` y GET 200 | OK | Falla |
| Regresión: flujo completo del dueño (16 pruebas), auth, multi-negocio, solo lectura, retención, cabeceras | OK | - |

CA-TEL-07/08 (unificación de clientes) no tienen ruta todavía: se cubren con `tests/integration/clientes.test.ts` dentro de `test:db`.

### Cambios en las pruebas de QA
- `flujo-dueno.spec.ts`: `memberships` incluye `suspended: false` (D-42). La comprobación "el profesional no edita horarios" quedó obsoleta por D-41: ahora edita el suyo (y se restaura) y el ajeno da 403 sin cambiar.
- `defectos.spec.ts` y `auth.spec.ts`: solo se actualizaron títulos que describían el comportamiento viejo.
- Nuevo: `retest-etapa-4-5.spec.ts`.

### Observaciones nuevas (no son defectos)
- OBS-9 (Líder/PO): el texto de los criterios CA-TEL-01..11 no está en el repo; D-38 los resume y CA-TEL-10 no aparece en ninguna prueba ni documento, así que no se pudo verificar como tal.

### Qué no se probó
Lo mismo que en la pasada anterior (haveIBeenPwned real, Firefox y WebKit, rendimiento, pantallas, reservas, 2FA, HTTPS real). La regresión en los perfiles móviles cubre solo `base`, `marca` y `cabeceras`.
