# BENi — Contrato de la etapa 7: emails del turno y gestión por link

Dueño: Líder Técnico (2026-12-26). Estado: APROBADO por el Líder tras la revisión de Backend y Frontend (§9; lo de §9 prevalece sobre §1–§7).

Este contrato complementa:
- `docs/api/README.md`, `modelo-de-datos.md`, `etapa-4-5.md` y `etapa-6.md`.

Specs que cubre (`docs/specs/v1.md`):
- HU-EML-01..06 y HU-GES-01..04.
- CL-09, CL-10 y CL-11.
- Respuestas P4, P8, P10, P12, P24, P27 y P29.
- H y K (§8.2).

Decisiones que aplica: D-51 a D-56 y DIR-01 a DIR-04 (`docs/DECISIONES.md`).

Maquetas aprobadas: `docs/design/maquetas/gestion.html` (estados `turno`, `cancelar`, `cancelado`, `reprogramar`, `reprogramado`, `fuera-de-plazo`) y `docs/design/direccion-de-arte.md` (talón, §6).

Fuera de alcance:
- Pagos.
- Cancelación desde el panel (etapa 8; esta etapa deja la función de servicio lista, §5).
- Proveedor de email real: se usa el adaptador `outbox` (D-27).
- Cuentas de cliente final: DIR-05, bloqueado por el Director.
- Captcha o verificación de teléfono (SEG-E6-05, decisión del Director pendiente).

## 0. Decisiones del Director previas a la etapa 7 (rama `etapa-7/decisiones`)

1. **DIR-01, negocio suspendido.** `POST /api/v1/panel/business` responde `403 OWNER_SUSPENDED` si el usuario es `dueno` de algún negocio con `subscription.status = 'suspendida'`.
   - Mensaje: "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro."
   - `GET /api/v1/panel/me` agrega `canCreateBusiness: boolean`.
   - La pantalla de alta (y cualquier botón "Crear otro negocio") muestra ese mensaje en lugar del formulario.
   - La regla vive en un solo lugar (servicio o guard) y la usan el POST y `me`.
2. **DIR-02, bloqueos.**
   - `time_off.created_by` es `text` null con FK a `user`. Los bloqueos viejos quedan en `null`.
   - Al crear, se guarda el usuario de la sesión.
   - El profesional puede borrar solo si `created_by` es él y el bloqueo es de su agenda. Con `null`, o si lo creó otro, recibe `403 FORBIDDEN`.
   - El dueño puede borrar todos.
   - Los listados de bloqueos agregan `canDelete: boolean`, calculado en el servidor con la misma función que usa el DELETE. La pantalla usa solo `canDelete` y deja de calcularlo.
   - Texto cuando no se puede borrar: "Lo cargó el negocio".
3. **DIR-03, teléfonos.** Solo números argentinos.
   - Un número que empieza con `+` y no es `+54`, o con `00` y no es `0054`, se rechaza con "Por ahora solo aceptamos teléfonos de Argentina."
   - Aplica en los campos de teléfono del cliente, del negocio y de WhatsApp, en servidor y pantalla.
   - Se actualiza `docs/specs/telefonos.md` con CA-TEL-12.
4. **DIR-04, íconos por rubro.** Hay uno por cada rubro de la lista cerrada (decisión 22).
   - Los elige Frontend de lucide-react, verificando que existan en la versión instalada.
   - El mapeo vive en un solo módulo de `src/ui/` y se documenta en `docs/design/direccion-de-arte.md`.
   - Se usa donde hoy está la tijera fija: página pública, reserva y gestión.

## 1. Datos (migración nueva)

- **`appointment.professional_auto boolean not null default false`** (D-56). Vale `true` cuando la reserva fue con "cualquiera".
- **`notification`:**
  - Agregar al enum `notification_kind` los valores `aviso_negocio_reprogramacion` y `reprogramacion` (si ya existe, no se toca).
  - Agregar `next_attempt_at timestamptz null` (o reutilizar `scheduled_for` como próximo intento; lo decide Backend y lo documenta).
  - Agregar `cancel_reason text null`, con valores como `tope_destinatario` y `turno_cambiado`.
  - Índice `(status, scheduled_for)`; ya existe.
- **`manage_token`:** ya existe (`token_hash` bytea de 32 bytes, `expires_at`, `revoked_at`, `last_used_at`).
  - Agregar el índice `(appointment_id) WHERE revoked_at IS NULL` si hace falta.
- **`appointment_change`:** ya existe. Registra cada reprogramación con `changed_by = 'cliente'`.
- **`time_off.created_by`:** ver §0.2.

## 2. Tokens de gestión (D-51, D-52)

- Se generan con `crypto.randomBytes(32)` en base64url (43 caracteres) y se guarda solo `sha256(token)`.
- Vencen en `ends_at + 7 días`.
- Se emite un token:
  - al confirmar la reserva, para la pantalla de confirmación y el email de confirmación (el mismo token);
  - al enviar cada recordatorio;
  - al reprogramar, para la respuesta y el email de reprogramación.
- Si el envío de un email falla, el token que se emitió para ese email se revoca.
- Al cancelar o reprogramar se revocan TODOS los tokens vigentes del turno. Al reprogramar se emite uno nuevo.
- El reintento idempotente de `POST /public/{slug}/appointments` devuelve `manageUrl: null` (D-52).
- `manageUrl` es una ruta relativa: `/gestion/{token}`. Los emails usan la URL absoluta con `BETTER_AUTH_URL` como base (o `APP_URL` si Backend la agrega).
- Un token se considera inválido cuando no existe, está revocado o venció.
  - En todos esos casos la respuesta es la misma, `404 NOT_FOUND` con "Este link no es válido".
  - El tiempo de respuesta es parecido en todos los casos: siempre se hace la búsqueda por hash.
