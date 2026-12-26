# QA etapa 6 (página pública y reserva) y pantallas de las etapas 4–5

Fecha: 2026-12-26. Checkout principal, rama `etapa-6/frontend`, código de la app en `405acef` (QA no tocó `src/`, `drizzle/`, `scripts/` ni configs). Entorno: Windows 11, Postgres 16 en Docker (`beni-fe`), build de producción local, Chromium en escritorio 1280, Pixel 7 e iPhone 13 emulado. No evalúa las reservas de Seguridad.

## Veredicto por alcance
| Alcance | Veredicto | Motivo |
|---|---|---|
| Etapa 6: página pública y reserva | **RECHAZADO** | QA-E6-01: el texto de error no llega al contraste WCAG AA (spec §4.3) y axe marca una violación seria en el paso "Tus datos". No hay defectos Bloqueantes ni Altos; el resto de lo probado cumple |
| Pantallas de las etapas 4–5 (regresión, celular) | **APROBADO** | Sin defectos en el build de producción |

La validación de la guía del Director se informa aparte: **no pasa tal cual está escrita** (QA-G-01 a 03).

## Ejecución
| Suite | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck` | OK (también con las pruebas nuevas) |
| `npm test` | 238/238 |
| `npm run test:db` (db-test en 5436) | 393/393 |
| E2E de Frontend (servidor en 3131) | 28 OK, 6 omitidas |
| `npm run test:e2e` antes de sumar pruebas de QA (3130) | 135 OK, 120 omitidas |
| `npm run test:e2e` final, con `qa-etapa-6.spec.ts` | 186 OK, 123 omitidas, **6 fallan**: 2 pruebas × 3 perfiles (QA-E6-01 y QA-E6-02) |

Evidencia: `docs/evidencia/etapa-6-qa-suites.txt`, `-mediciones.txt`, `-guia.txt`, `-error-contraste.png`, `-dev-aviso-next.png`.

## Defectos

### QA-E6-01 · Texto de error con contraste 4,37:1 sobre el fondo gris · Media · Frontend
- Dónde: `/[slug]/reservar`, paso "Tus datos" (`.msj-error`, `--color-ember: #e7000b` en `src/app/globals.css`).
- Pasos: 1) abrir `/demo-barberia`; 2) "Reservar este horario"; 3) "Confirmar turno" sin completar nada.
- Esperado (spec §4.3, "texto normal >= 4,5:1"): contraste 4,5:1 o más.
- Obtenido: `#e7000b` sobre `#f5f5f5` = 4,37:1 en 14 px. axe `color-contrast`, impacto serio, en escritorio y celular.
- Prueba: "409 conserva todo lo escrito; validación junto al campo…" (falla por la aserción de axe; el resto del recorrido pasa).
- Nota: en tarjetas blancas (ingreso, registro, panel) axe no marca nada. El rojo está fijado en `DESIGN.md`: si se cambia el tono, es un cambio visible y lo decide el Director.

### QA-E6-02 · La página pública muestra el color anterior hasta un minuto después de guardar · Baja · Frontend (con Backend)
- Pasos: 1) abrir la página pública del negocio; 2) en el panel, guardar otro color; 3) recargar la página.
- Esperado (HU-COL-02: "la página pública usa el nuevo color en la siguiente carga").
- Obtenido: sigue el color anterior a +1, +20 y +45 s; el nuevo aparece a +65 s. Por el código, lo mismo vale para nombre, servicios, precios y pausa (no lo medí uno por uno); la reserva sí se valida al momento (423, 409, 422).
- Causa: `src/app/[slug]/datos.ts` cachea 60 s (`expire` 300) y nada invalida la caché al guardar.
- Conflicto a resolver por el Líder: el contrato `etapa-6.md` §2 permite cachear `GET /public/{slug}` 60 s. Si se acepta, hay que ajustar el criterio con el PO y esta prueba.

### QA-E6-03 · El email de confirmación muestra el teléfono sin formato · Baja · Backend
- Esperado: un teléfono legible, como en la página (`11 4555-1234`). Obtenido: `Teléfono del negocio: +541145551234`.
- Evidencia: `src/server/services/booking.ts` pasa `business.phone` sin formatear a la plantilla; lo comprueba la prueba "'cualquiera' asigna al menos cargado…". Es cosmético y no hace fallar la suite.

