# BENi — Contrato de la etapa 8: agenda, turnos del panel y clientes

- **Responsable:** Líder Técnico (2026-12-26).
- **Estado:** BORRADOR. Backend y Frontend lo revisan en §9 antes de construir.
- **Spec:** `docs/specs/etapa-8.md` (HU-PAN-01..08 y HU-PRF-01..02, con la tabla de permisos de §3). La spec manda en comportamiento y textos. Las PP-1..22 se construyen con la propuesta del PO y quedan marcadas para que el Director las confirme.
- **Decisiones que aplica:** D-66, D-67 y D-68 (abajo), además de DIR-06..08.
- **Complementa:** `README.md`, `modelo-de-datos.md`, `etapa-4-5.md`, `etapa-6.md`, `etapa-7.md` (+ implementación) y `invitaciones-duenos.md`.
- **Maquetas aprobadas:** `panel-agenda-dia.html` y `panel-agenda-semana.html`. Clientes, ficha, detalle y turno manual no tienen maqueta: se construyen con el lenguaje aprobado (DESIGN.md y dirección de arte) y quedan marcados para que el Director los confirme.

## 0. Reglas comunes
- **Rutas y acceso:**
  - Todo vive bajo `/api/v1/panel/...`, con el negocio activo de la sesión y `requireMembership`.
  - Un recurso de otro negocio responde `404`.
  - La acción de un profesional sobre un turno ajeno responde `403 FORBIDDEN`, sin modificar nada (HU-PRF-02).
- **Permisos:** siguen la tabla de §3 de la spec. Se calculan en el servidor, en una sola función por recurso, que también devuelve `can*` para que la pantalla oculte botones. La pantalla no deduce permisos por su cuenta.
- **Negocio suspendido:** las escrituras dan `403 READ_ONLY`, por la regla que ya existe en `requireMembership`. Las lecturas funcionan.
- **Fechas:**
  - Las fechas vienen con el offset del negocio (`toZonedIso`).
  - Los días son `YYYY-MM-DD` en `America/Argentina/Buenos_Aires`.
  - Un turno que cruza la medianoche aparece en los dos días.
- **Caché:** toda escritura que cambie la ocupación (manual, cancelar, mover, cancelación en lote, anonimizar) llama a `invalidatePublicPage(slug)`.

## 1. Decisiones técnicas nuevas
- **D-66. Ocupación.** Un turno `asistio` o `no_vino` sigue ocupando su horario.
  - La restricción de exclusión pasa de `status = 'confirmado'` a `status IN ('confirmado','asistio','no_vino')`, con una migración que recrea la restricción.
  - El motor de disponibilidad (reserva online, link de gestión y panel) usa los mismos estados.
  - Se define una sola constante de estados que ocupan, usada por el SQL y por el código.
  - Cubre el riesgo 1 de la spec (criterio 02.6).
- **D-67. Anonimizar** (HU-PAN-08).
  - `client.phone_e164` pasa a ser nullable, con `CHECK (anonymized_at IS NOT NULL OR phone_e164 IS NOT NULL)`, y se agrega `client.anonymized_at`.
  - Con el teléfono en null, `phone_key` también queda null, y la unicidad sigue valiendo para los demás.
  - Al anonimizar:
    - el nombre pasa a "Cliente anonimizado" y se borran el email, el teléfono y la nota;
    - en sus turnos se borran `client_email` y `client_comment`, `client_name` pasa a "Cliente anonimizado" y se borra el `cancel_reason`;
    - en `notification` se borra `to_email`, o se borran las filas cerradas;
    - se borran todos sus `manage_token`.
  - Se conservan fecha, servicio, profesional, precio y estado.
  - Todo ocurre en una transacción.
  - Primero hay que cancelar sus turnos futuros (PP-20). Si quedan turnos futuros confirmados, responde `409 HAS_FUTURE_APPOINTMENTS`.
  - No se deshace.
  - La auditoría del negocio (si existe) no guarda datos personales.
- **D-68. Mover desde el panel.**
  - No revoca los links del cliente: el link muestra siempre el estado actual del turno. Si el cliente tiene email, recibe `reprogramacion` con un link nuevo.
  - Se aparta de PP-16, que proponía matar el link viejo: así un cliente sin email no pierde el acceso. Queda marcado para que el Director lo confirme.
  - Registra `appointment_change.changed_by = 'negocio'`.

## 2. Datos (migración nueva)
- La restricción de D-66.
- Las columnas `client` de D-67.
- `appointment.cancelled_by` acepta `'negocio'`. Ya existe como texto: verificar.
- `appointment_change.changed_by` acepta `'negocio'`.
- Índices: `appointment (business_id, starts_at)` y `(professional_id, starts_at)`, que ya existen; `client (business_id, lower(name))`, que ya existe. Agregar los que hagan falta para la búsqueda por teléfono.