- El token no se loguea nunca: el logger redacta `/gestion/...` y `/api/v1/manage/...`.
  - `/gestion/*` responde con `Referrer-Policy: no-referrer`, `Cache-Control: no-store` y `X-Robots-Tag: noindex`.
  - La página no carga recursos de terceros.
- `gestion` ya es un slug reservado. El proxy de D-45 no debe tocar `/gestion/*`.

## 3. API de gestión (sin sesión)

Comunes:
- Formato del token: `^[A-Za-z0-9_-]{43}$`. Si no lo cumple, `404 NOT_FOUND`, igual que un token inválido.
- Rate limit:
  - 60 pedidos por minuto por IP en los GET;
  - 30 por minuto por IP en las acciones;
  - 10 acciones por hora por token (D-54).
  - Si se excede, `429` con `Retry-After`.
- Mutaciones: `Content-Type: application/json` (si no, 415) y chequeo de Origin, como en el resto de la API.
- `Cache-Control: no-store` en todas.
- "Ahora" es el reloj del servidor. Las fechas se expresan en ISO UTC y la pantalla las muestra en hora argentina.

### `GET /api/v1/manage/{token}`
```json
{
  "business": { "slug": "...", "name": "...", "category": "barberia", "address": null,
                "phone": "+541145551234", "whatsapp": "+5491155550000",
                "brand": "#...", "brandForeground": "#ffffff", "brandStrong": "#...", "logoUrl": null },
  "appointment": {
    "status": "confirmado" | "cancelado_por_cliente" | "cancelado_por_negocio" | "asistio" | "no_asistio",
    "clientName": "Martín",
    "service": { "id": "...", "name": "...", "durationMin": 30, "priceCents": 800000, "showPrice": true },
    "professional": { "id": "...", "displayName": "..." },
    "professionalAuto": false,
    "startsAt": "...", "endsAt": "...",
    "cancelDeadline": "...",
    "cancelledBy": null | "cliente" | "negocio"
  },
  "actions": { "cancel": true, "reschedule": true },
  "reason": null | "deadline_passed" | "finished" | "cancelled" | "unavailable"
}
```
- No incluye el teléfono ni el email del cliente, ni el id del turno, ni datos de otros clientes.
- `cancelDeadline` = `startsAt − business.cancel_limit_hours`.
- `actions.cancel` es `true` solo si el turno está `confirmado` y "ahora" es anterior a `cancelDeadline`.
- `actions.reschedule` exige lo mismo que `cancel`, y además que las reservas online no estén pausadas y que el negocio no esté `suspendida` ni sin publicar (D-55). En ese caso `reason` vale `unavailable`.
- `reason` explica por qué no hay acciones:
  - `deadline_passed`: el turno es futuro, pero ya pasó el límite (HU-GES-02, P10). La pantalla muestra teléfono y WhatsApp.
  - `finished`: ya pasó `endsAt` (HU-GES-04, "el turno ya fue realizado").
  - `cancelled`: el turno está cancelado; la pantalla ofrece reservar de nuevo.
- Que el negocio esté pausado o suspendido no oculta el turno.

### `GET /api/v1/manage/{token}/availability?from=YYYY-MM-DD&days=1..14`
- Usa el mismo motor y las mismas reglas que `GET /public/{slug}/availability`, con el servicio del turno. El formato de respuesta es el mismo.
- Con `professionalAuto = true` muestra "cualquiera". Si no, muestra solo el profesional del turno.
- El propio turno no cuenta como ocupado: se puede mover dentro de su mismo rango.
- Si `actions.reschedule` es `false`, responde `409 ACTION_NOT_ALLOWED` con `reason`.

### `POST /api/v1/manage/{token}/cancel`
- Body: `{ "reason": string | null }`, motivo opcional de hasta 200 caracteres sin caracteres de control (D-43).
- Si se puede cancelar:
  - el turno pasa a `cancelado_por_cliente`, con `cancelled_at`, `cancelled_by = 'cliente'` y `cancel_reason`;
  - se libera el hueco y se revocan los tokens;
  - se cancelan los recordatorios pendientes;
  - se encolan `cancelacion` (al cliente, si tiene email) y `aviso_negocio_cancelacion`;
  - todo en una transacción y responde `200` con el mismo cuerpo que el GET.
- Si ya estaba cancelado por el cliente, responde `200` con el estado actual, sin emails nuevos (HU-GES-02, idempotente). Como el token se revoca al cancelar, este caso se resuelve dentro de la misma transacción o por la carrera de dos pedidos: Backend define cómo y lo prueba.
- Fuera de plazo, terminado o cancelado por el negocio: `409 ACTION_NOT_ALLOWED` con `{ reason }`.
- El token inválido después de cancelar es esperable: la pantalla ya muestra el estado `cancelado` con la respuesta del POST.

### `POST /api/v1/manage/{token}/reschedule`
- Body: `{ "startsAt": ISO, "professionalId": uuid | "any" }`.
  - `"any"` solo vale con `professionalAuto`.
  - Si no, `professionalId` tiene que ser el del turno; otro valor da `422`.
- Valida igual que una reserva:
  - grilla;
  - anticipación mínima y máxima;
  - horario;
  - bloqueos;
  - `maxFuturePerPhone`, sin contar este turno.
- Es atómico, con un solo `UPDATE` de `starts_at`, `ends_at`, `occupied_until` y `professional_id` en una transacción.
  - Si hay solapamiento (`23P01`), responde `409 SLOT_TAKEN` con la disponibilidad del día, igual que en la etapa 6, y el turno original queda intacto (HU-GES-03).
