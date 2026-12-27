# Etapa 8: implementación del servidor (para Frontend)

Contrato: `etapa-8.md` (desvíos en su §9, "Backend"). Tipos y esquemas: `src/contracts/agenda.ts` y `src/contracts/clients.ts`.

## Rutas

| Ruta | Quién | Cuerpo o query | Respuesta |
|---|---|---|---|
| `GET /api/v1/panel/agenda` | ambos | `from`, `days=1\|7`, `professionalId?` | `AgendaDto` |
| `GET /api/v1/panel/appointments/{id}` | ambos (propios) | | `AppointmentDetailDto` |
| `POST /api/v1/panel/appointments` | ambos (su agenda) | `client`, `serviceId`, `professionalId`, `startsAt`, `comment?`, `allowOverTimeOff?`, `allowOutsideHours?` | 201 `CreatedAppointmentDto` (200 si era un reintento) |
| `POST …/appointments/{id}/cancel` | ambos (propios) | `version`, `reason?` | `ChangedAppointmentDto` |
| `POST …/appointments/{id}/move` | dueño | `version`, `startsAt`, `professionalId`, `allow…?` | `ChangedAppointmentDto` |
| `POST …/appointments/{id}/attendance` | ambos (propios) | `version`, `value: "asistio"\|"no_vino"\|null` | `ChangedAppointmentDto` |
| `POST /api/v1/panel/notifications/{id}/resend` | ambos (propios) | `version` | `{ id, status }` |
| `GET /api/v1/panel/client-lookup` | ambos | `q` (2 o más) | `{ clients }` (máx. 20) |
| `GET /api/v1/panel/clients` | dueño | `q?`, `cursor?` | `ClientListDto` (de a 50) |
| `GET /api/v1/panel/clients/{id}` | dueño | `historyCursor?` | `ClientFileDto` (historial de a 20) |
| `PATCH /api/v1/panel/clients/{id}` | dueño | `name?`, `phone?`, `email?`, `internalNote?` | `ClientFileDto` |
| `POST …/clients/{id}/cancel-future` | dueño | `appointments: [{ id, version }]`, `reason?` | `CancelFutureDto` |
| `POST …/clients/{id}/anonymize` | dueño | `confirm: true` | `{ anonymizedAt }` |

Para el formulario de turno manual: `GET /panel/services` (con `professionalIds`) y `GET /panel/professionals`.

Comunes: `401`, `403 FORBIDDEN` (rol, o turno de otro profesional), `403 READ_ONLY` (suspendido), `404` (otro negocio o inexistente), `400`/`422 VALIDATION_ERROR` (`fields`), `429` (turno manual: 60 por negocio y hora, D-70; reenviar: 3 por turno en 24 h; cancelar en lote: 10 por usuario y hora). Toda mutación lleva `Content-Type: application/json` y `Origin` propio.

## Tope de turnos manuales (D-70)

`POST /api/v1/panel/appointments` admite **60 altas por negocio por hora**, sumando al dueño y a los profesionales. La 61 responde `429`, con `Retry-After` en segundos, y no guarda el turno ni manda emails:

```json
{"error":{"code":"RATE_LIMITED","message":"Se llegó al máximo de 60 turnos cargados a mano en una hora. Probá de nuevo más tarde."}}
```

- **Qué cuenta:** solo los turnos que se guardan. No cuentan los rechazos (`400`, `404`, `409`, `422`), los pedidos de confirmación (`OVER_TIME_OFF`, `OUTSIDE_WORKING_HOURS`) ni el reintento del mismo pedido (`200`). Cancelar un turno no devuelve cupo.
- **Ventana:** fija de una hora desde la primera alta contada (la misma de los demás límites). En el borde entre dos ventanas pueden entrar hasta 120 en pocos minutos.
- **Texto para la pantalla** (propuesto): "Se llegó al máximo de 60 turnos cargados a mano en una hora. Esperá {tiempo} y probá de nuevo.", con `{tiempo}` = `waitText(retryAfter)`. Hoy `problemaDe` cae en `generalMessage` y ya muestra "Hiciste muchos pedidos seguidos. Esperá {tiempo} y probá de nuevo.": funciona sin cambios.
- Los emails de confirmación siguen además con D-54 (10 por destinatario y por día).

## Cambios tras la revisión (BE-1 y BE-2)

