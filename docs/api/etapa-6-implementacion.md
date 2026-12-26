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

Orden de los controles del `POST`: `Content-Type`, límite por IP, slug, reservas abiertas, validación, límite por teléfono, ids y, en la transacción, reintento, anticipación y horario (422), hueco libre (409) y tope de turnos futuros (422). El honeypot recorre los mismos controles salvo reintento y tope, sin crear turno ni ficha ni enviar nada.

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
- **Reintentos** (HU-RES-03, CL-18, D-47): devuelve el turno existente con 201, sin crear ni enviar nada, solo si coinciden el teléfono (`phone_key`), servicio, inicio (y profesional, si se eligió uno) y, exactamente, `client_name` y `client_email` guardados en ESE turno, que además tiene que ser online, estar confirmado y haberse creado hace menos de 10 minutos. Si no, es una reserva nueva (409 si el hueco está ocupado).
- Ficha del cliente (D-39, D-47): se unifica por `phone_key`; se crea con los datos del pedido y una reserva anónima no la modifica. Cada turno guarda `client_name` y `client_email`.
- Confirmación y aviso al negocio usan los datos del turno (no los de la ficha).

## 404 de la página pública (D-45, D-48)
- El Proxy responde 404 para slugs inexistentes. Con la IP confiable, a partir del 404 número 61 en un minuto responde **429** (texto plano, `Retry-After`, `no-store`) sin consultar la base. Los negocios que ya están en caché siguen respondiendo; uno que no está en caché también recibe 429 desde esa IP hasta que venza la ventana. Sin IP confiable no se limita.
- Caché de la página (`src/app/[slug]/datos.ts`): tag `pagina-publica:{businessId}`. Las mutaciones llaman a `invalidatePublicPage` (`src/server/public-cache.ts`, `revalidateTag` con `expire: 0`); una prueba unitaria exige que toda ruta que guarda lo haga o esté exceptuada. Lo que se cambie fuera de la API (p. ej. suspender una suscripción en la base) tarda hasta 60 s. La invalidación es por proceso: con varias instancias hace falta un manejador de caché compartido.
- Caché de slugs: positivos (60 s) y negativos (10 s) separados, LRU, 5000 entradas cada uno. Caché y contador son en memoria, por proceso.

## Notificaciones
`confirmacion` al cliente (si dejó email) y `aviso_negocio_nueva` al `contactEmail` del negocio (o al dueño) y al profesional con login. Se registran en `notification` dentro de la transacción y se envían después: `enviado` o `fallido`. Un envío fallido no deshace el turno. Todavía nadie reintenta los `fallido`/`pendiente` (etapa 7).
La confirmación no lleva link de gestión; si el negocio oculta precios, tampoco el precio.