## Validación de `docs/PROBAR-EN-TU-PC.md`
`npm ci`, `db:up`, `db:migrate`, `db:seed`, `npm run dev` (PowerShell, puerto 3100) y `db:down`: **todos terminan con código 0**. En el navegador: las 3 demos, `/no-existe` (404), reserva como cliente, registro, verificación, ingreso, alta, servicio, horario, color, página propia y reserva funcionan, **tomando el link de la línea `"text"`**. Se usó la base de desarrollo existente (no una vacía). En lugar de `Ctrl + C` terminé el proceso por PID. Bloqueos y equipo: solo comprobé que abren.

| ID | Paso de la guía | Qué pasa | Corrección propuesta | Severidad / dueño |
|---|---|---|---|---|
| QA-G-01 | "Antes de empezar" 3: la rama debe ser `integracion/v1` | Muestra `etapa-6/frontend`. `integracion/v1` (`24732e2`) está 26 commits atrás, sin las pantallas de la etapa 6, y está ocupada por el worktree `BENi-wt-backend`, así que no se puede cambiar a ella en esta carpeta | El Líder mergea y decide la rama, y la guía nombra esa (hoy: `etapa-6/frontend`) | Media / Líder |
| QA-G-02 | Dueño 2: "copiá el link que empieza con `http://127.0.0.1:3100/`" | El archivo tiene dos. El primero (línea `"html"`) trae `&amp;`: al pegarlo aparece `{"status":true,"user":null}` en vez de "Tu email quedó confirmado". No comprobé el ingreso con esa cuenta | "En la línea que dice `"text"`, copiá desde `http://` hasta antes de las comillas" | Media / Líder |
| QA-G-03 | "Probalo también desde el celular" | `npm run dev` escucha solo en 127.0.0.1: desde la IP de la red la conexión se rechaza | Quitar "desde el celular"; dejar el navegador angosto (F12) | Baja / Líder |
| QA-G-04 | Panel con `npm run dev` | Aparece un aviso naranja "N · 1 Insight" sobre el pie del menú (errores de desarrollo "Could not validate… instant navigation" en las rutas del panel). En producción no existe | Frontend: resolver el aviso (`export const instant = false` u ocultar el indicador); mientras, aclararlo en la guía | Baja / Frontend |

Extras menores para la guía: `db:migrate` imprime dos bloques `NOTICE` que parecen errores y no lo son; `npm ci` avisa 4 vulnerabilidades moderadas.

## Casos probados
Pruebas en `tests/e2e/qa-etapa-6.spec.ts` (tres perfiles salvo donde se indica).

| Caso (criterio) | Resultado |
|---|---|
| Color de las 3 demos, amarillo incluido; texto del botón >= 4,5:1; color de acento >= 3:1 sobre blanco y canvas (HU-COL-01) | OK |
| Precios `$ 12.500,50` y "Consultar" (HU-SRV-01, P18) | OK |
| WhatsApp solo para celulares; cliente con fijo reserva y no recibe botón (CA-TEL-10) | OK en página y confirmación |
| Próximo lugar libre sin ícono de radio, con "hora de Argentina" | OK |
| Reservas cerradas sin mencionar deuda; 423 en disponibilidad y en el alta, suspendiendo solo ese id (decisión K) | OK. El estado "pausado" lo cubre el E2E de Frontend |
| 404 real y sin marca (`/x`, `/x/reservar`, formato inválido, `/package.json`) | OK |
| Mayúsculas en la dirección (CL-16) | OK |
| Sin servicios: estado vacío; 360 px sin scroll horizontal, también con nombre de 60 letras sin espacios (HU-RES-02/04) | OK |
| Grilla de 30 min, anticipación mínima de 2 h, 422 por fuera de ventana y de grilla (HU-DIS-01/04) | OK. El último día de la anticipación máxima (D-46) no se probó de nuevo |
| Días `full` y `closed`, cantidad de lugares, salto al próximo día (decisiones 9 y 10) | OK |
| Cliente en zona horaria de Tokio ve hora argentina (HU-DIS-05) | OK |
| "Cualquiera" asigna al menos cargado y lo muestra (HU-DIS-07) | OK |
| `.ics`: DTSTART, DTEND, SUMMARY, LOCATION | OK |
| Confirmación y aviso al negocio en `.data/outbox`; datos del turno y ficha sin cambios (EML-01/05, D-47) | OK; ver QA-E6-03 |
| Errores junto al campo; 409 y 422 reales conservan lo escrito (HU-DIS-06, CL-02) | OK; contraste: QA-E6-01 |
| Límite de 3 turnos futuros por teléfono | OK |
| Doble clic (1 POST, 1 turno), atrás, recarga, parámetros basura, emoji y apóstrofo | OK |
| 20 POST simultáneos: 1×201 y 19×409; "cualquiera" con 2 profesionales: 2×201 y 18×409; 11.º pedido de una IP: 429 con `Retry-After` (HU-DIS-06, HU-RES-05). Solo escritorio | OK |
| Reserva completa solo con teclado, con foco visible | OK |
| axe en página pública, pasos, 409, 423, límite, día lleno, confirmación, 404, vacío | Sin violaciones serias salvo QA-E6-01 |
| Panel en celular (13 rutas): campos >= 16 px, objetivos >= 44 px, barra inferior de 4, sin desborde, axe | OK |
| Panel: estados de error de servicio nuevo, configuración y edición de servicio | OK |

