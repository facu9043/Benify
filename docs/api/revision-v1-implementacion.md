# Revisión v1, fase 1: implementación del servidor

Contrato: `revision-v1-fase-1.md`. Evidencia: `docs/evidencia/revision-v1-backend.txt`. Los ejemplos salen de un
`next start` local con datos de prueba (ids recortados con `…`).

## Migraciones
- `0013_campanita.sql`: tabla `owner_notification`, CHECK, `UNIQUE (business_id, source_key)`, dos índices, FK con
  borrado en cascada y permisos de `beni_app` (SELECT, INSERT, DELETE y UPDATE **solo de `read_at`**).
- `0014_redaccion_auditoria.sql`: `admin_audit_log_redacted(jsonb)`, trigger `admin_audit_log_reject_change` ajustado
  y `redact_access_request_audit(uuid)` (SECURITY DEFINER, `search_path` fijo, EXECUTE solo `beni_app`).

## Campanita
Las tres rutas: solo dueño del negocio activo; funcionan con el negocio suspendido; `Cache-Control: private, no-store`
también en los errores. Errores: `401 UNAUTHENTICATED`, `403 FORBIDDEN` (profesional u Origin ajeno),
`409 NO_ACTIVE_BUSINESS`, `400 VALIDATION_ERROR`, `415 UNSUPPORTED_MEDIA_TYPE`, `404 NOT_FOUND` (cursor).
Tipos en `src/contracts/owner-notifications.ts` (`OwnerNotificationDto`, unión por `kind`).

`GET /api/v1/panel/notifications?before={id}` (sin `before`: la primera página, 20 como máximo)
```json
{"items":[
  {"id":"8dd6…","kind":"negocio_suspendido","data":{},"createdAt":"2026-12-27T16:03:06.918-03:00","readAt":null},
  {"id":"96d8…","kind":"prueba_extendida","data":{"newEnd":"2027-02-02"},"createdAt":"2026-12-27T16:03:06.868-03:00","readAt":null}],
 "unread":2,"hasMore":false}
```
`before` es el id del último aviso que ya se tiene. Si no es un aviso del negocio activo (ajeno, inexistente o ya
borrado por antigüedad) responde 404: volver a pedir desde el principio. `unread` es el total del negocio.

`GET /api/v1/panel/notifications/unread-count` → `{"unread":2}`

`POST /api/v1/panel/notifications/read` con `{"ids":["8dd6…"]}` (1 a 50) o `{"all":true}` → `{"unread":1}`.
Ids ajenos o inexistentes se ignoran. Repetirlo conserva la primera fecha de lectura. Un cuerpo `{}` →
```json
{"error":{"code":"VALIDATION_ERROR","message":"Revisá los datos ingresados.","fields":{"body":"Entrada inválida"}}}
```

## Auditoría redactada
`GET /api/v1/admin/audit` (y el tipo `AuditChangeDto`) suma `redacted?: true`, presente solo en esos registros:
```json
{"redacted":true,"id":140,"action":"access_request.discard","at":"2026-12-27T16:03:07.142-03:00",
 "actor":{"name":"…","email":"…"},"before":{"status":"nuevo"},"after":{"status":"descartado"},
 "reason":null,"business":null,"target":null}
```
En la base, `before`/`after` conservan las claves con `null` (menos `status`) más `"redacted": true`. La regla es por
lista blanca: cualquier campo que no sea `status` se borra, incluido el motivo del descarte (texto libre sobre la
persona). `actor`, `ip` (la del admin), acción, fecha e ids no cambian.

La función **no hace nada** (devuelve 0) si el pedido todavía existe; el mantenimiento la llama después del DELETE y
en la misma transacción. El trigger, además de la marca, exige que el cambio sea exactamente la redacción, así que ni
el dueño del esquema puede usar la marca para reescribir otra cosa.

## Desvíos y decisiones técnicas
1. `before` con un id que no es del negocio → 404 (N-6); en `read`, ids ajenos se ignoran (A.3).
2. `UPDATE` de `beni_app` sobre `owner_notification` limitado a la columna `read_at` (mínimo privilegio).
3. `writeAudit` ahora devuelve el id del registro (lo usa `source_key`).
4. `privateRoute` en `server/http/route.ts`; `adminRoute` es un alias.
5. El mantenimiento devuelve además `ownerNoticesDeleted` (el cron no lo publica).

