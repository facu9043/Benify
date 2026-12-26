# BENi — Auditoría de Seguridad, etapa 7 (emails y gestión por link) y decisiones DIR-01..04

Fecha: 2026-12-26. Auditor: agente de Seguridad. Rama `etapa-7/gestion` (incluye `etapa-7/decisiones`), alcance `git log b6c8dc3..6352751` (37 commits).

Entorno, solo local:
- **App:** `next build` y `next start -p 3120 -H 127.0.0.1`, con `BETTER_AUTH_URL=http://127.0.0.1:3120`, `TRUSTED_IP_HEADER=x-real-ip` y un `CRON_SECRET` aleatorio de la sesión, por variable.
- **Base:** `beni-wt-db-1` (5433), base propia `beni_seg_e7` migrada y con el seed demo. Al terminar se borró entera; tenía solo datos de esta auditoría.
- **Pruebas de Backend:** `beni-wt-db-test-1` (5434), `tests/integration/decisiones.test.ts` y `gestion.test.ts`.
- **Navegador:** Chromium del Playwright del repo, headless.
- **Datos:** turnos en `demo-barberia` con teléfonos `+54 9 11 0000-7xxx/8xxx/9xxx` y emails `seg-e7-*@example.com`, más una cuenta de dueño `seg-e7-dueno-*@example.com` con dos negocios. Las IP de prueba eran 10.x. Todo quedó en `beni_seg_e7`, que se borró. Además se borraron los 121 emails del outbox escritos por esta sesión, todos con fecha posterior a 15:45 UTC.

No se instaló nada.

Evidencia versionada (tokens reemplazados por `<token>`):
- `docs/evidencia/etapa-7-seg-dinamico.txt`: tokens, 404 único y tiempos, honeypot, CSRF, IDOR, B9/F10, límites (IP, link, turno y cadena), DIR-03 en la reserva, inyección en emails, cancelación, carreras, topes de emails y cron.
- `docs/evidencia/etapa-7-seg-navegador-cabeceras.txt`: navegador real en `/gestion`, cabeceras con `next start`, log completo del servidor y contenido de los emails.
- `docs/evidencia/etapa-7-seg-decisiones.txt`: DIR-01 y DIR-03 en ejecución, y salida de las pruebas de integración.
- `docs/evidencia/etapa-7-seg-npm-audit.txt`: `npm audit`, árbol de dependencias y alcanzabilidad.
- `docs/evidencia/etapa-7-seg-scripts.txt`: los scripts usados.

## Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos, altos ni medios. Las reservas son:
- **SEG-E7-01 (Baja):** el link con el que se reprograma sigue sirviendo. Es consecuencia de una decisión aceptada (B9/F10). Hay que confirmarla sabiendo el costo, o acotarla como se propone abajo.
- Antes del primer despliegue:
  - **I15:** el token viaja en la ruta y el hosting registra rutas. Ya figura como pendiente de despliegue.
  - **SEG-E7-03:** largo mínimo de `CRON_SECRET`.
  - **SEG-E7-04:** remitente y `replyTo` al conectar el proveedor real.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 0 | — |
| Baja | 1 | SEG-E7-01 |
| Informativa | 4 | SEG-E7-02, 03, 04, 05 |

### Qué funcionó, verificado en ejecución

**Tokens (D-51)**
- Son de 43 caracteres base64url (32 bytes). En la base queda solo `sha256`: `bytea`, con `CHECK octet_length = 32` y `UNIQUE`.
- Se buscaron 4 tokens emitidos en un `pg_dump --data-only`: 0 apariciones. Las claves de los contadores usan el hash.

**Mismo 404 para todos los links inválidos**
- Probé un token inexistente, uno aleatorio, uno corto, uno largo, uno en mayúsculas, path traversal, inyección SQL, uno revocado y uno vencido.
- Todos dan `404 {"error":{"code":"NOT_FOUND","message":"Este link no es válido."}}`, con un único cuerpo.
- Tiempos: 40 muestras por caso, intercaladas, con medianas de 31,9 a 34,9 ms. Las diferencias (unos 3 ms) cambian de lado entre corridas: es ruido y no sirve para distinguir los casos.
- Con 256 bits de entropía, enumerar no es viable.