- Si sale bien:
  - registra el cambio en `appointment_change`;
  - revoca los tokens y emite uno nuevo;
  - cancela el recordatorio viejo y agenda uno nuevo;
  - encola `reprogramacion` (al cliente) y `aviso_negocio_reprogramacion`;
  - responde `200` con el cuerpo del GET más `manageUrl` nuevo.
- No hay límite de reprogramaciones (P24); solo aplica el rate limit por token.
- Fuera de plazo, cancelado, pausado o suspendido: `409 ACTION_NOT_ALLOWED` con `reason`.

## 4. Emails (HU-EML-01..06)

Contenido:
- Plantillas en `src/server/email/templates.ts`, extendiendo las que ya existen. Cada una tiene versión HTML y texto plano.
- Llevan nombre y logo del negocio, hora argentina, el pie "Enviado por BENi", teléfonos con `formatArPhone` y el color de marca con contraste (HU-COL-01).
- Remitente: nombre del negocio por BENi. "Responder a" es el email del negocio (P29); en el adaptador outbox se guardan como campos.

| kind | A quién | Cuándo | Contenido extra |
|---|---|---|---|
| `confirmacion` | `appointment.client_email` | Al confirmar (ya existe) | Se agregan el link de gestión y el límite de cancelación |
| `recordatorio` | `client_email` | `startsAt − reminder_hours_before` (P4) | Link de gestión nuevo |
| `cancelacion` | `client_email` | Cancela el cliente (en la etapa 8, también el negocio) | Quién canceló y link a `/{slug}` |
| `reprogramacion` | `client_email` | Al reprogramar | Fecha anterior y nueva, link nuevo |
| `aviso_negocio_nueva`, `aviso_negocio_cancelacion`, `aviso_negocio_reprogramacion` | `businessRecipients` (ya existe: contacto o dueño, más el profesional con login) | Acción del cliente | Nombre y teléfono del cliente, servicio, fecha, tipo de evento. Sin link de gestión |

Reglas:
- **Recordatorio:**
  - Se crea al confirmar o reprogramar solo si `reminder_enabled` está activo, hay email y `startsAt − horas` es posterior a "ahora". Si no, no hay recordatorio, y queda documentado.
  - Al enviarlo, se vuelve a verificar que el turno siga `confirmado`, que el `startsAt` sea el mismo para el que se agendó y que sea futuro. Si no, pasa a `cancelado` con motivo `turno_cambiado`.
  - Si el negocio cambia sus horas de recordatorio, eso no reprograma los recordatorios ya agendados. Queda documentado.
- **Idempotencia:** `dedupe_key` por evento.
  - `confirmacion:{appointmentId}`
  - `recordatorio:{appointmentId}:{startsAtISO}`
  - `cancelacion:{appointmentId}`
  - `reprogramacion:{appointmentId}:{changeId}`
  - `aviso_*:{appointmentId}:{evento}:{destinatario}`
- **Tope por destinatario (D-54):** máximo 10 emails al cliente por dirección y negocio en 24 h. Los que lo superan quedan `cancelado` con motivo `tope_destinatario` y no se envían. Los avisos al negocio no cuentan.
- **Envío inmediato:** los emails que no son recordatorio se intentan enviar al terminar la operación, fuera de la transacción. La reserva o la acción nunca falla por un email (HU-EML-06).
- **Reintentos (D-53):** hasta 3 intentos, con 1, 5 y 30 minutos de espera. Después queda `fallido` con `last_error` (sin datos personales).
- **Cron:** `POST /api/cron/notifications` con `Authorization: Bearer CRON_SECRET`.
  - Toma los pendientes vencidos con `FOR UPDATE SKIP LOCKED`, en lotes de 50.
  - Responde `{ processed, sent, failed, skipped }`.
  - En local, `npm run cron:local` lo llama cada 60 s.
- **Métrica:** el encolado de los emails inmediatos tarda menos de 1 minuto (HU-EML-01..05). Se mide en tests desde la acción hasta la fila `pendiente` o `enviado`.

## 5. Servicio reutilizable para la etapa 8

`cancelAppointment(businessId, appointmentId, by: 'cliente' | 'negocio', reason)`:
- Concentra la lógica de cancelación: estado, tokens, recordatorios y emails.
- Desde el link se llama con `'cliente'`.
- En la etapa 8, el panel la llama con `'negocio'`, que envía `cancelacion` al cliente y no manda aviso al negocio.

## 6. Pantallas (Frontend)

- **`/gestion/[token]`:** implementa todos los estados de la maqueta `gestion.html` con el color del negocio y el talón.
  - turno;
  - cancelar, con confirmación y motivo opcional;
  - cancelado, con "Reservar de nuevo" que lleva a `/{slug}`;
  - reprogramar, con el selector de horarios de la reserva reutilizado;
  - reprogramado;
  - fuera de plazo, con teléfono y WhatsApp (WhatsApp solo si es celular);
  - realizado;
  - no válido: "Este link no es válido", sin color de marca;
  - error de red;
  - horario tomado (409).
- **Confirmación de la reserva (etapa 6):**
  - Si la respuesta trae `manageUrl`, muestra "Ver, cancelar o reprogramar tu turno".
  - Sin email del cliente, ese link aparece destacado y con botón para copiarlo (HU-EML-06).
  - Si `manageUrl` es `null` (reintento, D-52): "Tu turno está confirmado. Si dejaste tu email, ahí tenés el link para gestionarlo."
- **Requisitos comunes:**
  - celular primero, campos de 16 px y objetivos de 44 px;
  - axe sin violaciones serias;
  - el texto rojo siempre sobre paper;
  - teclado completo.
- No cargar recursos de terceros en `/gestion`.

## 7. Pruebas mínimas