## Cambios en pruebas existentes
`tests/e2e/flujo-dueno.spec.ts`: el `INSERT` de un turno ahora incluye `client_name = 'Cliente QA'` (obligatorio desde la migración 0007, D-47). No se debilitó ninguna aserción.

## Preexistente / fuera del alcance (no cambia el veredicto)
- `npm ci` informa 4 vulnerabilidades moderadas (Informativa; para Seguridad).
- `.data/outbox` tenía 35 archivos anteriores a esta pasada; no los toqué.
- Siguen abiertas las preguntas del Director y D-46 (anticipación máxima) para el PO.
- El log de `next dev` mostró una vez `[api] error no previsto | Error: aborted` (conexión cortada por el navegador de la prueba al cambiar de pantalla): Informativa, ensucia el log; Backend.

## Qué no se probó
Firefox y WebKit reales; lector de pantalla; celular físico; rendimiento (hay línea base de Frontend, no la repetí) y capacidad; regresión visual por comparación de capturas; fallo del proveedor de email (HU-EML-06); HTTPS; una base totalmente vacía siguiendo la guía; CA-TEL-10 en el panel (la pantalla de clientes dice "Próximamente"); formularios de bloqueos, horarios y equipo en estado de error con axe.

## Cómo reproducir
Con `.env` de `beni-fe` (Postgres en 5435 y db-test en 5436):
```
npm ci && npm run db:up && npm run db:test:up
docker exec beni-fe-db-1 psql -U beni -d postgres -c "CREATE DATABASE beni_qa OWNER beni_owner"
DATABASE_URL_OWNER=postgres://beni_owner:beni_owner_dev_only@localhost:5435/beni_qa npm run db:migrate
DATABASE_URL_OWNER=postgres://beni_owner:beni_owner_dev_only@localhost:5435/beni_qa DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5435/beni_qa npm run db:seed
npm run lint && npm run typecheck && npm test
TEST_DATABASE_URL=postgres://beni:beni_dev_only@localhost:5436/beni_test npm run test:db
E2E_DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5435/beni_qa npm run test:e2e
```
El `db:seed` de `beni_qa` es obligatorio: sin él la suite E2E falla con "No hay un plan activo cargado". E2E de Frontend: levantar `next start` en 3131 contra `beni` (con seed) y correr con `FE_BASE_URL` y `E2E_DATABASE_URL`.

## Riesgos
- La suite de QA queda en rojo (6) hasta corregir o redefinir QA-E6-01 y 02.
- `TEST_DATABASE_URL` de `.env.local` apunta a 5434 y `.env` usa 5436: `npm run test:db` necesita la variable en la línea de comando en este checkout.

## Re-test 2026-12-26

Rama `integracion/v1`, código de la app en `680ab5d` (QA tocó solo `tests/e2e/qa-etapa-6.spec.ts` y `docs/`). Mismo entorno que arriba. Evidencia: `docs/evidencia/etapa-6-qa-retest.txt` y las capturas `etapa-6-qa-retest-*.png`. No evalúa las reservas de Seguridad.