**Datos expuestos**
- El GET no devuelve el teléfono, el email ni el id del turno.
- Devuelve el primer nombre y `hasEmail`.

**D-52**
- El reintento idempotente devuelve `manageUrl: null`, sobre el mismo `appointmentId`.

**CSRF**
- En `cancel` y `reschedule`, sin `Origin` o con un `Origin` ajeno: 403.
- Con `text/plain` o `x-www-form-urlencoded`: 415.

**IDOR**
- El token es la única llave y el turno sale de él.
- Un profesional de otro negocio: 422. Campos extra (`appointmentId`, `businessId`, `serviceId`): 400, porque los esquemas son `strictObject`.
- La disponibilidad solo trae horarios, sin datos de otros turnos.

**Límites**

| Límite | Prueba | Resultado |
|---|---|---|
| GET por IP (60/min) | 62 pedidos desde una misma IP | 60 × 404 y 2 × 429, con `Retry-After: 58` |
| Acciones por IP (30/min) | 32 pedidos | 30 × 404 y 2 × 429 |
| Por link (10/h) | 12 pedidos con IP distinta cada uno | 10 × 200 y 2 × 429 |
| Por turno, cadena de links (D-57) | Cada acción usa el link nuevo que devolvió la anterior, con IP distinta | Se corta en la acción 11 del turno, contando las fallidas: 429 con `Retry-After: ~3597` |

**Topes de emails**
- **D-54:** 10 emails al cliente por dirección y negocio en 24 h, sin importar mayúsculas (`SEG-E7-Cliente1@Example.com` cuenta igual). El email 11 queda `cancelado` / `tope_destinatario` y la reserva responde `emailSent: false`.
- **D-57:** 1 aviso de alta + 10 reprogramaciones dan 10 avisos `enviado` y 1 `cancelado` / `tope_turno`.

**Contenido de los emails**
- Nombre, comentario y motivo con HTML salen escapados en el HTML del aviso al negocio.
- Los emails al cliente llevan solo datos del negocio y del turno, nada escrito por quien reservó, ni siquiera el nombre.
- El link absoluto sale de `BETTER_AUTH_URL`, no de `Host`.
- CR/LF en el nombre: 400. El asunto y el remitente se arman con textos que ya rechazan caracteres de control (D-43).

**Cancelación**
- Cancelar dos veces devuelve 200 sin emails nuevos.
- 6 cancelaciones simultáneas dan 6 × 200 y exactamente 1 email `cancelacion` y 1 aviso.
- Después, el link queda de solo lectura (`reason: cancelled`). Reprogramar o pedir disponibilidad da 409.

**Carreras**
- **Reprogramar contra una reserva al mismo hueco y profesional:** 24 rondas, con la reserva lanzada de 0 a 370 ms después.
  - En las 24 hubo exactamente un ganador: 13 veces la reserva y 11 la reprogramación.
  - El perdedor recibe `409 SLOT_TAKEN` y el turno original queda intacto.
  - Al final había 0 turnos solapados.
- **Cancelar con un link y reprogramar con otro, a la vez:** 5 de 5 terminan en un estado coherente (`cancelado_por_cliente`, y la reprogramación da 409).

**Cron**
- Sin cabecera, con un secreto incorrecto o sin `Bearer`: 401. Con el secreto: 200. `GET`: 405.
- Sin `CRON_SECRET` falla cerrado (código).

**Cabeceras de `/gestion/{token}` con `next start`**
- `Referrer-Policy: no-referrer`, `Cache-Control: no-store` y `X-Robots-Tag: noindex`, además de las generales.
- La página tiene `<meta name="referrer" content="no-referrer">` y `robots noindex, nofollow`.
- El HTML es la cáscara prerenderizada y no contiene el token. En `.next` no quedó ningún archivo por token.