- **"No vino" libera el horario** (D-66 ajustada, migración 0012). Ocupan solo `confirmado` y `asistio`. En la agenda un turno `no_vino` sigue viniendo en `appointments` y puede quedar **superpuesto** con otro cargado después en ese hueco: la pantalla tiene que mostrar los dos.
- `can.attendance` es `true` en turnos `confirmado`, `asistio` o `no_vino` ya empezados (dueño: todos; profesional: propios; negocio suspendido: nunca). Sigue en `true` en un `no_vino` con el hueco tomado: el choque lo informa el `POST`.
- `POST …/attendance`: si el turno está en `no_vino` y el horario ya tiene otro turno, pasar a `asistio` o a `null` responde `409 SLOT_TAKEN` (`conflict: null`) y no cambia nada:
  ```json
  {"conflict":null,"error":{"code":"SLOT_TAKEN","message":"Ese horario ya tiene otro turno: no se puede cambiar la marca de este."}}
  ```
- `POST /api/v1/manage/{token}/reschedule` exige `expectedStartsAt` y puede responder `409 APPOINTMENT_CHANGED` (detalle y ejemplos en `etapa-7-implementacion.md`). Sin el campo: `400` con `fields.expectedStartsAt`.

## Qué tiene que hacer la pantalla

- Mandar la `version` del turno que se está mostrando. Ante `409 APPOINTMENT_CHANGED`, mostrar el mensaje y volver a pedir el detalle (no se mandó ningún email).
- Turno manual y mover: ante `OVER_TIME_OFF` u `OUTSIDE_WORKING_HOURS` con `canConfirm: true`, preguntar y repetir el mismo pedido sumando `allowOverTimeOff` o `allowOutsideHours` (se acumulan). `SLOT_TAKEN` no se puede forzar; `conflict` puede venir `null` si el hueco se tomó en ese instante.
- Los botones salen de `can` y `canCreate`; no deducirlos del rol.
- `emailSent`: `null` significa que no había email que mandar ("Sin email: avisale vos" si el turno no tiene email), `false` que no salió.
- El nombre en pantalla es el del turno (`clientName`, `client.name`), no el de la ficha. Con `client.anonymizedAt`, no ofrecer llamar ni WhatsApp.
- WhatsApp solo en celulares: `isArMobile` de `@/domain/phone`.
- "Escribinos": `supportEmail()` de `@/config/support` en un componente de servidor (p. ej. el layout), que se lo pasa a los de cliente como propiedad. No importarlo desde un componente de cliente (no ve la variable).
- "Hoy" y la línea de ahora, en hora de Argentina (`timeZone`).
- La agenda del día trae `appointments` y `cancelled` por separado; un turno que cruza la medianoche viene en los dos días.

## Ejemplos reales

Capturados contra `next start` local con datos de prueba (2026-12-26).

### Turno manual

`POST /api/v1/panel/appointments`

```json
{"client":{"name":"Martín Pérez","phone":"11 4444-1234","email":"martin@example.com"},"serviceId":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T10:00:00-03:00"}
```

Respuesta 201:

```json
{"appointment":{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798549200000.0e42613b-43fc-4f83-a8f6-648a9fabce56","status":"confirmado","source":"manual","startsAt":"2026-12-29T10:00:00.000-03:00","endsAt":"2026-12-29T10:30:00.000-03:00","createdAt":"2026-12-26T22:07:28.330-03:00","durationMin":30,"priceCents":900000,"service":{"id":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","name":"Corte"},"professional":{"id":"0e42613b-43fc-4f83-a8f6-648a9fabce56","displayName":"Dueña Ejemplo","active":true},"client":{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com","comment":null,"anonymizedAt":null,"fileName":null},"cancelledBy":null,"cancelledAt":null,"cancelReason":null,"changes":[],"notifications":[{"id":"ba153dd0-6193-481d-afa4-d38997130d4a","kind":"confirmacion","status":"enviado","at":"2026-12-26T22:07:28.377-03:00","canResend":false},{"id":"75fa1f62-0f95-4e79-ac18-33211c056545","kind":"recordatorio","status":"pendiente","at":"2026-12-28T10:00:00.000-03:00","canResend":false}],"clientHistory":null,"can":{"cancel":true,"move":true,"attendance":false}},"emailSent":true}
```

### Superposición

`POST /api/v1/panel/appointments`

```json
{"client":{"name":"Otra Persona","phone":"11 4444-9999"},"serviceId":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T10:15:00-03:00"}
```

Respuesta 409:

```json
{"conflict":{"clientName":"Martín Pérez","startsAt":"2026-12-29T10:00:00.000-03:00","endsAt":"2026-12-29T10:30:00.000-03:00"},"error":{"code":"SLOT_TAKEN","message":"Ese horario se pisa con el turno de Martín Pérez, de 10:00 a 10:30. Elegí otro."}}
```

### Fuera de horario (pide confirmación)

`POST /api/v1/panel/appointments`

```json
{"client":{"name":"Otra Persona","phone":"11 4444-9999"},"serviceId":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T20:00:00-03:00"}
```