- **Backend:**
  - tokens: formato, hash, vencimiento, revocación y la misma respuesta para inválido o vencido;
  - cancelar: dentro y fuera de plazo, doble cancelación sin emails duplicados, carrera de dos cancelaciones;
  - reprogramar: atómico y carrera con una reserva al mismo hueco, con 1 éxito y el turno original intacto;
  - `professional_auto`;
  - recordatorio: se agenda, se omite cuando corresponde, se anula al reprogramar o cancelar, se vuelve a verificar al enviar;
  - reintentos, `fallido` y tope por destinatario;
  - cron con dos instancias en paralelo sin envíos duplicados;
  - DIR-01..03;
  - el token no aparece en logs.
- **Frontend:** E2E en celular emulado y escritorio, con todos los estados de §6 y la reserva → email en outbox → link → reprogramar → cancelar.
- **Evidencia versionada** en `docs/evidencia/etapa-7-*.txt`.

## 8. Preguntas para el Director (no bloquean, el contrato usa la propuesta)

- D-55: ¿con reservas pausadas el cliente puede reprogramar? Propuesta: no; solo cancelar.
- Textos nuevos visibles: el mensaje de DIR-01 y el de DIR-03.

## 9. Revisión del contrato
(Backend y Frontend anotan acá sus observaciones antes de construir; el Líder decide y actualiza el contrato.)

### Backend (2026-12-26), contra el código de `etapa-7/decisiones`

B = bloquea construir (decidir antes); I = importante; M = menor. Sin respuesta del Líder, no se implementa nada de §1–§7.

**Contradicciones y huecos que bloquean**

- **B1. Revocar al cancelar contradice HU-GES-02** ("un turno ya cancelado: el link muestra el estado y la opción de reservar de nuevo") y deja inalcanzable `reason: "cancelled"` de §3: con el token revocado todo es `404`, también cuando cancele el negocio en la etapa 8.
  *Propuesta:* no revocar al cancelar (un turno cancelado no admite acciones, el link queda de solo lectura hasta `ends_at + 7 días`); revocar solo al reprogramar. Cambia D-51. Con esto la cancelación idempotente sale sola: `UPDATE ... WHERE status = 'confirmado'`; si no afecta filas y el estado es `cancelado_por_cliente`, `200` sin efectos.
  *Si D-51 se mantiene:* el POST cancel (solo ese) busca también tokens revocados y no vencidos, con la fila del turno bloqueada (`FOR UPDATE`); responde `200` sin efectos solo si el turno está `cancelado_por_cliente` y `manage_token.revoked_at = appointment.cancelled_at` (revocado por esa cancelación); si no, `404`.
- **B2. Un email fallido revocaría el link de la pantalla.** §2 dice que la confirmación usa "el mismo token" en pantalla y email, y que si el envío falla se revoca. Justo cuando el email falla, el cliente pierde el único link que le quedaba (HU-EML-06).
  *Propuesta:* un token para la pantalla y otro para cada intento de email. Solo se revoca el del email.
- **B3. El token en claro no se puede recuperar para reintentar.** La cola guarda `to_email`, `kind` y `appointment_id`, no el mensaje.
  *Propuesta:* el mensaje se arma al momento de cada intento desde la base y ahí se emite el token (vale para confirmación, recordatorio y reprogramación). Antes de armarlo se revalida: si es `confirmacion`, `recordatorio`, `reprogramacion` o `aviso_negocio_nueva` y el turno ya no está `confirmado`, pasa a `cancelado` / `turno_cambiado`.
- **B4. La cola puede mandar dos veces.** El email inmediato queda `pendiente` con `scheduled_for = ahora` mientras se envía fuera de la transacción: el cron puede tomarlo a la vez. Además, mantener `FOR UPDATE SKIP LOCKED` mientras se envían 50 emails ocupa una conexión del pool (máx. 10) durante todo el lote.
  *Propuesta:* un único "reclamo" para envío inmediato y cron: transacción corta que toma las filas con `SKIP LOCKED`, suma `attempts` y pone `next_attempt_at = ahora + 5 min` (arriendo); se envía fuera; se marca el resultado. Garantía "al menos una vez" (una caída entre enviar y marcar repite el email): documentarlo y, al integrar el proveedor real, usar su clave de idempotencia con `notification.id` (verificar entonces que la tenga).
- **B5. `next_attempt_at` contra `scheduled_for`.** *Propuesta:* columna nueva `next_attempt_at`, sin reutilizar `scheduled_for` (que queda como la hora prevista, útil para auditar). Índice parcial `(next_attempt_at) WHERE status = 'pendiente'`. Entre reintentos el estado sigue `pendiente`; `fallido` solo al agotarlos (hoy `markNotification` pone `fallido` al primer error: se cambia).
- **B6. "3 intentos con esperas de 1, 5 y 30 min" no cierra:** 3 intentos tienen 2 esperas.
  *Propuesta:* 1 envío + 3 reintentos (`attempts` máx. 4). Ajustar D-53.
- **B7. Las `dedupe_key` pierden emails.** (a) `recordatorio:{id}:{startsAt}`: reprogramar A → B → A repite la clave de la fila ya cancelada y `onConflictDoNothing` la descarta: no hay recordatorio. (b) `aviso_*:{id}:{evento}:{destinatario}`: la segunda reprogramación queda descartada.
  *Propuesta:* incluir el `changeId` en las claves que dependen de una reprogramación: `recordatorio:{id}:{changeId|alta}`, `aviso_negocio_reprogramacion:{changeId}:{índice}`. Mantener índice en vez del email (no repetir datos personales).
