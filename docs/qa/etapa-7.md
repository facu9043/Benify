# QA etapa 7 (emails y gestión por link) y decisiones DIR-01 a DIR-04

Fecha: 2026-12-26. Worktree `BENi-wt-backend`, rama `etapa-7/gestion` (incluye `etapa-7/decisiones`), código de la app en `1589e57` (QA no tocó `src/`, `drizzle/`, `scripts/` ni configs). Build de producción local, Postgres 16 en Docker (`beni-wt`, bases `beni_qa` y `beni_test`), Chromium en escritorio 1280, Pixel 7 e iPhone 13 emulado. No evalúa las reservas de Seguridad.

## Veredicto por alcance
| Alcance | Veredicto | Motivo |
|---|---|---|
| Etapa 7: emails y link de gestión | **RECHAZADO** | QA-E7-01 (Media): al reprogramar a un horario que cae dentro del plazo de cancelación no se confirma el cambio ni se muestra el link para guardar (contrato §6 y §9 F10). Pasa con los valores por defecto. No hay defectos Bloqueantes ni Altos; el resto de lo probado cumple |
| DIR-01 a DIR-04 | **APROBADO** | Sin defectos |

## Ejecución
| Suite | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck` | OK (también con las pruebas nuevas) |
| `npm test` | 260/260 |
| `npm run test:db` | 443/443. Encolado y envío: reservar 211 ms, reprogramar 355 ms, cancelar 332 ms (una corrida, en esta PC) |
| E2E de Frontend (servidor propio en 3131) | 50 OK, 6 omitidas |
| `npm run test:e2e` con los tres ajustes, sin las pruebas nuevas | 223 OK, 123 omitidas, 1 falla, 4 sin ejecutar (la carrera de "Pruebas ajustadas") |
| `npm run test:e2e` final, completa | 266 OK, 123 omitidas, **4 fallan**: 3 son QA-E7-01 (una por perfil) y 1 fue un `EPERM` de mi prueba EML-06 en iPhone |

Sobre la cuarta falla: en Windows no se pudo renombrar la carpeta `.data/outbox` justo después de borrar el archivo que la reemplazaba. Corregí la prueba (reintenta el renombrado), restauré la carpeta y la repetí 3 veces por perfil: 9/9. No volví a correr la suite completa después de ese arreglo.

Evidencia: `docs/evidencia/etapa-7-qa-suites.txt`, `etapa-7-qa-defecto-01.txt` y `etapa-7-qa-reprogramado-dentro-del-plazo-{escritorio,movil-pixel,movil-iphone}.png`.

## Defectos

### QA-E7-01 · Reprogramar a un horario dentro del plazo de cancelación no confirma el cambio · Media · Frontend
- Dónde: `/gestion/[token]`, `src/app/gestion/[token]/gestion.tsx`.
- Pasos:
  1. Negocio con límite de cancelación de 12 h y anticipación mínima menor (por defecto: 12 h y 2 h).
  2. Reservar sin email un turno para dentro de más de 30 h.
  3. Abrir el link, "Cambiar día u hora", elegir un horario de hoy a menos de 12 h y confirmar.
- Esperado (contrato `etapa-7.md` §6, estado "reprogramado"; §9 F10: "si no hay email o no se envió, lo muestra para copiar"): "Nuevo horario: …" y, sin email, "Guardá este link para volver a tu turno" con "Copiar link".
- Obtenido: el `POST /reschedule` responde 200 y el turno cambia, pero la pantalla muestra "Tu turno es hoy a las HH:MM" y "Ya no se puede cambiar desde acá … Para cancelar, comunicate con el negocio". No dice que el cambio se hizo ni ofrece el link. La dirección del navegador sí queda con el link nuevo.
- Causa probable (por el código): `reason === "deadline_passed"` se evalúa antes que `hecho.tipo === "reprogramado"`.
- Prueba: `qa-etapa-7.spec.ts`, "GES-03: reprogramar a un horario dentro del plazo de cancelación…". Queda en rojo hasta la corrección.

## Cobertura por criterio
Pruebas en `tests/e2e/qa-etapa-7.spec.ts`, en los tres perfiles. "OK" significa que pasó en los tres, con la salvedad de EML-06 explicada arriba.

| Criterio | Caso probado | Resultado |
|---|---|---|
| HU-EML-01 | Negocio, servicio, profesional, fecha y hora argentina, duración, precio, dirección, teléfono formateado, link, límite; texto y HTML; remitente y "responder a" | OK |
| HU-EML-02 | Se agenda a X horas; no se agenda si falta menos, si está apagado o si no hay email; sale por `POST /api/cron/notifications` (401 con otro secreto); dos corridas a la vez mandan uno; apagado después queda `recordatorio_desactivado` | OK. `npm run cron:local` responde 200 (sin filas pendientes en esa llamada) |
| HU-EML-03 | "Cancelaste tu turno", datos, link `/{slug}` que abre | OK |
| HU-EML-04 | Fecha anterior y nueva, link nuevo que abre | OK |
| HU-EML-05 | Nueva, cancelación y reprogramación, al contacto del negocio y al profesional: cliente, teléfono, servicio, fecha, tipo; sin link de gestión | OK |
| Comunes | Sin datos de otro cliente en ninguno de los 7 tipos; sin email no hay correos al cliente; logo absoluto que responde 200; color con contraste; emoji, apóstrofo y marcado escapados (CL-19) | OK |
| Idempotencia | Cancelar tres veces (doble clic y dos pedidos simultáneos): un email por destinatario. Recordatorio viejo anulado al reprogramar y al cancelar | OK |
| HU-EML-06, CL-10 | Bandeja bloqueada: la reserva responde 201 con `emailSent: false`; esperas de 1, 5 y 30 min; al cuarto intento `fallido`; `last_error` sin emails ni links; los links de intentos fallidos se revocan; cancelar sigue respondiendo 200; al volver la bandeja, el pendiente sale | OK, salvo "visible para el dueño" (ver OBS-2) |
| HU-GES-01 | El link muestra solo ese turno; sin teléfono, email ni id; inexistente, mal formado y vencido dan el mismo 404 | OK |
| HU-GES-02, P8, P10 | Dentro de plazo con confirmación y motivo; el hueco se libera; fuera de plazo sin botones, con WhatsApp, y 409; motivo de 201 caracteres da 400 | OK |
| HU-GES-03 | Hueco libre; ocupado (409 y el original intacto, sin emails); "cualquiera" toma al profesional libre; otro profesional 422; pasado 422; mismo horario sin emails; doble clic un solo pedido; sin conexión conserva la elección y reintenta | **Falla QA-E7-01**; el resto OK |
| HU-GES-04, P27, CL-11 | Vence a fin del turno + 7 días; realizado de solo lectura (`asistio` y `no_vino` salen como `realizado`) | OK |
| D-55, H, K | Suspendido y pausado: cancela, no reprograma, sin mencionar deuda | OK |
| Cancelado por el negocio | Pantalla y 409 (estado puesto en la base; el panel es de la etapa 8) | OK |
| CL-09 | Confirmación: link destacado sin email, discreto con email | OK |
| Teclado y axe | Reprogramar y cancelar completos solo con teclado, con foco visible; axe sin violaciones serias en confirmación, turno, reprogramar, reprogramado, cancelar, cancelado, fuera de plazo, suspendido, pausado, realizado, no válido, cancelado por el negocio, sin conexión, alta bloqueada y bloqueos | OK |
| Celular | Objetivos de 44 px y sin scroll horizontal en las pantallas anteriores; 360 px; atrás y adelante; navegador en Tokio ve hora argentina | OK |
| DIR-01 | Alta y "Crear otro negocio" bloqueados; POST 403 `OWNER_SUSPENDED` sin crear; el profesional del negocio no queda bloqueado | OK |
| DIR-02 | El profesional borra solo los suyos; dueño, general y viejo con `created_by` null dan 403 y "Lo cargó el negocio"; el dueño borra todos | OK |
| DIR-03, CA-TEL-12 | `+1`, `+34`, `0034`, `+598`, `+55`, `00 1` en reserva, alta, teléfono y WhatsApp: 422 y nada guardado; `+54` y `0054` se aceptan | OK (ver OBS-1) |
| DIR-04 | Los 6 rubros en página pública y gestión | OK |

## Pruebas ajustadas
- `flujo-dueno.spec.ts`: `me` incluye `canCreateBusiness`.
- `solo-lectura.spec.ts`: el dueño suspendido recibe 403 `OWNER_SUSPENDED` (DIR-01) y vuelve a poder crear al levantar la suspensión. Antes esperaba 201.
- `qa-etapa-6.spec.ts`: la limpieza borra `manage_token` y `appointment_change` antes que los turnos.
- `frontend/gestion.spec.ts`: tenía una carrera. Elegía la hora antes de que cambiara la lista del día: falló 1 vez al hacer clic en "14:00", que era de la lista de hoy y no del día elegido. Repetida sola, pasó 15/15. Ahora espera el primer horario del día nuevo (08:00). No se quitó ninguna aserción.

## Observaciones (no cambian el veredicto)
- OBS-1 (Baja): `(+34) 600 000 000` se rechaza con 400 y el mensaje genérico de formato, no con "Por ahora solo aceptamos teléfonos de Argentina". CA-TEL-12 habla de números que empiezan con `+`.
- OBS-2: HU-EML-06 pide que un email `fallido` se vea como "no enviado" en el detalle del turno. Ese detalle todavía no existe (etapa 8). El estado queda guardado. Conviene que el Líder lo anote para la etapa 8.

## Lo que ya existía
- 4 vulnerabilidades moderadas de `npm audit`: analizadas por Seguridad y aceptadas en D-59.
- QA-E6-03 (teléfono sin formato en el email): corregido, ahora sale formateado.
- No volví a probar QA-E6-02 (color en caché) ni QA-G-04 (aviso de Next en desarrollo).

## Qué no se probó
- Envío por un proveedor real y cómo se ven los emails en clientes de correo (en especial el logo WebP).
- Safari/WebKit y celulares físicos: el perfil iPhone corre sobre Chromium.
- Topes de 10 emails por destinatario y por turno, y los límites por link y por IP: solo en `test:db`, no en navegador.
- Rendimiento y Lighthouse de `/gestion`: no se midió.
- El log del servidor no muestra tokens (0 coincidencias), pero `next start` no registra pedidos; los logs del hosting quedan para antes de desplegar (I15).
- Programador del cron en producción (D-53).

## Cómo reproducir
En el worktree, con `npm ci` hecho:
1. `docker compose --profile test up -d --wait db db-test`
2. Crear `beni_qa` (dueño `beni_owner`) si no existe; `DATABASE_URL_OWNER=…/beni_qa npm run db:migrate` y `npm run db:seed` con `DATABASE_URL=…/beni_qa`.
3. `npm run lint`, `npm run typecheck`, `npm test`, `TEST_DATABASE_URL=…5434/beni_test npm run test:db`
4. `npm run test:e2e` (levanta la app en 3130).
5. Frontend: `FE_BASE_URL=<app levantada> E2E_DATABASE_URL=…/beni_qa npx playwright test -c playwright.frontend.config.ts`, con el `CRON_SECRET` de esa app.

`qa-etapa-7.spec.ts` renombra un momento `.data/outbox` para provocar la falla de envío: no correrlo en paralelo con otra app que use esa carpeta.

## Riesgos
- Las E2E dependen de la hora: varias eligen "el primer horario disponible".
- Antes de la corrección de QA-E7-01, un cliente sin email que cierre esa pestaña solo conserva el link si tiene el anterior o el historial del navegador. El link usado para reprogramar sigue valiendo (D-58).

## Re-test 2026-12-26
Código de la app en `b173ce3` (HEAD `cd483c6`), sin cambios de QA en `src/`. Base propia `beni_qa_r7`, Chromium en escritorio 1280, Pixel 7 e iPhone 13 emulado (375 px en la suite de Frontend). Esta sección reemplaza el veredicto de arriba.

### Veredicto final por alcance
| Alcance | Veredicto | Motivo |
|---|---|---|
| Etapa 7: emails y link de gestión | **APROBADO** | QA-E7-01 cerrado y regresión completa en verde. Sin defectos Bloqueantes, Altos ni Medios abiertos. OBS-1 (Baja) y OBS-2 (etapa 8) siguen como observaciones. No evalúa las reservas de Seguridad |
| DIR-01 a DIR-04 | **APROBADO** | Regresión en verde |

### Ejecución
| Suite | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck` | OK |
| `npm test` | 260/260 |
| `npm run test:db` | 443/443 |
| `npm run test:e2e` completa, corrida 1 | 273 OK, 123 omitidas, 3 fallas de mi prueba nueva "con email" (un filtro mal armado, no de la app) |
| `npm run test:e2e` completa, corrida 2 | **276 OK**, 123 omitidas, 0 fallas. Incluye EML-06 en los tres perfiles |
| E2E de Frontend (servidor propio en 3131) | 52 OK, 6 omitidas |