Respuesta 409:

```json
{"canConfirm":true,"error":{"code":"OUTSIDE_WORKING_HOURS","message":"Está fuera del horario de atención de Dueña Ejemplo. ¿Cargarlo igual?"}}
```

### Agenda del día

`GET /api/v1/panel/agenda?from=2026-12-29&days=1`

Respuesta 200:

```json
{"timeZone":"America/Argentina/Buenos_Aires","from":"2026-12-29","days":1,"canCreate":true,"hasBookableService":true,"professionals":[{"id":"0e42613b-43fc-4f83-a8f6-648a9fabce56","displayName":"Dueña Ejemplo","active":true,"canCreate":true}],"appointments":[{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798549200000.0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T10:00:00.000-03:00","endsAt":"2026-12-29T10:30:00.000-03:00","status":"confirmado","source":"manual","clientName":"Martín Pérez","service":{"id":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","name":"Corte","durationMin":30},"professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","emailIssue":false,"outsideHours":false,"overTimeOff":false,"can":{"cancel":true,"move":true,"attendance":false}}],"cancelled":[],"timeOff":[],"workingHours":[{"professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","date":"2026-12-29","start":"09:00","end":"18:00"}]}
```

### Mover

`POST /api/v1/panel/appointments/f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2/move`

```json
{"version":"confirmado.1798549200000.0e42613b-43fc-4f83-a8f6-648a9fabce56","professionalId":"0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T11:00:00-03:00"}
```

Respuesta 200:

```json
{"appointment":{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56","status":"confirmado","source":"manual","startsAt":"2026-12-29T11:00:00.000-03:00","endsAt":"2026-12-29T11:30:00.000-03:00","createdAt":"2026-12-26T22:07:28.330-03:00","durationMin":30,"priceCents":900000,"service":{"id":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","name":"Corte"},"professional":{"id":"0e42613b-43fc-4f83-a8f6-648a9fabce56","displayName":"Dueña Ejemplo","active":true},"client":{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com","comment":null,"anonymizedAt":null,"fileName":null},"cancelledBy":null,"cancelledAt":null,"cancelReason":null,"changes":[{"changedAt":"2026-12-26T22:07:28.568-03:00","changedBy":"negocio","oldStartsAt":"2026-12-29T10:00:00.000-03:00","newStartsAt":"2026-12-29T11:00:00.000-03:00","oldProfessional":"Dueña Ejemplo","newProfessional":"Dueña Ejemplo"}],"notifications":[{"id":"ba153dd0-6193-481d-afa4-d38997130d4a","kind":"confirmacion","status":"enviado","at":"2026-12-26T22:07:28.377-03:00","canResend":false},{"id":"8068c403-46bf-4cf8-af29-4e37342d5114","kind":"reprogramacion","status":"enviado","at":"2026-12-26T22:07:28.606-03:00","canResend":false},{"id":"5ffc9738-3109-4df4-88ce-2a084bc3f81b","kind":"recordatorio","status":"pendiente","at":"2026-12-28T11:00:00.000-03:00","canResend":false}],"clientHistory":null,"can":{"cancel":true,"move":true,"attendance":false}},"changed":true,"emailSent":true}
```

### Detalle del turno

`GET /api/v1/panel/appointments/f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2`

Respuesta 200:

```json
{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56","status":"confirmado","source":"manual","startsAt":"2026-12-29T11:00:00.000-03:00","endsAt":"2026-12-29T11:30:00.000-03:00","createdAt":"2026-12-26T22:07:28.330-03:00","durationMin":30,"priceCents":900000,"service":{"id":"e20b1b19-20f7-496e-9167-f3b7f9d4bf16","name":"Corte"},"professional":{"id":"0e42613b-43fc-4f83-a8f6-648a9fabce56","displayName":"Dueña Ejemplo","active":true},"client":{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com","comment":null,"anonymizedAt":null,"fileName":null},"cancelledBy":null,"cancelledAt":null,"cancelReason":null,"changes":[{"changedAt":"2026-12-26T22:07:28.568-03:00","changedBy":"negocio","oldStartsAt":"2026-12-29T10:00:00.000-03:00","newStartsAt":"2026-12-29T11:00:00.000-03:00","oldProfessional":"Dueña Ejemplo","newProfessional":"Dueña Ejemplo"}],"notifications":[{"id":"ba153dd0-6193-481d-afa4-d38997130d4a","kind":"confirmacion","status":"enviado","at":"2026-12-26T22:07:28.377-03:00","canResend":false},{"id":"8068c403-46bf-4cf8-af29-4e37342d5114","kind":"reprogramacion","status":"enviado","at":"2026-12-26T22:07:28.606-03:00","canResend":false},{"id":"5ffc9738-3109-4df4-88ce-2a084bc3f81b","kind":"recordatorio","status":"pendiente","at":"2026-12-28T11:00:00.000-03:00","canResend":false}],"clientHistory":null,"can":{"cancel":true,"move":true,"attendance":false}}
```