### Veredicto final por alcance
| Alcance | Veredicto | Motivo |
|---|---|---|
| Etapa 6: página pública y reserva | **APROBADO** | QA-E6-01, 02 y 03 cerrados; sin defectos abiertos de QA; suites en verde |
| Pantallas de las etapas 4–5 (regresión) | **APROBADO** | Panel en celular (13 rutas) y errores de formularios en verde |
| Guía `docs/PROBAR-EN-TU-PC.md` | **APROBADO** | Pasa al pie de la letra en `integracion/v1` |

### Ejecución
| Suite | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck` | OK |
| `npm test` | 241/241 |
| `npm run test:db` (5436) | 394/394 |
| `npm run test:e2e` (3130, escritorio y 2 celulares) | 195 OK, 123 omitidas, 0 fallan |
| E2E de Frontend (servidor en 3131) | 28 OK, 6 omitidas |

### Defectos anteriores
| ID | Estado | Comprobación |
|---|---|---|
| QA-E6-01 | Cerrado | Pixel 7 e iPhone 13 emulados: `#e7000b` sobre `#fff`, 4,77:1; axe sin violaciones serias en "Tus datos" con errores; sin scroll horizontal |
| QA-E6-02 | Cerrado | Color y nombre guardados por pantalla se ven en la siguiente carga; precio y pausa por API (prueba nueva). Control: un cambio hecho por SQL sigue cacheado, o sea que la caché está activa |
| QA-E6-03 | Cerrado | Email al cliente `+54 11 4555-1234`; aviso al negocio `+54 9 11 6000-0001` |
| QA-G-01 | Cerrado | `git branch --show-current` muestra `integracion/v1` |
| QA-G-02 | Cerrado | El link copiado de la línea `"text"` confirma el email |
| QA-G-03 | Cerrado | La guía ya no pide un celular real |
| QA-G-04 | Cerrado | Sin aviso de Insights en el panel con `npm run dev` |

### Guía, paso a paso
| Paso | Resultado |
|---|---|
| Rama, `npm ci`, `db:up`, `db:migrate`, `db:seed`, `npm run dev`, `db:down` (PowerShell) | OK, código 0 |
| 3 URLs demo (azul, magenta, amarillo) con una reserva en cada una, más una en vista de celular | OK |
| `/no-existe` | 404 "No encontramos este negocio" |
| Registro con `yo@example.com`, link de la línea `"text"`, ingreso, alta | OK |
| Servicio, horario, bloqueo, equipo, color | OK |
| Página propia con su color y una reserva | OK |

Límites: se usó la base de desarrollo existente (no una vacía) y Docker ya estaba abierto; `Ctrl + C` se reemplazó por terminar mi árbol de procesos por PID; el recorrido fue en Chromium automatizado.

### Cambios en las pruebas
- Revisados los cambios de Backend (`eeac6ae`). `publico.test.ts`: correcto (literal `+54 9 11 4999-0002`). En `qa-etapa-6.spec.ts`, el literal `+54 11 4555-1234` es correcto. La otra aserción calculaba lo esperado con `formatArPhone` y `normalizeArPhone`, el mismo código que se prueba: la cambié por el literal `+54 9 ${telefono}`.
- Nueva: "HU-COL-02: nombre, precio y pausa guardados se ven en la siguiente carga". No la corrí contra el código anterior a la corrección; la de color sí había fallado ahí.

### Observaciones (no cambian el veredicto)
- Informativa, preexistente (D-45): si alguien visita una dirección antes de que exista y el negocio se crea enseguida, sigue dando 404 hasta 10 s (caché negativa de `src/server/slug-cache.ts`). Medido: 404 a los 56 ms del alta, 200 a los 11 s.
- Riesgo para la etapa 9: un cambio de estado hecho fuera de las rutas (p. ej. suspender desde el super-admin) tiene que llamar a `invalidatePublicPage`, o la página tarda hasta que venza la caché.
- Riesgo antes de desplegar (no probado): la invalidación se probó con un solo proceso; con varias instancias hay que comprobarla en el proveedor.
- `db:migrate` sigue imprimiendo dos bloques `NOTICE` que parecen errores; la guía no lo aclara.
- Sigue sin probarse lo listado en "Qué no se probó" (Firefox y WebKit reales, lector de pantalla, celular físico, capacidad, HTTPS).
