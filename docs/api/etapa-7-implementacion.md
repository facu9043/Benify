# Etapa 7: implementación (Backend)

Rama `etapa-7/gestion`. Contrato: `etapa-7.md` (manda su §9). Acá van los desvíos, las reglas que el contrato dejaba abiertas y ejemplos para Frontend. Tipos: `src/contracts/manage.ts` y `PublicAppointmentDto`.

## Endpoints

Sin sesión. Todas las respuestas van con `Cache-Control: no-store`. Errores con el formato de siempre: `{ error: { code, message, fields? } }`.

| Método y ruta | Body o query | 200 | Errores | Límite |
|---|---|---|---|---|
| `GET /api/v1/manage/{token}` | — | `ManageViewDto` | 404, 429 | 60/min por IP (compartido con availability) |
| `GET /api/v1/manage/{token}/availability` | `from=AAAA-MM-DD&days=1..14` | `AvailabilityDto` | 400, 404, 409, 429 | ídem |
| `POST /api/v1/manage/{token}/cancel` | `{ "reason"?: string \| null }` (≤ 200, admite saltos de línea) | `ManageViewDto` | 400, 403 (Origin), 404, 409, 415, 429 | 30/min por IP, 10/hora por link y 10/hora por turno (compartidos con reschedule) |
| `POST /api/v1/manage/{token}/reschedule` | `{ "startsAt": ISO con offset, "expectedStartsAt": ISO con offset, "professionalId": uuid \| "any" }` | `ManageRescheduledDto` | 400, 403, 404, 409, 415, 422, 429 | ídem |
| `POST /api/cron/notifications` | `Authorization: Bearer CRON_SECRET` | `{ processed, sent, failed, skipped }` | 401 | — |

Permisos: el token es la única credencial y da acceso a un solo turno.

### Ejemplos

`GET /api/v1/manage/{token}`:
```json
{
  "business": { "slug": "demo-barberia", "name": "Barberia Demo", "category": "barberia",
    "address": "Calle Ficticia 100, Ciudad Demo", "phone": "+5491100000001", "whatsapp": "+5491100000001",
    "brand": { "brandColor": "#1d4ed8", "brandForeground": "#ffffff", "brandStrong": "#1d4ed8" },
    "logoUrl": null, "bookingOpen": true },
  "appointment": { "status": "confirmado", "clientFirstName": "Cliente", "hasEmail": true,
    "service": { "id": "…", "name": "Corte", "durationMin": 30, "priceCents": 800000 },
    "professional": { "id": "…", "displayName": "Profesional Demo Dos" }, "professionalAuto": true,
    "startsAt": "2026-12-30T09:00:00.000-03:00", "endsAt": "2026-12-30T09:30:00.000-03:00",
    "cancelDeadline": "2026-12-29T21:00:00.000-03:00" },
  "actions": { "cancel": true, "reschedule": true },
  "reason": null
}
```

`POST …/reschedule` con `{"startsAt":"2027-01-05T18:30:00.000-03:00","expectedStartsAt":"2026-12-30T09:00:00.000-03:00","professionalId":"any"}`: el mismo cuerpo más
```json
{ "manageUrl": "/gestion/{token de 43 caracteres}", "emailSent": true }
```

`POST …/cancel` con `{"reason":"Prueba local"}`: el mismo cuerpo con `"status":"cancelado_por_cliente"`, `"actions":{"cancel":false,"reschedule":false}`, `"reason":"cancelled"`.

Errores:
```json
404 {"error":{"code":"NOT_FOUND","message":"Este link no es válido."}}
409 {"reason":"cancelled","error":{"code":"ACTION_NOT_ALLOWED","message":"Este turno está cancelado."}}
409 {"availability":{…},"error":{"code":"SLOT_TAKEN","message":"Ese horario ya no está disponible, elegí otro."}}
```
409 al reprogramar, si el turno ya no está en `expectedStartsAt` (no cambia nada ni manda emails):
```json
409 {"error":{"code":"APPOINTMENT_CHANGED","message":"Este turno cambió mientras lo mirabas. Revisá los datos y probá de nuevo."}}
```
422 al reprogramar: `OUTSIDE_BOOKING_WINDOW`, `OUTSIDE_WORKING_HOURS`, `TOO_MANY_FUTURE_APPOINTMENTS` y `VALIDATION_ERROR` en `fields.professionalId`.