## A revisar
- `prueba_extendida` se crea en toda extensión, también si la suscripción tiene período pago (`activa`); el texto
  propuesto dice "prueba gratis". Hoy no hay cobro, pero hay que definirlo con el bloque de pagos.
- **Otros registros con el email de quien pidió acceso** (no se tocaron): `owner_invitation` (email, nombre, nombre del
  negocio) y los registros `owner_invitation.*` de la auditoría (email). Un pedido descartado solo llega ahí si el
  admin después invita ese email a mano. Ninguno de los dos se borra por antigüedad. `admin.access_denied` guarda solo
  método y ruta. Si la persona tiene cuenta, está en `user`.
- `beni_app` puede borrar un `access_request` (ya podía) y después llamar a la función: redacta antes de los 6 meses
  ese pedido. No da acceso a ninguna otra fila.
- Pedidos borrados por antigüedad **antes** de la 0014 no se redactan solos (no hay datos reales todavía; en la base
  de desarrollo no se hizo ningún backfill).

# Ampliación: todos los avisos (DIR-16, D-79, contrato "A bis")

## Migración 0015 (no se editó la 0013)
`0015_avisos_del_negocio.sql`: columnas `appointment_id` y `professional_id`, CHECK con los ocho tipos, FK compuestas
`(business_id, id)` (la base rechaza apuntar a un turno o profesional de otro negocio) e índice parcial por turno.
Es una migración nueva porque Drizzle no vuelve a correr una ya aplicada y la base `beni` ya tenía la 0013.

## Cuándo se crea cada aviso

| `kind` | Dónde | `source_key` |
|---|---|---|
| `turno_reservado` | reserva pública (no el reintento ni el honeypot) | `appt:{id}:creado` |
| `turno_cancelado_cliente` | cancelación con `cancelledBy = cliente` | `appt:{id}:cancelado` |
| `turno_reprogramado_cliente` | cambio de horario desde el link | `appt:{id}:reprog:{appointment_change.id}` |
| `email_no_enviado` | email **al cliente** que pasa a `fallido` | `notif:{notification.id}:fallido` |
| `profesional_se_unio` | aceptación de la invitación | `prof:{membership.id}:alta` |

Los cinco van en un SAVEPOINT dentro de la transacción del hecho (`notifyOwner`): si el aviso falla, se registra
`[avisos] no se pudo crear (kind) | postgres <código>` (sin datos personales) y el hecho se guarda. Los tres del
super-admin siguen siendo estrictos (§A).

## Respuesta de `GET /api/v1/panel/notifications`
Cada item suma `appointment` y `professional` (siempre presentes, `null` si no corresponde). La lista suma
`unreadByKind`, con los ocho tipos (en 0 si no hay), contando todo el negocio y no solo la página.
`data` es `{}` en todos, salvo `prueba_extendida`: `{"newEnd":"AAAA-MM-DD","trial":true}`; `trial:false` significa que
se corrió un período pago (texto "Extendimos el vencimiento de tu negocio hasta el {fecha}.").

## Medición
`tests/perf/avisos-reserva.ts`, 300 corridas, Postgres local en Docker, sin capa HTTP ni proveedor de email real.
El aviso agrega **2,05 ms de mediana (p95 2,32; máximo 2,91)** dentro de la transacción; la reserva completa tarda
75 ms de mediana (p95 121). No cubre la latencia de red a la base de producción: son 3 idas y vueltas más
(SAVEPOINT, INSERT, RELEASE).

## Desvíos respecto de "A bis"
1. `source_key` de reprogramación usa el id del cambio y no la versión del turno: con la versión (estado, horario,
   profesional), mover 10→12→10→12 repetía la clave y el tercer cambio se quedaba sin aviso.