## 3. Agenda
### `GET /api/v1/panel/agenda?from=YYYY-MM-DD&days=1|7&professionalId=uuid?`
Respuesta:
```json
{
  "from": "...", "days": 1,
  "professionals": [{ "id", "displayName", "active": true, "canCreate": true }],
  "appointments": [{
    "id", "startsAt", "endsAt", "status", "source": "online" | "manual",
    "clientName", "service": { "id", "name", "durationMin" },
    "professionalId", "emailIssue": false,
    "can": { "cancel", "move", "attendance" }
  }],
  "timeOff": [{ "id", "professionalId": null | "uuid", "startsAt", "endsAt", "kind" }],
  "workingHours": [{ "professionalId", "date", "start": "HH:MM", "end": "HH:MM" }]
}
```
- **Profesional:** recibe solo su columna y sus turnos. Si pide otro `professionalId`, recibe `403`.
- **Turnos que se listan:** confirmados, asistió y no vino. Los cancelados van en `cancelled: [...]` (PP-9).
- **`emailIssue`:** `true` si hay algún email al cliente en estado `fallido` o `cancelado` por un tope, de modo que el cliente no lo recibió.
- **Rendimiento (HU-PAN-01):** 50 turnos en un día responden en menos de 2 s, contando la carga en el navegador. Se mide.

### `GET /api/v1/panel/appointments/{id}` (detalle, HU-PAN-06)
Devuelve:
- el turno completo;
- el cliente: id, nombre, teléfono, email del turno y comentario;
- `cancelReason` y `cancelledBy`;
- `changes`: el historial de movimientos;
- `notifications`: `[{ "id", "kind", "status": "enviado" | "pendiente" | "no_enviado", "at", "canResend" }]`. `no_enviado` corresponde a `fallido` o a `cancelado` por un tope. No incluye `last_error` en bruto.
- `can`: los permisos del usuario sobre el turno.

## 4. Acciones sobre turnos
| Método y ruta | Reglas |
|---|---|
| `POST /api/v1/panel/appointments` (manual, HU-PAN-02) | Ver detalle abajo |
| `POST /api/v1/panel/appointments/{id}/cancel` `{ reason?: string ≤200 }` | Usa `cancelAppointment(businessId, id, 'negocio', reason)` (etapa 7 §5). El cliente recibe `cancelacion` sin el motivo (PP-15). No va aviso al negocio. Idempotente. Un turno ya cancelado o terminado da `409 ACTION_NOT_ALLOWED` |
| `POST /api/v1/panel/appointments/{id}/move` `{ startsAt, professionalId }` | Solo el dueño (PP-8). Mismas validaciones que el manual. Es atómico: si choca, `409 SLOT_TAKEN` y el original queda intacto. Aplica D-68. El recordatorio viejo se anula y se agenda uno nuevo |
| `POST /api/v1/panel/appointments/{id}/attendance` `{ value: "asistio" \| "no_vino" \| null }` | Solo si `startsAt <= ahora`; si no, `409`. `null` vuelve a `confirmado` (PP-17) |
| `POST /api/v1/panel/notifications/{id}/resend` | PP-14. Solo emails al cliente en estado `no_enviado`. Mismo destinatario. Respeta el tope D-54. Usa la cola de la etapa 7 |

Detalle de `POST /api/v1/panel/appointments` (HU-PAN-02):
- **Body:** `{ client: { id } | { name, phone, email? }, serviceId, professionalId, startsAt, allowOverTimeOff?: boolean }`.
- **Validaciones:**
  - Saltea la anticipación mínima y el horario (P20, PP-3).
  - No admite días pasados (PP-6).
  - Admite hasta 365 días hacia adelante (PP-7).
  - El inicio va en múltiplos de 5 minutos (PP-5).
  - No admite superposición (`409 SLOT_TAKEN`).
  - Sobre un bloqueo responde `409 OVER_TIME_OFF`, salvo que venga `allowOverTimeOff` y el rol lo permita (PP-4).
  - Un profesional inactivo no recibe turnos (PP-22).
  - No aplica el tope por teléfono (PP-11).
- **Datos:** `source = 'manual'`. `client_name` y `client_email` del turno salen de lo que se cargó.
- **Cliente nuevo:** se usa `findOrCreateClientByPhone`. Un cliente existente no se modifica (D-47).
- **Email:** si hay email, se envía `confirmacion` con link de gestión.
- **Profesional:** solo puede usar su propio `professionalId`.