- **B8. La cola no sabe qué cambio ni qué horario representa cada fila** ("fecha anterior y nueva", "mismo `startsAt` para el que se agendó"), y no conviene deducirlo de la clave.
  *Propuesta:* columnas `appointment_change_id uuid null` (FK compuesta) y `appointment_starts_at timestamptz null`.
- **B9. Reprogramar no es reintentable.** Si se corta la red después del cambio, el token ya está revocado: el segundo POST da `404` y un cliente sin email pierde el link para siempre.
  *Propuesta:* no revocar el token usado en el pedido (lo tiene la misma persona); revocar los demás y devolver igual el `manageUrl` nuevo. Un POST con el mismo horario que ya tiene el turno responde `200` sin efectos (hoy no está definido y generaría cambios y emails vacíos).

**Diferencias con el código y otros documentos**

- **I1. Enum:** `reprogramacion` YA existe; falta solo `aviso_negocio_reprogramacion`. El valor nuevo no puede usarse en la misma tanda de migraciones (Drizzle las corre en una transacción): sin índices ni datos que lo nombren.
- **I2. Estado del turno:** el enum es `no_vino`, no `no_asistio`. *Propuesta:* usar `no_vino` en §3.
- **I3. `docs/api/README.md` dice otra cosa:** `410 TOKEN_EXPIRED`, `422 CANCEL_LIMIT_PASSED`, `canCancel`/`canReschedule`. `ACTION_NOT_ALLOWED` no existe en `ApiErrorCode`, y `{ reason }` no tiene lugar definido.
  *Propuesta:* vale este contrato; `409 ACTION_NOT_ALLOWED` con `{ error, reason }` (como `availability` en `SLOT_TAKEN`); actualizar el README al implementar.
- **I4. `manageUrl` en el alta:** falta en `PublicAppointmentDto` y el contrato no dice qué responde el honeypot. *Propuesta:* `manageUrl: string | null`; el honeypot devuelve uno falso con el mismo formato (si no, se distingue).
- **I5. Fechas:** §3 pide "ISO UTC"; el resto de la API responde con offset del negocio (`toZonedIso`). *Propuesta:* con offset.
- **I6. Origin:** en `route()` la opción `public: true` lo desactiva (así está la reserva pública). *Propuesta:* las rutas `/manage` NO usan `public`, así exigen Origin y `Content-Type`.

**Reglas sin definir**

- **I7. Profesional o servicio desactivado, o que ya no hace el servicio:** `selectProfessionals` daría `404`. *Propuesta:* `actions.reschedule = false`, `reason: "unavailable"`; cancelar sigue. Con `professionalAuto`, alcanza con que quede alguno.
- **I8. Duración, precio y margen al reprogramar:** *propuesta:* se conservan duración y precio del turno (no los actuales del servicio); el buffer es el vigente. Excluir el propio turno exige un parámetro nuevo en `loadWindow`/`loadAgendas`.
- **I9. Concurrencia:** reprogramar toma el mismo candado `booking:{businessId}` que la reserva y actualiza con `WHERE status = 'confirmado' AND starts_at = <el leído>`, para no pisarse con una cancelación.
- **I10. `reason`:** falta el turno en curso (`startsAt <= ahora < endsAt`): *propuesta* `deadline_passed`. Prioridad: `cancelled` > `finished` > `deadline_passed` > `unavailable`; `asistio`/`no_vino` → `finished`. `unavailable` es el único que convive con `cancel: true`.
- **I11. Aviso al profesional si cambia** (turno "cualquiera"): *propuesta:* avisar al anterior y al nuevo, sin repetir destinatarios.
- **I12. Recordatorio desactivado después de agendado:** *propuesta:* revisar `reminder_enabled` al enviar. Negocio suspendido: se envía igual (los turnos siguen).
- **I13. Tope por destinatario:** *propuesta:* contar al momento del envío las filas al cliente `enviado` en 24 h por `(business_id, lower(to_email))` (hoy el email del turno no se guarda en minúsculas). Es aproximado con envíos simultáneos; alcanza. Riesgo a aceptar: un tercero que reserve con el email de otro le agota el cupo.

**Seguridad y operación**

- **I14. `APP_URL`:** no agregar variable. Usar `appOrigin()` (`BETTER_AUTH_URL`), que ya es obligatoria y es la que valida Origin.
- **I15. Logs:** la app no registra pedidos y `describeError` solo redacta emails. *Propuesta:* sumar `/gestion/` y `/api/v1/manage/` a `logging.incomingRequests.ignore` de `next.config.ts` y a `redact()`. Límite: el proveedor de hosting sí registra rutas y eso no se redacta desde la app. Antes del primer despliegue decidir si se acepta o si el token pasa al fragmento (`/gestion#token`, que no llega al servidor; cambia rutas y contrato).
- **I16. Cabeceras de `/gestion/*`:** hoy `next.config.ts` pone `Referrer-Policy: strict-origin-when-cross-origin` en todo; hace falta una regla posterior para `/gestion/:path*`. Next puede pisar `Cache-Control` de páginas en producción: verificarlo sobre `next build`. El proxy de D-45 no toca `/gestion/{token}` (dos segmentos).
- **I17. Límite por token:** la clave en `app_rate_limit` es el hash del token, nunca el token. Sin `TRUSTED_IP_HEADER` (desarrollo) todos comparten el cupo por IP.
- **I18. Caché:** cancelar y reprogramar llaman a `invalidatePublicPage` (cambia "próximo lugar libre").
- **I19. Retención:** `notification.to_email` y `manage_token` se acumulan. *Propuesta:* que `maintenance` borre tokens vencidos y filas cerradas después de N días (N lo define el Director), y que la anonimización de clientes (etapa 8) las incluya.
- **M1. Logo en emails:** `logoUrl` es relativa (`/media/...`) y WebP; hay que hacerla absoluta, y varios clientes de correo no muestran WebP. *Propuesta:* nombre siempre en texto y logo como adorno con `alt`; revisar PNG antes del proveedor real.
- **M2. Remitente:** `EmailMessage` no tiene `from`. Sumar `fromName`; `replyTo` queda vacío si el negocio no cargó email de contacto (definir si se usa el del dueño; propuesta: no, no exponerlo).
- **M3. Cron:** extraer el control de `CRON_SECRET` de `maintenance` a una función compartida. `cron:local` es un script nuevo que llama a `BETTER_AUTH_URL`. Definir `{ processed, sent, failed, skipped }`: `failed` = intentos fallidos en esta corrida (se reintenten o no).
- **M4. Envío inmediato:** la reserva hoy espera los envíos para devolver `emailSent`. *Propuesta:* mantenerlo, con un tiempo máximo por envío (p. ej. 5 s) para que un proveedor lento no trabe la reserva.
- **M5. Índice de `manage_token`:** alcanza el existente `(appointment_id)`; no agregar el parcial.