2. FK del turno `ON DELETE SET NULL` y no `cascade`: el contrato pedía las dos cosas (cascade y "si el turno no existe,
   `appointment: null` y el aviso sigue"). Hoy la app no borra turnos.
3. `data.trial` es nuevo: sin él la pantalla no puede elegir el texto de `prueba_extendida`.

## A saber
- `email_no_enviado`: un solo aviso por email. Si se reenvía y vuelve a fallar no aparece otro (quien reenvía ve el
  resultado en pantalla), y si el primero ya estaba leído sigue leído.
- Los emails al negocio que fallan y los que no salen por tope diario (`cancelado/tope_destinatario`, que el panel
  muestra como "no enviado") no avisan.
- **Propuesta, sin construir:** avisar también el caso del tope diario, que para el dueño es igual de "no salió".

## Para probar la pantalla
`npm run demo:avisos` (solo base local) crea un negocio nuevo con los ocho tipos, uno de ellos leído, e imprime el
email y la clave del dueño.

## Ejemplo de cada tipo (HTTP real, negocio de `demo:avisos`)
```json
{"id":"228c347c-d456-44b0-8e11-b7153b8d2487","kind":"negocio_reactivado","data":{},"createdAt":"2026-12-27T16:23:33.793-03:00","readAt":null,"appointment":null,"professional":null}
{"id":"f62e6c52-c82d-4343-94a4-bce72ec774e3","kind":"negocio_suspendido","data":{},"createdAt":"2026-12-27T16:23:33.762-03:00","readAt":null,"appointment":null,"professional":null}
{"id":"2b353b2d-b8cb-4d09-91a8-8e7cee8f7da2","kind":"prueba_extendida","data":{"newEnd":"2027-02-02","trial":true},"createdAt":"2026-12-27T16:23:33.638-03:00","readAt":null,"appointment":null,"professional":null}
{"id":"927d221b-1b41-42f3-8d1d-740073c50462","kind":"email_no_enviado","data":{},"createdAt":"2026-12-27T16:23:33.587-03:00","readAt":null,"appointment":{"id":"8a821be3-fdc3-41c8-9347-31a49004329b","startsAt":"2026-12-30T17:00:00.000-03:00","clientName":"Pablo Díaz","status":"confirmado","serviceName":"Corte y barba","professionalName":"Sofía"},"professional":null}
{"id":"e196d7a0-b5c7-4cb2-be67-588d1998b98a","kind":"turno_reservado","data":{},"createdAt":"2026-12-27T16:23:33.179-03:00","readAt":null,"appointment":{"id":"8a821be3-fdc3-41c8-9347-31a49004329b","startsAt":"2026-12-30T17:00:00.000-03:00","clientName":"Pablo Díaz","status":"confirmado","serviceName":"Corte y barba","professionalName":"Sofía"},"professional":null}
{"id":"91bd55f2-5b1e-4246-a894-7631b615271b","kind":"turno_reprogramado_cliente","data":{},"createdAt":"2026-12-27T16:23:32.987-03:00","readAt":null,"appointment":{"id":"57249f55-c90a-4fd7-8e60-d45b179d7fee","startsAt":"2026-12-30T16:00:00.000-03:00","clientName":"Carla Ríos","status":"confirmado","serviceName":"Corte y barba","professionalName":"Sofía"},"professional":null}
{"id":"04864b6e-d3fb-4951-9e7b-34c4f10984f5","kind":"turno_cancelado_cliente","data":{},"createdAt":"2026-12-27T16:23:32.818-03:00","readAt":null,"appointment":{"id":"c7820b8b-4e78-4231-9d77-6c713ddc05ca","startsAt":"2026-12-30T12:00:00.000-03:00","clientName":"Martín Pérez","status":"cancelado_por_cliente","serviceName":"Corte y barba","professionalName":"Sofía"},"professional":null}
{"id":"80170d82-6d10-4280-a132-3e2bec4cc84f","kind":"profesional_se_unio","data":{},"createdAt":"2026-12-27T16:23:31.862-03:00","readAt":"2026-12-27T16:23:33.834-03:00","appointment":null,"professional":{"id":"089cd774-e3ea-4fb1-b30e-2492193eafb6","name":"Sofía"}}
```
Resto de la respuesta:
```json
{"unread":10,"unreadByKind":{"negocio_suspendido":1,"negocio_reactivado":1,"prueba_extendida":1,"turno_reservado":4,"turno_cancelado_cliente":1,"turno_reprogramado_cliente":1,"email_no_enviado":1,"profesional_se_unio":0},"hasMore":false}
```