**Navegador real (Playwright, Chromium)**
- Todos los pedidos fueron a `127.0.0.1:3120`: ningún recurso de terceros. La fuente se sirve desde la propia app.
- 0 pedidos con `Referer` que contenga `/gestion/`. Al ir del link a `/{slug}`, `Referer` vacío.
- Después de reprogramar, la URL pasa al `manageUrl` nuevo (`replaceState`). Sin email, se muestra el link para copiar.
- No quedan tokens en `localStorage` ni en `sessionStorage`, y la página no deja cookies.
- La confirmación de la reserva guarda `manageUrl` en el estado de React, no en la URL.

**Logs**
- Log completo de `next start` en toda la sesión: 0 tokens, 0 emails y 0 rutas `/gestion/` o `/api/v1/manage/`.
- `redact()` cubre esas rutas, y `next.config.ts` las excluye de `logging.incomingRequests`.

### Decisiones del Director
- **DIR-01:** confirmado en ejecución.
  - Con el negocio en prueba: `canCreateBusiness: true` y el alta da 201.
  - Después del `UPDATE subscription ... 'suspendida'` (solo ese id): `canCreateBusiness: false` y `403 OWNER_SUSPENDED`. Pasa lo mismo con un cuerpo que además es inválido: la regla se evalúa antes de validar.
  - La regla vive en un solo lugar (`canCreateBusiness`) y no hay forma de borrar la membresía ni el negocio para saltearla. Abrir otra cuenta con otro email sí la saltea; es inherente a la regla por usuario.
  - La pantalla no la verifiqué yo: está en la evidencia de Frontend.
- **DIR-02:** revisión de código y la prueba de integración de Backend, que corrí: 11/11 en `decisiones.test.ts`.
  - El profesional no borra bloqueos del dueño ni bloqueos sin autor (403). Borra los suyos (204).
  - El dueño borra todos.
  - `canDelete` y el DELETE usan la misma función (`canDeleteTimeOff`).
  - Los bloqueos de todo el negocio (`professional_id` null) no son borrables por el profesional.
  - El negocio suspendido sigue bloqueado por `requireMembership` (solo lectura).
- **DIR-03:**
  - En la reserva, `+1 202 555 0123` y `0034 600 000 000` dan 422 con "Por ahora solo aceptamos teléfonos de Argentina." y `+54 9 11 …` da 201.
  - En el alta de negocio, `+1 …` da 422.
  - Todos los campos de teléfono pasan por `phoneIssue` / `nullablePhone`. Las pruebas de Backend cubren negocio, WhatsApp y reserva con +1, +34, 0034 y +598.
- **DIR-04:** los íconos son de `lucide-react`, empaquetados en la app. Sin impacto de seguridad: `/gestion` no pide nada a terceros.

## Hallazgos

### SEG-E7-01 — El link con el que se reprograma sigue sirviendo, y con vencimiento extendido (B9/F10)
- **Severidad:** Baja. El impacto se limita a quien ya tiene el link, y la explotación exige acceso al historial o al link reenviado.
- **Estado:** Confirmado.
- **Ubicación:** `src/server/services/manage.ts:266-277`. El token del pedido no se revoca y su `expires_at` pasa a `ends_at` nuevo + 7 días.
- **Descripción:** al reprogramar se revocan los demás links del turno, pero no el usado.
  - Verificado: T1 reprograma, y T1 y T2 dan 200. T2 reprograma: T1 da 404, y T2 (el usado) y T3 dan 200.
  - En la pantalla, `replaceState` cambia la URL visible, pero la URL vieja queda en el historial global del navegador y en el autocompletado. Sigue sirviendo para ver, cancelar o volver a reprogramar hasta la próxima reprogramación desde otro link, o hasta el vencimiento extendido.
  - Por cada reprogramación quedan como máximo 3 links vigentes: el usado, el de la respuesta y el del email. Verificado en la base.
  - El riesgo práctico es un dispositivo compartido o un link reenviado: el cliente cree que "el anterior ya no sirve", y el texto ya no lo promete.
  - Es el costo aceptado de B9 (no dejar sin link a un cliente sin email si se corta la red).