**Sobre §0, ya implementado**

- DIR-03 responde `422 VALIDATION_ERROR` (pedido del Líder); el resto de los teléfonos inválidos sigue en `400`. §0.3 no decía el código.
- `canDelete` no contempla el negocio suspendido: Frontend tiene que seguir ocultando los botones con `suspended` y no mostrar ahí "Lo cargó el negocio".

### Decisiones del Líder sobre la revisión de Backend (2026-12-26)
Se aceptan TODAS las propuestas de B1–B9, I1–I18 y M1–M5, con estas precisiones. Donde el texto de §1–§7 las contradiga, vale esto.
- B1: no se revocan tokens al cancelar; un turno cancelado deja el link en solo lectura hasta `ends_at + 7 días`. Solo reprogramar revoca. D-51 actualizada.
- B2/B3: un token para la pantalla de confirmación y otro emitido en cada intento de email; el mensaje se arma en cada intento con revalidación del turno.
- B4–B6: reclamo único con arriendo (envío inmediato y cron), `next_attempt_at` nueva, 1 envío + 3 reintentos (1, 5 y 30 min), `fallido` solo al agotarlos; "al menos una vez" documentado. D-53 actualizada.
- B7/B8: claves con `changeId` y columnas `appointment_change_id` y `appointment_starts_at`.
- B9: el token usado al reprogramar NO se revoca; se revocan los demás, se emite uno nuevo y se devuelve `manageUrl`. Mismo horario → `200` sin efectos.
- I3: este contrato manda; se actualiza `docs/api/README.md` (`409 ACTION_NOT_ALLOWED` con `{ error, reason }`).
- I4: honeypot devuelve un `manageUrl` falso con el mismo formato.
- I5: fechas con offset del negocio (`toZonedIso`), como el resto.
- I13: se acepta el riesgo y se informa al Director junto con SEG-E6-04.
- I15: `/gestion/` y `/api/v1/manage/` fuera de los logs de la app. Token en fragmento (`#`): decisión antes del primer despliegue (pendiente de despliegue, no ahora).
- I19: en esta etapa `maintenance` borra solo `manage_token` vencidos hace más de 30 días. La retención de `notification` (datos personales) es del Director: queda abierta.
- M2: sin email de contacto del negocio, `replyTo` vacío (no se expone el del dueño).

### Frontend (2026-12-26), contra `gestion.html`, la confirmación de la reserva (`src/app/[slug]/reservar/reserva.tsx`) y §3, §6 y las decisiones del Líder
B = bloquea dibujar o probar un estado; I = importante; M = menor. Los textos nuevos marcados "texto a aprobar" son del Director (regla 14): hasta que los apruebe, la pantalla usa la propuesta y queda anotada.

**Datos que pide la pantalla y el contrato no define bien**

- **F1 (I). Saludo "Hola, Martín".** `clientName` alcanza, pero hoy es el nombre completo cargado en la reserva y el link se reenvía con facilidad. *Propuesta:* el GET devuelve solo el primer nombre (`clientFirstName`, primera palabra, igual que hace hoy la confirmación con `primerNombre`). Si viene vacío, el título es "Tu turno".
- **F2 (I). Color de marca con otra forma.** §3 trae `brand`, `brandForeground` y `brandStrong` sueltos. La API pública usa `brand: { brandColor, brandForeground, brandStrong }`, que es lo que reciben `brandStyle()` y los componentes de `src/ui/publica-componentes.tsx`. *Propuesta:* usar en `manage` la misma forma que `PublicBusinessDto`, para reutilizar sin adaptar.
- **F3 (I). Precio.** `priceCents` + `showPrice` no coincide con la convención pública (`priceCents: null` si el negocio oculta precios; `0` = "Consultar"). *Propuesta:* la misma convención que la pública y sin `showPrice`. Así el talón muestra el precio con `formatPrice` igual que en la confirmación.
- **F4 (I). WhatsApp de un fijo.** §6 pide WhatsApp "solo si es celular". La API pública ya solo manda celulares (CA-TEL-10). *Propuesta:* aplicar la misma regla en el servidor del GET de `manage`, así `BotonesContacto` se usa tal como está y la pantalla no decide nada.
- **F5 (I). "Te mandamos un email…".** La maqueta lo dice en cancelado y en reprogramado. La pantalla no sabe si el turno tiene email, y está bien que §3 no lo exponga. *Propuesta:* `appointment.hasEmail: boolean` (sin la dirección). Sin email, la frase no aparece.
- **F6 (I). "Reservar de nuevo" puede llevar a una página cerrada.** Con el negocio suspendido, sin publicar o con reservas pausadas, `/{slug}` no deja reservar o da 404. Después de cancelar, `reason` pasa a `cancelled` y se pierde el `unavailable`. *Propuesta:* agregar `business.bookingOpen`, el mismo de la API pública. Si es `false`, en lugar del botón aparecen los botones de contacto.
- **F7 (M). Límite en horas para el texto de fuera de plazo.** La maqueta dice "acepta cambios hasta 12 horas antes". Sale de `startsAt − cancelDeadline` sin repetir la regla. Con `cancel_limit_hours = 0` el texto queda raro. *Propuesta, texto a aprobar:* "acepta cambios hasta el horario del turno".
- **F8 (M). Redundancias.** `cancelledBy` repite lo que ya dice `status` (`cancelado_por_cliente` o `cancelado_por_negocio`). *Propuesta:* quitarlo. Además, `asistio` y `no_vino` le dicen al cliente si el negocio lo marcó como ausente, y la pantalla no lo va a mostrar. *Propuesta:* no exponer esa diferencia: los dos salen como `finished` (decide el Líder).
- **F9 (M). Zona horaria.** La pantalla formatea con `TIME_ZONE` (Argentina), igual que la reserva. Si en el futuro hay negocios en otra zona, conviene `business.timeZone`, como en la pública. Hoy no bloquea.
- **Sin cambios:** la dirección (`business.address`, dato "Dónde" del talón), el logo (`logoUrl`, que usa `LogoNegocio`) y el ícono del rubro (`category`, que usa `CATEGORY_ICONS` de DIR-04) ya están en §3.