`POST /api/v1/public/{slug}/appointments` agrega `"manageUrl": "/gestion/…"` (`null` en el reintento idempotente).

## Para Frontend
- Después de reprogramar: `history.replaceState` con `manageUrl`. Mostrarlo para copiar si `!appointment.hasEmail || !emailSent`.
- Con `professionalAuto`, mandar `"any"`; sin él, `appointment.professional.id`.
- `expectedStartsAt` es obligatorio (BE-2, etapa 8): el `appointment.startsAt` que se está mostrando. Ante `409 APPOINTMENT_CHANGED`, avisar y volver a pedir `GET /manage/{token}`. Si el turno ya está en `startsAt` (reintento), responde `200` aunque `expectedStartsAt` sea el anterior.
- El mismo horario devuelve `200` sin cambios, con el `manageUrl` del link en uso.
- `status` puede ser `realizado` (no está en la base: resume `asistio` y `no_vino`).
- La página `/gestion/[token]` es de Frontend (F15). Las cabeceras ya salen de `next.config.ts` para `/gestion/:path*`.

## Cola de emails
- El mensaje se arma en cada intento desde la base, con su propio token (confirmación, recordatorio y reprogramación). Un intento con error revoca ese token.
- Reclamo: `FOR UPDATE SKIP LOCKED` en una transacción corta, `attempts + 1` y `next_attempt_at = ahora + 5 min`. Lo usan el envío inmediato y el cron.
- 1 envío + 3 reintentos (1, 5 y 30 min); después `fallido` con `last_error` sin emails ni tokens.
- Entrega **al menos una vez**: una caída entre enviar y marcar repite el email. Al integrar el proveedor real, usar su clave de idempotencia con `notification.id` (verificar que la tenga).
- `cancel_reason`: `turno_cambiado`, `recordatorio_desactivado`, `tope_destinatario`, `tope_turno`.
- Topes en 24 h, contados sobre lo `enviado` (un intento fallido no gasta lugar): 10 al cliente por dirección y negocio (D-54) y 10 avisos al negocio por turno, sumando destinatarios (D-57).
- Cambiar las horas de recordatorio del negocio no mueve los ya agendados. Sin email, con el recordatorio desactivado o sin antelación suficiente, no se agenda.
- En local: `npm run cron:local` (con la app levantada en `BETTER_AUTH_URL`).

## Desvíos y precisiones
1. **Proveedor que no responde:** cada envío se corta a los 5 s y se reintenta, pero ese token **no** se revoca, porque el email pudo haber salido. Si salió, el reintento lo duplica.
2. **`emailSent` en reschedule** (no estaba en §3): lo pide F10.
3. **Avisos al negocio:** el teléfono sale de la ficha del cliente (antes, del pedido; solo puede diferir en el `9`). El aviso de cancelación incluye el motivo.
4. **Con `professionalAuto`** al reprogramar solo se acepta `"any"` o el profesional actual.
5. **Envío del cron:** de a uno, para que el tope por destinatario se cuente bien dentro de una corrida.
6. **`cancelAppointment`** está en `src/server/services/cancellation.ts`. No invalida la caché: lo hace la ruta (`public-cache.test.ts` lo exige), así que la ruta del panel de la etapa 8 tiene que llamar a `invalidatePublicPage`.
7. **Reintento idempotente:** `emailSent` es `true` si salió cualquier confirmación o reprogramación de ese turno.

## Riesgos abiertos
- **Tope de avisos por turno:** es exacto dentro de una tanda (envío inmediato o corrida del cron); dos tandas simultáneas del mismo turno pueden pasarse por unos pocos, igual que el tope por destinatario (I13). El límite es por turno: reservar turnos nuevos lo vuelve a abrir, y eso lo frenan los límites de la reserva pública.
- **Tope por destinatario:** un tercero que reserve con el email de otro le agota el cupo (aceptado en I13).
- El hosting registra las rutas con token (I15, decisión antes del primer despliegue).
- En producción hace falta un programador que llame al cron cada minuto (D-53).
- El logo sale en WebP: varios clientes de correo no lo muestran (M1).
