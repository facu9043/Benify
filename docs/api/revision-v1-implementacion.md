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