### QA-E7-01: CERRADO
Pasos originales (límite 12 h, reservar a más de 30 h, pasar a un horario de hoy a menos de 12 h), en navegador y en los tres perfiles:
- Sin email: el `POST /reschedule` responde 200 con `deadline_passed`; se ve "Nuevo horario: …", "Guardá este link para volver a tu turno" con el link nuevo (igual a la dirección) y "Copiar link"; no dice "Ya no se puede cambiar desde acá". axe, sin scroll horizontal y objetivos de 44 px en celular: OK. Con "Ver mi turno", al recargar y con el link anterior se ve el estado fuera de plazo, sin botones de cambiar ni cancelar.
- Con email (también con doble clic): "Nuevo horario: …" y "Te mandamos un email con el link nuevo.", sin la caja del link; sale un solo email de cambio y su link abre el turno.

Regresión en celular emulado de los demás estados (turno, reprogramar, reprogramado fuera del plazo, cancelar, cancelado, fuera de plazo, suspendido, pausado, realizado, no válido, cancelado por el negocio, sin conexión, 409): en verde dentro de las dos suites.

Pruebas: en `qa-etapa-7.spec.ts` amplié la de QA-E7-01 (sin quitar aserciones) y sumé la variante con email. Las capturas nuevas solo se escriben con `CAPTURAS=1`. La variante con email no se ejecutó contra el código anterior a la corrección; la de sin email sí falló con él (evidencia original).

Evidencia: `docs/evidencia/etapa-7-qa-retest.txt` y `etapa-7-qa-retest-dentro-del-plazo[-con-email]-{escritorio,movil-pixel,movil-iphone}.png`. Las capturas del defecto no se tocaron.

No se probó de nuevo lo que ya figura en "Qué no se probó" (proveedor real de email, WebKit y celulares físicos, rendimiento de `/gestion`, cron en producción).