**Estados: qué dibuja la pantalla según la respuesta (orden de I10)**

| Respuesta | Estado | Qué muestra |
|---|---|---|
| `404` | no válido | Página de BENi sin marca ni datos del negocio: "Este link no es válido". Texto a aprobar: "Puede que haya vencido o que esté incompleto. Si te llegó más de un email, usá el link del más reciente." Sin botón a ningún negocio |
| `cancelled` + `cancelado_por_cliente` | cancelado | Insignia "Cancelado por vos" y el talón tachado o atenuado. Si viene del POST de esta visita: "Listo, cancelamos tu turno" (maqueta). Si se vuelve a abrir el link: "Este turno está cancelado" (texto a aprobar). "Reservar otro turno", o contacto según F6 |
| `cancelled` + `cancelado_por_negocio` | cancelado por el negocio (no está en la maqueta) | Insignia "Cancelado por el negocio". Texto a aprobar: "{Negocio} canceló este turno. Si querés, reservá otro horario o escribiles." Contacto y "Reservar otro turno" (F6) |
| `finished` | realizado (no está en la maqueta) | Talón de solo lectura con la insignia "Turno realizado" y sin acciones. Texto a aprobar: "Este turno ya pasó." (no "Gracias por venir": puede ser un `no_vino`, F8), y "Reservar otro turno" (F6) |
| `deadline_passed` | fuera de plazo | Como la maqueta, pero el título depende del día: "Tu turno es hoy a las 17:00", "mañana" o "el jueves 14 a las 17:00". También cubre el turno en curso (I10) |
| `unavailable` (cancelar sí, reprogramar no) | turno sin reprogramar (no está en la maqueta) | El talón con solo "Cancelar turno", y un aviso informativo (texto a aprobar): "Por ahora no se puede cambiar el horario desde acá. Si necesitás otro día, comunicate con el negocio." Con contacto. No dice por qué (D-55: no revelar la suspensión) |
| `null` | turno | Como la maqueta |
| GET sin red o `5xx` | error de red | Sin marca (todavía no se conoce el negocio): `ErrorCarga` con "Reintentar" |
| POST sin red | error de red en la acción | Aviso en la misma pantalla, sin perder el motivo ni el horario elegido, y "Reintentar". Cancelar es idempotente y reprogramar también (B9), así que reintentar es seguro |
| `429` | espera | Igual que la reserva: "Esperá N y probá de nuevo", con `Retry-After` |
| `409 SLOT_TAKEN` | horario tomado | Se queda en "Elegí el nuevo horario" con la disponibilidad del día que trae el 409, como en la reserva. Texto a aprobar: "Ese horario se acaba de ocupar. Tu turno sigue el miércoles 13 a las 17:00." |
| `409 ACTION_NOT_ALLOWED` | el estado cambió mientras la página estaba abierta | La pantalla vuelve a pedir el GET y dibuja el estado nuevo. Es mejor que mostrar un error: el caso típico es que pasó el límite con la página abierta |
| cargando | — | Esqueleto del talón, sin color de marca |

- **F10 (B). El link después de reprogramar.** La maqueta dice "Te mandamos un email con el link nuevo; el anterior ya no sirve". Con B9 eso deja de ser cierto: el link en uso sigue valiendo. Además, ese token vence a `ends_at` viejo + 7 días, así que si el turno se movió más adelante puede vencer antes que el turno nuevo. Para un cliente sin email ese link es el único que tiene. *Propuesta:*
  - al reprogramar, la pantalla reemplaza la URL por el `manageUrl` nuevo con `history.replaceState` (sin recargar ni pedir otro GET);
  - sin email (F5), muestra el link nuevo destacado con un botón "Copiar link", igual que la confirmación (F13);
  - texto a aprobar: "Te mandamos un email con el link nuevo. Los links de los emails anteriores ya no sirven." o, sin email, "Guardá este link nuevo: es el que sirve para tu turno."
  - Backend confirma cómo vence el token que se usó.
- **F11 (I). El horario actual en el selector.** El turno propio no cuenta como ocupado, así que su horario aparece libre, y elegirlo da `200` sin efectos (B9). *Propuesta:* la pantalla lo muestra con la marca "tu turno" y deshabilitado, comparando `startsAt` con el del turno. No hace falta cambiar el contrato.