- **Cómo reproducirlo:** reservar, `POST /api/v1/manage/{T1}/reschedule` a otro horario y después `GET /api/v1/manage/{T1}`, que da 200. Evidencia: dinámico §7.
- **Recomendación** (Backend; la decisión es del Líder, o del Director si cambia lo que se le promete al cliente). Opciones:
  - (a) aceptarlo por escrito en D-51;
  - (b) acotarlo sin perder B9: revocar el link usado la primera vez que se use el link nuevo de la respuesta, porque eso prueba que el cliente ya lo tiene. Hasta entonces, el reintento con el viejo sigue funcionando.

  No extender el vencimiento del usado no alcanza (F10 explica por qué).
- **Referencia:** OWASP ASVS V3 (gestión de tokens de sesión y de un solo propósito), CWE-613.

### SEG-E7-02 — El honeypot se distingue de una reserva real
- **Severidad:** Informativa.
- **Estado:** Confirmado.
- **Ubicación:** `src/server/services/booking.ts` (`fakeAppointment`) y `POST /api/v1/public/{slug}/appointments`.
- **Descripción:** el `manageUrl` falso tiene el mismo formato que uno real, pero hay dos señales:
  - `GET` a ese link da 404. Ya estaba aceptado en F14.
  - Repetir el mismo pedido con honeypot devuelve otro `manageUrl` no nulo. Una reserva real repetida devuelve `null` (D-52).

  Un bot atento puede detectar el filtro, como ya decía la etapa 6 (otras señales: el horario sigue libre). No expone datos de nadie.
- **Cómo reproducirlo:** dinámico §4.
- **Recomendación** (Backend): aceptarlo. El honeypot es un filtro barato y la defensa real contra las reservas falsas es la decisión pendiente de SEG-E6-05.
- **Referencia:** OWASP Automated Threats (OAT-019), CWE-204.

### SEG-E7-03 — `CRON_SECRET` sin largo mínimo
- **Severidad:** Informativa.
- **Estado:** Confirmado por código.
- **Ubicación:** `src/server/http/cron.ts` y `src/server/env.ts`.
- **Descripción:** la comparación es correcta (digest y `timingSafeEqual`, y sin secreto falla cerrado), pero un secreto corto (por ejemplo `CRON_SECRET=a`) se acepta. Ahora el cron dispara emails, así que adivinarlo permite forzar corridas de la cola. Los topes y el reclamo con arriendo impiden duplicados.
- **Recomendación** (Backend): en producción, no arrancar si `CRON_SECRET` tiene menos de 32 caracteres, igual que se hace con `TRUSTED_IP_HEADER`.
- **Referencia:** OWASP ASVS V6.4 y V14.1, CWE-521.

### SEG-E7-04 — Remitente y "Responder a" los escribe el dueño (antes de conectar el proveedor)
- **Severidad:** Informativa.
- **Estado:** Potencial. Con el adaptador `outbox` no hay cabeceras reales.
- **Ubicación:** `src/server/services/notification-queue.ts:206,224`. `fromName = "{negocio} por BENi"` y `replyTo = business.contactEmail`.
- **Descripción:** los dos campos son texto del dueño. El email de contacto no está verificado y el nombre del negocio puede imitar a otro (por ejemplo "Soporte BENi").
  - No hay inyección de cabeceras hoy: D-43 rechaza CR/LF.
  - Al pasar a Resend, el nombre visible tiene que ir codificado por la librería, sin armar `"Nombre <dir>"` a mano.
- **Recomendación** (Backend, al integrar el proveedor, junto con SEG-E6-04 y SEG-E45-13): codificar el nombre visible con la API del proveedor y decidir si `contactEmail` se verifica antes de usarlo como `replyTo`.
- **Referencia:** CWE-93 (prevención) y CWE-451.