## 5. Clientes (solo el dueño; PP-12)
| Método y ruta | Reglas |
|---|---|
| `GET /api/v1/panel/clients?q=&cursor=` | Búsqueda por nombre (sin acentos ni mayúsculas) o por teléfono (normalizado con el parser de teléfonos). Orden alfabético, con paginado. Los anonimizados se excluyen |
| `GET /api/v1/panel/clients/{id}` | Ficha con conteos (turnos, vino, no vino, cancelaciones), turnos pasados y futuros, nota y `can` |
| `PATCH /api/v1/panel/clients/{id}` `{ name?, phone?, email?, internalNote? }` | Un teléfono duplicado da `409 PHONE_TAKEN`. No cambia los turnos ya cargados (PP-18). La nota tiene hasta 500 caracteres |
| `POST /api/v1/panel/clients/{id}/cancel-future` `{ reason? }` | HU-PAN-07. Cancela uno por uno con `cancelAppointment` dentro de una transacción. Los emails respetan D-54. Responde `{ cancelled: n }` |
| `POST /api/v1/panel/clients/{id}/anonymize` `{ confirm: true }` | HU-PAN-08 y D-67 |

- **Profesional:** para el historial de un cliente dentro de un turno propio, `GET /api/v1/panel/appointments/{id}` incluye `clientHistory` con solo los turnos de ese profesional con ese cliente.

## 6. DIR-06..08 en esta etapa
- **DIR-06, QR del 2FA:**
  - Lo hace Frontend en `/admin`, generado en el navegador.
  - La librería se elige verificando que exista en npm, su licencia (MIT o ISC) y su mantenimiento, y se registra en STACK.md.
  - La clave manual se mantiene.
  - El `otpauth://` no se registra en logs y no sale a ningún servicio.
- **DIR-07, retención:**
  - `POST /api/cron/maintenance` borra:
    - las filas de `notification` con estado final (`enviado`, `fallido`, `cancelado`) cuyo `created_at` tenga más de 6 meses y cuyo turno ya haya terminado, o que no tengan turno;
    - los `access_request` `descartado` con `resolved_at` de más de 6 meses.
  - No toca `admin_audit_log`.
  - Tests de borde: 6 meses menos 1 día y más 1 día; una notificación vieja de un turno todavía futuro se conserva.
- **DIR-08, contacto de soporte:**
  - Un solo lugar, `src/config/support.ts`, con la variable `SUPPORT_EMAIL` y valor por defecto `facu785@gmail.com`.
  - Se usa en los textos "Escribinos" como link `mailto:`.
  - No se usa como remitente ni en tests de envío. Los tests que verifiquen el texto lo sobrescriben con un email `@example.com`.
- **QAI-03:** margen de la tarjeta "¿Quiénes lo hacen?" (Frontend).

## 7. Pantallas (Frontend)
- **Agenda:** `/panel/agenda` (día y semana) según las maquetas.
  - Columnas por profesional en la vista día.
  - Celular primero, con días deslizables.
  - "Hoy" siempre visible.
  - Refresco cada 60 s (PP-10).
  - El nombre del servicio nunca se corta en turnos de 15, 30, 45 o 60 min a 360, 375 y 1280 px (PP-1: las horas con turnos cortos crecen).
- **Detalle del turno:**
  - En celular es una hoja; en escritorio, un panel lateral.
  - Muestra el estado de los emails con "no enviado" y Reenviar.
  - Acciones: cancelar (con motivo), mover y Vino / No vino.
- **Turno manual:** selector de cliente (buscar o crear), servicio, profesional, día y hora en pasos de 5 minutos, con confirmación sobre bloqueo.
- **Clientes:** listado con búsqueda; ficha con historial, nota, edición, "Cancelar turnos futuros" y "Borrar datos del cliente" (con casilla, PP-21).
- **Profesional:** solo su agenda, sin la sección Clientes.
- **Suspendido:** todo se ve, sin botones de escritura.
- **Color de marca:** según DESIGN.md (D-35 de la spec v1: el color de marca va en la página pública y los emails, y el panel es neutro). Si la maqueta de la agenda usa el color, se respeta la maqueta.
- **Capturas** a 375 y 1280 de cada pantalla y estado.

## 8. Pruebas mínimas
- Permisos con la tabla completa: dueño, profesional propio, profesional ajeno, otro negocio y suspendido.
- Las reglas de cada acción.
- D-66: no se puede reservar online encima de un turno "Vino" en curso.
- D-67 completo, sin datos personales residuales en turnos, emails ni tokens.
- Cancelar o mover contra una reserva simultánea.
- Invalidación de la página pública.
- Reenviar respetando el tope.
- Retención con sus bordes.
- 50 turnos en menos de 2 s.
- E2E en navegador real, en celular emulado y escritorio, con axe y los 15/30/45/60 min sin cortes.

