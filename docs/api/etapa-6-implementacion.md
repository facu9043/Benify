# API de la etapa 6: referencia de lo implementado

Dueño: Backend. El contrato es `etapa-6.md` (del Líder). Tipos y esquemas para el cliente: `src/contracts/public.ts`.

## Reglas comunes
- Sin sesión y sin permisos: el negocio sale del slug (no distingue mayúsculas). Slug inexistente o imposible: 404 `NOT_FOUND`.
- No se exige `Origin`. `POST` exige `Content-Type: application/json` (415). No hay cabeceras CORS.
- Errores: `{ "error": { "code", "message", "fields"? } }`; `fields` usa rutas con punto (`client.phone`).
- IP para los límites: el encabezado `TRUSTED_IP_HEADER` (la última entrada si trae lista). Sin él, todos comparten un contador.
- El fin de la prueba no bloquea.

## Endpoints

| Método y ruta (`/api/v1`) | Entrada | Éxito | Errores | Límite |
|---|---|---|---|---|
| `GET /public/{slug}` | | 200 `PublicBusinessDto`, `Cache-Control: public, max-age=60` | 404, 429 | 120/min por IP (compartido con `availability`) |
| `GET /public/{slug}/availability` | query `serviceId`, `professionalId` (uuid o `any`), `from` (`AAAA-MM-DD`), `days` (1..14); los cuatro obligatorios, sin extras | 200 `AvailabilityDto`, `no-store` | 400, 404, 423, 429 | el mismo |
| `POST /public/{slug}/appointments` | `createPublicAppointmentSchema` | 201 `PublicAppointmentDto` | 400, 404, 409 `SLOT_TAKEN`, 415, 422, 423, 429 | 10/10 min por IP; 5/10 min por teléfono y negocio |

| HTTP | code | Cuándo |
|---|---|---|
| 409 | `SLOT_TAKEN` | Hueco ocupado. El cuerpo trae además `availability` (`AvailabilityDto` de ese día, mismo servicio y profesional) |
| 422 | `OUTSIDE_BOOKING_WINDOW` | Antes de la anticipación mínima o después de la máxima |
| 422 | `OUTSIDE_WORKING_HOURS` | Fuera de horario, en bloqueo o fuera de la grilla |
| 422 | `TOO_MANY_FUTURE_APPOINTMENTS` | Ese teléfono ya tiene `maxFuturePerPhone` turnos futuros confirmados |
| 423 | `BOOKING_UNAVAILABLE` | Reservas pausadas, negocio sin publicar o suspendido |

Orden de los controles del `POST`: `Content-Type`, límite por IP, slug, reservas abiertas, validación, honeypot, límite por teléfono, ids, transacción.

## Detalles que Frontend necesita
- `priceCents: null` = precios ocultos; `0` = "Consultar".
- `services[].professionalIds` puede venir vacío: ese servicio no se puede reservar.
- `professionals` solo trae los que hacen algún servicio activo; `weeklySummary` suma a todos los activos y omite los días cerrados (0 = domingo).
- `bookingClosedReason`: `paused` (interruptor apagado) o `unavailable` (sin publicar o suspendido; gana sobre `paused`).
- Las fechas vienen con milisegundos y offset: `2027-01-04T09:00:00.000-03:00`.
- Días pasados o fuera de la anticipación máxima: `status: "closed"`. `nextAvailableDate` busca desde `from`.
- Render en servidor de la página: usar `getPublicBusiness(slug)` de `src/server/services/public-business.ts` (no llamar a la API por HTTP). Lanza `ApiError` 404 si el slug no existe.
- El campo `website` tiene que ir en el formulario, oculto y sin autocompletar: con cualquier texto la respuesta es un 201 que no crea nada.

## Reservas
- Las altas online de un mismo negocio se procesan de a una (candado de transacción); la disponibilidad se recalcula adentro. La restricción `appointment_no_overlap` cubre las demás escrituras.
- **Reintentos** (HU-RES-03, CL-18): mismo teléfono, mismo nombre, mismo servicio, mismo inicio (y profesional, si se eligió uno) sobre un turno confirmado devuelve ese turno con 201, sin crear ni enviar nada. Con otro nombre es una reserva nueva.
- Ficha del cliente (D-39): se unifica por `phone_key`; nombre y email se actualizan si la reserva se concreta.
- La confirmación por email va solo al email escrito en ese pedido (no al guardado en la ficha), así `emailSent` no revela datos de la ficha.

## Notificaciones
`confirmacion` al cliente (si dejó email) y `aviso_negocio_nueva` al `contactEmail` del negocio (o al dueño) y al profesional con login. Se registran en `notification` dentro de la transacción y se envían después: `enviado` o `fallido`. Un envío fallido no deshace el turno. Todavía nadie reintenta los `fallido`/`pendiente` (etapa 7).
La confirmación no lleva link de gestión; si el negocio oculta precios, tampoco el precio.