### SEG-E7-05 — Canal nuevo de texto libre hacia la bandeja del negocio: el motivo de cancelación
- **Severidad:** Informativa.
- **Estado:** Confirmado.
- **Ubicación:** `POST /api/v1/manage/{token}/cancel` (`reason`, hasta 200 caracteres, multilínea) y `businessCancellationEmail`.
- **Descripción:** se suma al comentario de la reserva, que ya existía. Sale escapado en el HTML, pero en la versión de texto va tal cual, y muchos clientes de correo convierten las URL en links. Está acotado por el tope de 10 avisos por turno cada 24 h (D-57).
- **Recomendación:** aceptarlo. Si el Director quiere bajar el riesgo de phishing al negocio, se pueden quitar las URL del motivo y del comentario. Eso es decisión de producto.
- **Referencia:** CWE-451.

## Las 4 vulnerabilidades moderadas de `npm audit` (pedido del Director)
Las cuatro son **una sola causa**: GHSA-67mh-4wv8-2f99 (CVSS 5,3) en `esbuild <= 0.24.2`. El servidor de desarrollo de esbuild (`serve`) responde con CORS abierto, y cualquier sitio puede pedirle archivos y leerlos.

| Paquete (como lo cuenta npm) | Versión | Por qué aparece | ¿Alcanzable en BENi? | Severidad real | Recomendación |
|---|---|---|---|---|---|
| `esbuild` | 0.18.20, anidado en `@esbuild-kit/core-utils` | Es el vulnerable | No. `core-utils` solo usa `transform`/`transformSync`, nunca `serve`. La app usa esbuild 0.25.12 y 0.28.2 (drizzle-kit, tsx, vite), fuera de rango | Ninguna en producción; informativa en desarrollo | Aceptar |
| `@esbuild-kit/core-utils` 3.3.2 | — | Depende de ese esbuild | No (ídem) | Ninguna | Aceptar |
| `@esbuild-kit/esm-loader` 2.6.5 | — | Lo usa drizzle-kit | No | Ninguna | Aceptar |
| `drizzle-kit` 0.31.11 (devDependency directa; además peer opcional de `better-auth`) | Es la última estable | Arrastra la cadena | No. Es la CLI de `db:generate`. Las migraciones usan `drizzle-orm/.../migrator` y el build de producción no incluye `esbuild-kit` (0 archivos en `.next/server`) | Ninguna | Aceptar |

- **No usar `npm audit fix --force`:** bajaría drizzle-kit a 0.18.1, un cambio que rompe.
- **No recomiendo un `overrides`** de `esbuild` para `@esbuild-kit/core-utils`: ese paquete está hecho para la API 0.18, el cambio no se probó y no hay ganancia, porque el código vulnerable no se ejecuta.
- **Recomendación** (Backend, con registro del Líder en DECISIONES): aceptar con motivo "no alcanzable: solo `esbuild serve`, que BENi no usa; dependencia de desarrollo". Revisar cuando salga drizzle-kit 1.0 estable: la beta 1.0.0-beta.22 ya no depende de `@esbuild-kit`.

Evidencia: `docs/evidencia/etapa-7-seg-npm-audit.txt`.

## Contexto para el Director: ¿la etapa 7 agranda o acota SEG-E6-04, 05 y 13?
Esta sección no recomienda captcha ni verificación de teléfono: eso lo decide el Director.

**SEG-E6-04, emails a terceros: acota el volumen por negocio y suma tipos de email.**
- *Acota:*
  - Hay un tope nuevo de 10 emails al cliente por dirección y negocio cada 24 h. Antes no existía, y también frena las confirmaciones.
  - Las acciones por link tienen límites por link, por turno y por IP.
  - El contenido de los emails al cliente no lleva nada escrito por quien reservó, ni siquiera el nombre. Sirven poco para spam o phishing.