## 9. Revisión
(Backend y Frontend anotan acá sus observaciones; el Líder decide.)

### Backend

Revisión del 2026-12-26 contra el código. Ejemplos y detalle en `etapa-8-implementacion.md`.

**Para el Líder: cambian algo visible o de producto y NO las cambié**

- **BE-1. D-66 contra la spec (No vino).** La spec 02.6 dice que un turno "No vino" LIBERA su horario y 04.4 describe el choque al corregirlo. D-66 (y §1) dicen que lo sigue ocupando. Construí D-66, como pide la tarea. Efecto: tras marcar "No vino" no se puede cargar a otra persona en lo que queda de ese turno, y 04.4 no puede ocurrir. Propuesta: si se quiere la spec, sacar `no_vino` de `OCCUPYING_STATUSES` y recrear la restricción (una línea y una migración).
- **BE-2. E8-06 con D-68.** Los links no se revocan al mover. Si el cliente tiene la pantalla abierta desde antes y confirma otro horario, pisa el cambio del negocio (la API del link no recibe lo que el cliente estaba mirando). Cancelar o ver muestran siempre el estado real. Propuesta: que `POST /manage/{token}/reschedule` acepte `expectedStartsAt` y responda "cambió" si no coincide (toca etapa 7 y Frontend).
- **BE-3. D-68 contra 03.9 y 03.11** (la spec dice que los links anteriores dejan de servir). Seguí D-68, que ya está "a confirmar por el Director".

**Desvíos aplicados para cumplir la spec (el contrato no alcanzaba)**

- **BE-4. `version` obligatoria** en cancel, move, attendance y resend (E8-05, E8-07). Viene en la agenda, el detalle y la ficha. Si no coincide: `409 APPOINTMENT_CHANGED`.
- **BE-5. Turno manual:** `comment` (02.1), `allowOutsideHours` (02.4, `409 OUTSIDE_WORKING_HOURS`) y, con `client: { id }`, `name` y `email` opcionales (02.9).
- **BE-6. Cancelar repetido** responde 200 con `changed: false` (03.5), no 409.
- **BE-7. `cancel-future`** recibe `appointments: [{ id, version }]` (07.1 deja desmarcar) y responde `{ requested, cancelled, skipped }` (07.4). Cada turno en su transacción: una sola transacción contradecía "los demás se cancelan igual".
- **BE-8. Ruta nueva `GET /panel/client-lookup`** (02.2): `/panel/clients` es solo del dueño. Al profesional le devuelve el nombre y email de SU último turno con cada cliente, no los de la ficha; si no, cargar un turno con un teléfono ajeno le mostraba después la ficha.
- **BE-9. Anonimizado: "Cliente eliminado"** (spec), no "Cliente anonimizado" (§1).
- **BE-10. Columnas nuevas no previstas:** `notification.created_at` (DIR-07 la pedía y no existía; las filas viejas toman su fecha de envío o programación) y `client.anonymized_by` (08.7).
- **BE-11. Datos de más en las respuestas:** `outsideHours` y `overTimeOff` (01.6), `canCreate` y `hasBookableService` (01.8, 01.9), `fileName` (06.3).
- **BE-12. Mover** también corre el vencimiento de los links vigentes al horario nuevo; sin esto, D-68 dejaba links vencidos antes del turno.

**Valores e interpretaciones a confirmar**

- **BE-13.** Límites (S-8): reenviar, 3 por turno cada 24 h (spec); cancelar en lote, 10 pedidos por usuario y hora.
- **BE-14.** E8-04: para mover un turno de un servicio desactivado, el profesional de destino tiene que estar activo y hacer ese servicio.
- **BE-15.** "Fuera de horario" mira de inicio a fin del turno, sin el descanso.

### Decisiones del Líder sobre la revisión de Backend (2026-12-26)
- Se aceptan BE-1..BE-15 y los desvíos aplicados (`version` obligatoria, `cancel-future` con versiones, `client-lookup`, "Cliente eliminado").
- BE-1: vale la spec (02.6 y 04.4): "No vino" LIBERA el horario. Ocupan solo `confirmado` y `asistio`. D-66 ajustada.
- BE-2: SE APLICA. `POST /manage/{token}/reschedule` recibe `expectedStartsAt`; si no coincide con el turno actual, `409 APPOINTMENT_CHANGED` y la pantalla de gestión vuelve a pedir el GET.
- BE-3: D-68 se mantiene y queda para confirmar por el Director.
- BE-13: límites aceptados (reenviar 3 por turno cada 24 h; cancelación en lote 10 pedidos por usuario por hora).
- Prueba intermitente de 20 inserciones: aceptar `40P01` o `23P01`, verificando que entre exactamente un turno.