**Reutilizar el selector de horarios de la reserva**

- **F12 (I).** Hoy `SelectorDias`, `Horas`, `BuscandoHorarios`, `ErrorHorarios` y `SinHorarios`, y la ventana de 14 días (`VENTANA`, de `src/ui/reserva.ts`), viven dentro de `reserva.tsx` y están atados a `EstadoReserva` y a la URL (`irA(hrefReserva(...))`). *Propuesta:*
  - pasarlos a `src/ui/horarios.tsx` como un `SelectorHorario` controlado, con estas props:
    - `cargar(from): Promise<AvailabilityDto>`;
    - `dia`, `onDia`, `hora` y `onHora`;
    - `actual?: string`, el horario de F11;
    - `onOtroProfesional?`: en gestión no se pasa, porque no se puede cambiar de profesional (§3);
  - la reserva lo sigue usando con el estado en la URL; gestión, con estado local, para no sumar parámetros a una URL que ya lleva el token;
  - es una refactorización de Frontend sin cambios visibles: las E2E de la reserva actuales la cubren;
  - el formato de `availability` de `manage` igual al público (§3) alcanza. Para `days` se usa `VENTANA` = 14, que entra en `1..14`.

**Confirmación de la reserva (etapa 6)**

- **F13 (I). Cuándo destacar el link.** §6 lo destaca solo si el cliente no dejó email. También hay que destacarlo si dejó email pero `emailSent` es `false`, porque el email pudo no salir (HU-EML-06). *Propuesta:*
  - destacado con "Copiar link" cuando no hay email o cuando `emailSent` es `false`;
  - si no, un link secundario "Ver, cancelar o reprogramar tu turno".
  - El link a copiar se arma con `location.origin` + `manageUrl`. Si el portapapeles no está disponible, se muestra un campo de solo lectura con el texto ya seleccionado.
  - Texto a aprobar del destacado: "Guardá este link: con él podés cambiar o cancelar tu turno."
- **F14 (M). E2E de la etapa 6 que cambian.** `tests/e2e/frontend/reserva.spec.ts` hoy afirma que la confirmación NO tiene link de gestión, y que no aparece "Guardalo". Se actualiza junto con `manageUrl` (I4). El honeypot recibe un `manageUrl` falso que lleva a "no válido": está bien así.

**Cómo se arma la página**

- **F15 (I). Client Component, no SSR.** *Propuesta:* `/gestion/[token]` es una página sin datos en el servidor que pide `GET /api/v1/manage/{token}` desde el navegador.
  - El límite por IP y la respuesta igual para tokens inválidos viven en un solo lugar, la ruta de la API. Si el servidor renderizara la página, habría que repetirlos.
  - Costo: el primer pintado es neutro (esqueleto sin marca) y el `<title>` es fijo ("Tu turno · BENi"), así el nombre del negocio no queda en el historial ni en las pestañas compartidas.
  - Con Cache Components activo, la página no puede quedar prerenderizada con datos. Así no corre ese riesgo.
- **F16 (M). Cabecera.** La maqueta enlaza a `/{slug}` desde el nombre del negocio. Va con `rel="noreferrer"`, además de la `Referrer-Policy` de I16, para que el token no salga en el referer ni dentro de BENi.

**Lo que no cambia**
`actions` y `reason` alcanzan para decidir los botones sin calcular plazos en la pantalla. Cuando la pantalla se queda abierta mucho tiempo, el `409 ACTION_NOT_ALLOWED` se resuelve volviendo a pedir el GET (tabla de estados).

### Decisiones del Líder sobre la revisión de Frontend (2026-12-26)
Se aceptan F1–F16 con sus propuestas. Precisiones:
- F1: `appointment.clientFirstName` (primera palabra) en lugar de `clientName`.
- F2–F4: mismas formas y reglas que la API pública (`brand` como objeto, convención de precio pública, WhatsApp solo celular filtrado en el servidor).
- F5: `appointment.hasEmail: boolean`. F6: `business.bookingOpen`.
- F7: texto "acepta cambios hasta N horas antes" y, con 0, "acepta cambios hasta el horario del turno" (texto nuevo, se informa al Director).
- F8: sin `cancelledBy`; `asistio` y `no_vino` se exponen como `realizado`.
- F10 (resuelve el bloqueo): al reprogramar, el token usado en el pedido sigue válido y su `expires_at` se actualiza a `ends_at` nuevo + 7 días; los demás se revocan; se emite uno nuevo para el email. La respuesta trae `manageUrl` nuevo y la pantalla reemplaza la URL (history.replaceState) y, si no hay email o no se envió, lo muestra para copiar. El texto de la maqueta "el anterior ya no sirve" se reemplaza por "Guardá este link para volver a tu turno" (texto nuevo, se informa al Director).
- F11–F13, F15, F16: como propone Frontend. F14: se actualizan esos E2E.
- F9: sin cambios por ahora (una sola zona).

### Límites por turno (D-57, 2026-12-26)
Reprogramar entrega un link nuevo, así que el límite por link no alcanza solo.
- **Acciones:** `cancel` y `reschedule` se limitan además a 10 por turno y por hora, sumando todos sus links. Se agrega a los límites por link (10/hora) y por IP (30/min). Al excederlo, misma respuesta que con el límite por link: `429 RATE_LIMITED` con `Retry-After`. Las lecturas no cuentan.
- **Avisos al negocio:** hasta 10 enviados por turno cada 24 h (nueva, cancelación y reprogramación, sumando todos los destinatarios). Los que lo superan quedan `cancelado` con `cancel_reason = tope_turno`; la acción del cliente no falla.