- *Agranda:*
  - Cada reserva con un email ajeno ahora puede generar también un recordatorio diferido y, si quien reservó usa el link, emails de reprogramación y cancelación. Todo dentro del mismo tope.
  - Con varios negocios, el tope es 10 × N.
  - Riesgo aceptado (I13): un tercero puede agotar el cupo diario de una dirección en un negocio, y el cliente real se queda sin sus emails ese día. Sigue teniendo el link en pantalla.

**SEG-E6-05, reservas falsas: no cambia cuántos huecos se pueden bloquear, pero da más flexibilidad para abusar.**
- `maxFuturePerPhone` también vale al reprogramar, y los límites de la reserva pública no cambiaron.
- Quien hace reservas falsas ahora puede:
  - moverlas, hasta 10 acciones por turno por hora;
  - cancelarlas justo antes del límite de cancelación, liberando el hueco cuando ya es difícil volver a ocuparlo;
  - y cada acción manda un aviso al negocio, hasta 10 por turno cada 24 h. Un turno nuevo reabre el cupo.
- El link no permite crear turnos nuevos.

**SEG-E6-13, bloquear a un cliente usando su teléfono: neutro, apenas acotado.**
- Reprogramar no suma turnos futuros.
- Si el atacante pone el email real de la víctima, ella recibe links para cancelar esas reservas. Pero el atacante puede no poner email.

## Qué se revisó y qué no
Revisado:
- Todo el código servidor de `b6c8dc3..6352751`:
  - tokens, guardas y rutas de `manage`;
  - `manage.ts`, `cancellation.ts` y `notification-queue.ts`;
  - plantillas;
  - cron y mantenimiento;
  - `log.ts` y `next.config.ts`;
  - DIR-01..03.
- En el frontend, `gestion.tsx`, `link-gestion.tsx` y la confirmación de `reserva.tsx`, en lo que toca al token.
- Pruebas dinámicas con el build de producción, navegador real y las pruebas de integración de Backend (49/49).

No revisado o no verificado por mí:
- La pantalla de DIR-01 y DIR-04: me apoyo en la evidencia de Frontend.
- El envío real de recordatorios por el cron: los recordatorios quedaron para días después y no adelanté el reloj. Tampoco probé reintentos ni fallos del proveedor, ni dos crons en paralelo; lo cubren las pruebas de Backend, no yo.
- D-55 (negocio pausado o suspendido): solo revisé el código.
- El proveedor real de email, varias instancias y el hosting (I15).
- La CSP de scripts (D-49): sigue pendiente, es previa.

## Fuera de alcance / preexistente (no cambia el veredicto)
- **I15, Media antes de desplegar (preexistente, pendiente de despliegue):** el token viaja en la ruta (`/gestion/{token}` y `/api/v1/manage/{token}`), y el hosting registra rutas. La app ya no lo loguea. Hay que decidir antes del primer despliegue si se acepta o si el token pasa al fragmento.
- **SEG-E6-05 (Media) y SEG-E6-13 (Baja):** siguen abiertos, a decisión del Director (ver contexto arriba).
- **SEG-E6-04 (Baja):** sigue abierto, se resuelve antes de conectar Resend.
- **D-49 (CSP completa) y la retención de `notification.to_email` (I19):** siguen abiertos y son del Director. `notification` guarda emails de clientes sin plazo de borrado; es relevante para la Ley 25.326.

## Próximos pasos recomendados
1. Líder: decidir SEG-E7-01, aceptarlo o tomar la opción (b), y registrarlo en D-51.
2. Backend: SEG-E7-03 (validar `CRON_SECRET` al arrancar) antes del primer despliegue.
3. Líder: registrar en DECISIONES la aceptación de GHSA-67mh-4wv8-2f99 con su motivo.
4. Antes de conectar Resend: SEG-E7-04 junto con SEG-E6-04 y SEG-E45-13.
5. Director: las decisiones pendientes de SEG-E6-05/13/04, con el contexto de esta etapa.