### Vino antes de la hora (error)

`POST /api/v1/panel/appointments/f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2/attendance`

```json
{"version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56","value":"asistio"}
```

Respuesta 409:

```json
{"reason":"not_started","error":{"code":"ACTION_NOT_ALLOWED","message":"Todavía no empezó: no se puede marcar la asistencia."}}
```

### El turno cambió

`POST /api/v1/panel/appointments/f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2/cancel`

```json
{"version":"vieja"}
```

Respuesta 409:

```json
{"error":{"code":"APPOINTMENT_CHANGED","message":"Este turno cambió mientras lo mirabas. Revisá los datos y probá de nuevo."}}
```

### Reenviar

`POST /api/v1/panel/notifications/8068c403-46bf-4cf8-af29-4e37342d5114/resend`

```json
{"version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56"}
```

Respuesta 200:

```json
{"id":"8068c403-46bf-4cf8-af29-4e37342d5114","status":"enviado"}
```

### Buscador del turno manual

`GET /api/v1/panel/client-lookup?q=mart`

Respuesta 200:

```json
{"clients":[{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com"}]}
```

### Lista de clientes

`GET /api/v1/panel/clients?q=perez`

Respuesta 200:

```json
{"clients":[{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com"}],"nextCursor":null}
```

### Ficha

`GET /api/v1/panel/clients/7ced4cee-a517-41f7-8c72-3306696b5245`

Respuesta 200:

```json
{"client":{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com","internalNote":null,"createdAt":"2026-12-26T22:07:28.330-03:00","anonymizedAt":null},"counts":{"total":1,"attended":0,"noShow":0,"cancelledByClient":0,"cancelledByBusiness":0},"upcoming":[{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T11:00:00.000-03:00","endsAt":"2026-12-29T11:30:00.000-03:00","status":"confirmado","serviceName":"Corte","professionalName":"Dueña Ejemplo","clientName":"Martín Pérez","clientEmail":"martin@example.com","cancellable":true}],"history":[],"nextHistoryCursor":null,"can":{"edit":true,"cancelFuture":true,"anonymize":false}}
```

### Guardar la nota

`PATCH /api/v1/panel/clients/7ced4cee-a517-41f7-8c72-3306696b5245`

```json
{"internalNote":"Prefiere la mañana"}
```

Respuesta 200:

```json
{"client":{"id":"7ced4cee-a517-41f7-8c72-3306696b5245","name":"Martín Pérez","phone":"+5491144441234","email":"martin@example.com","internalNote":"Prefiere la mañana","createdAt":"2026-12-26T22:07:28.330-03:00","anonymizedAt":null},"counts":{"total":1,"attended":0,"noShow":0,"cancelledByClient":0,"cancelledByBusiness":0},"upcoming":[{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56","startsAt":"2026-12-29T11:00:00.000-03:00","endsAt":"2026-12-29T11:30:00.000-03:00","status":"confirmado","serviceName":"Corte","professionalName":"Dueña Ejemplo","clientName":"Martín Pérez","clientEmail":"martin@example.com","cancellable":true}],"history":[],"nextHistoryCursor":null,"can":{"edit":true,"cancelFuture":true,"anonymize":false}}
```

### Borrar datos con turnos futuros (error)

`POST /api/v1/panel/clients/7ced4cee-a517-41f7-8c72-3306696b5245/anonymize`

```json
{"confirm":true}
```

Respuesta 409:

```json
{"error":{"code":"HAS_FUTURE_APPOINTMENTS","message":"Primero cancelá sus turnos futuros."}}
```

### Cancelar turnos futuros

`POST /api/v1/panel/clients/7ced4cee-a517-41f7-8c72-3306696b5245/cancel-future`

```json
{"appointments":[{"id":"f1fa2bb2-77bf-4936-8e6f-031cc8b7a3e2","version":"confirmado.1798552800000.0e42613b-43fc-4f83-a8f6-648a9fabce56"}]}
```

Respuesta 200:

```json
{"requested":1,"cancelled":1,"skipped":[]}
```

### Borrar datos del cliente

`POST /api/v1/panel/clients/7ced4cee-a517-41f7-8c72-3306696b5245/anonymize`

```json
{"confirm":true}
```

Respuesta 200:

```json
{"anonymizedAt":"2026-12-26T22:07:29.174-03:00"}
```
