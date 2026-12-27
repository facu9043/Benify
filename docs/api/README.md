# BENi — Contratos de API v1

Dueño: Líder Técnico. Cualquier cambio de contrato lo decide el Líder y se avisa a Backend y Frontend.
Modelo de datos: `docs/api/modelo-de-datos.md`. Specs: `docs/specs/v1.md`.

## Convenciones generales

- Base: `/api/v1`. JSON UTF-8. Fechas ISO 8601 con offset (`2027-01-15T10:00:00-03:00`); días `YYYY-MM-DD` en hora del negocio.
- IDs: uuid. Dinero: `priceCents` (entero, ARS). Propiedades JSON en `camelCase`.
- Validación de entrada con Zod en el servidor; los esquemas viven en `src/contracts/` y los importan servidor y cliente.
- Autenticación: cookie de sesión de Better Auth (`HttpOnly`, `Secure` en producción, `SameSite=Lax`). Las rutas de Better Auth quedan en `/api/auth/*`.
- Mutaciones con sesión: se valida el encabezado `Origin` contra el origen de la app (CSRF).
- Negocio activo: lo determina el servidor desde `session.active_business_id` + membresía vigente. **Nunca** se acepta `businessId` del cliente en rutas `/panel`.
- Un recurso de otro negocio responde **404** (no 403), para no confirmar que existe.
- Paginación: `?cursor=&limit=` (limit ≤ 100); respuesta `{ items, nextCursor }`.

### Formato de error
```json
{ "error": { "code": "SLOT_TAKEN", "message": "Ese horario ya no está disponible, elegí otro.", "fields": { "phone": "Teléfono inválido" } } }
```
| HTTP | code | Cuándo |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Entrada inválida (`fields` por campo) |
| 422 | `VALIDATION_ERROR` | Teléfono de otro país (DIR-03, CA-TEL-12); mismo formato con `fields` |
| 401 | `UNAUTHENTICATED` | Sin sesión |
| 403 | `FORBIDDEN` | Rol insuficiente (dentro de su propio negocio) |
| 403 | `OWNER_SUSPENDED` | Alta de negocio siendo dueño de uno suspendido (DIR-01) |
| 403 | `OWNER_INVITATION_REQUIRED` | Alta de negocio con una cuenta sin habilitación de dueño (CA-01.6) |
| 403 | `INVITATION_EMAIL_MISMATCH` | Aceptar una invitación de dueño con la sesión de otro email |
| 403 | `TWO_FACTOR_REQUIRED` | Super-admin sin la verificación en dos pasos configurada |
| 409 | `ACCOUNT_EXISTS` | Activar una invitación cuyo email ya tiene cuenta: hay que ingresar y aceptar |
| 409 | `INVITATION_EXISTS` · `ALREADY_OWNER` · `ALREADY_RESOLVED` · `NOT_PENDING` | Reglas del panel de invitaciones |
| 429 | `TOO_MANY_REQUESTS` | Pedidos de acceso: tope global o por IP (`Retry-After`) |
| 502 | `EMAIL_FAILED` | La invitación quedó guardada pero el email no salió |
| 403 | `READ_ONLY` | Suscripción vencida/suspendida: panel solo lectura (HU-SUS-05) |
| 404 | `NOT_FOUND` | No existe o es de otro negocio |
| 409 | `SLOT_TAKEN` | Hueco ocupado (incluye violación de `appointment_no_overlap`) |
| 409 | `SLUG_TAKEN` | Slug en uso o reservado |
| 409 | `APPOINTMENT_CHANGED` | Panel: el turno cambió desde que se miró (`version` vieja) |
| 409 | `OVER_TIME_OFF` | Panel: horario bloqueado; `canConfirm` dice si se puede repetir con `allowOverTimeOff` |
| 409 | `OUTSIDE_WORKING_HOURS` | Panel: fuera del horario; se repite con `allowOutsideHours` (en la reserva pública es 422) |
| 409 | `PHONE_TAKEN` | Otra ficha ya tiene ese teléfono (`clientId`) |
| 409 | `HAS_FUTURE_APPOINTMENTS` | Borrar datos de un cliente con turnos futuros o en curso |
| 409 | `PROMOTION_ACTIVE` | Ya hay una promoción vigente |
| 422 | `OUTSIDE_BOOKING_WINDOW` | Fuera de anticipación mínima/máxima |
| 422 | `OUTSIDE_WORKING_HOURS` | Fuera de horario o en bloqueo |
| 409 | `ACTION_NOT_ALLOWED` | El turno no permite la acción (link o panel); el cuerpo trae `reason`: `cancelled`, `finished`, `deadline_passed`, `unavailable`, `started`, `not_started`, `not_resendable` |
| 422 | `TOO_MANY_FUTURE_APPOINTMENTS` | Supera turnos futuros por teléfono |
| 423 | `BOOKING_UNAVAILABLE` | Reservas apagadas, negocio no publicado, vencido o suspendido |
| 410 | `TOKEN_EXPIRED` | Invitación vencida o usada. El link de gestión inválido o vencido responde 404 |
| 429 | `RATE_LIMITED` | Demasiados intentos (`Retry-After`) |
| 500 | `INTERNAL` | Error no previsto (sin detalles internos) |

## Público (sin sesión)

| Método y ruta | Uso | Historias |
|---|---|---|
| `GET /api/v1/public/{slug}` | Datos públicos: nombre, rubro, descripción, contacto, logo, portada, colores (`brand`, `brandForeground`, `brandStrong`), horario resumido, servicios activos (precio solo si `showPrices`), profesionales activos, `bookingOpen: boolean` | RES-01, COL |
| `GET /api/v1/public/{slug}/availability?serviceId=&professionalId=\|any&from=YYYY-MM-DD&days=1..14` | `{ timeZone, days: [{ date, slots: [{ startsAt, professionalIds[] }] }] }` | DIS-01..07 |
| `POST /api/v1/public/{slug}/appointments` | Body `{ serviceId, professionalId \| "any", startsAt, client: { name, phone, email? }, comment?, acceptPrivacy: true }` → 201 `{ appointmentId, startsAt, professional: { id, displayName }, service, manageUrl }` (`manageUrl: null` en el reintento) | RES-03..05, DIS-06 |
| `GET /api/v1/manage/{token}` | Turno del link de gestión, con `actions` y `reason`. Detalle en `etapa-7.md` y `etapa-7-implementacion.md` | GES-01 |
| `POST /api/v1/access-requests` | "Solicitar acceso" (con `Origin`). Siempre `202 {}`. Detalle en `invitaciones-duenos-implementacion.md` | HU-INV-02 |
| `GET /api/v1/owner-invitations/{token}`; `POST …/activate`; `POST …/accept` (con sesión) | Invitación de dueño | HU-INV-08..11 |
| `GET /api/v1/invitations/{token}` | Vista previa de la invitación de un profesional (con o sin sesión): `{ businessName, role, professionalName, expiresAt, emailHint }`; 404, 410 `TOKEN_EXPIRED`, límite por IP. Detalle en `etapa-4-5.md` §4 | PRO |
| `POST /api/v1/manage/{token}/cancel` | Cancela → 200 | GES-02 |
| `POST /api/v1/manage/{token}/reschedule` | Body `{ startsAt, professionalId \| "any" }` → 200 con el turno, `manageUrl` y `emailSent` | GES-03 |
| `GET /api/v1/manage/{token}/availability?...` | Igual que availability, para el mismo servicio | GES-03 |

Límites de abuso (Seguridad los revisa): por IP y por slug en `POST appointments` y por token en `/manage`.

## Panel (sesión + membresía en el negocio activo)

Roles: `dueno` todo; `profesional` su agenda y acciones sobre sus turnos (HU-PRF; tabla en `docs/specs/etapa-8.md` §3). Con suscripción `vencida`/`suspendida`, toda mutación responde `READ_ONLY`.

| Ruta | Métodos | Notas |
|---|---|---|
| `/api/v1/panel/me` | GET | Usuario, membresías, negocio activo, rol, `subscription: { status, daysLeft, endsAt, banner }` (HU-SUS-04) |
| `/api/v1/panel/active-business` | PUT `{ businessId }` | Cambia el negocio activo si hay membresía |
| `/api/v1/panel/business` | POST (alta, crea suscripción en `prueba`), GET, PATCH | Datos, parámetros de reserva, interruptor de reservas |
| `/api/v1/panel/business/slug-check?slug=` | GET | `{ available, reason? }` |
| `/api/v1/panel/business/brand` | PUT `{ brandColor }` → `{ brand, brandForeground, brandStrong, contrast: { onBrand, brandOnWhite, strongOnWhite }, adjusted }` | COL-01; cálculo en servidor |
| `/api/v1/panel/business/brand/preview` | POST `{ brandColor }` | Mismo cálculo sin guardar (COL-02) |
| `/api/v1/panel/business/images/{logo\|cover}` | PUT (multipart, ≤ 2 MB, jpeg/png/webp), DELETE | |
| `/api/v1/panel/services` | GET, POST; `/{id}` GET, PATCH, DELETE (desactiva si tiene turnos) | SRV. El profesional lee por id solo los servicios activos que hace |
| `/api/v1/panel/professionals` | GET, POST; `/{id}` GET (dueño; profesional solo el propio), PATCH; `/{id}/schedule` GET, PUT (reemplaza tramos); `/{id}/services` PUT | PRO |
| `/api/v1/panel/professionals/{id}/invite` | POST `{ email }` | Login del profesional (decisión 12) |
| `/api/v1/panel/time-off` | GET `?from&to`, POST; `/{id}` DELETE | Bloqueos, vacaciones, feriados |
| `/api/v1/panel/agenda` | GET `?from&days=1\|7&professionalId` | PAN-01, PRF-01. Detalle de todo lo de la etapa 8 en `etapa-8-implementacion.md` |
| `/api/v1/panel/appointments` | POST (turno manual, `source=manual`) | PAN-02 |
| `/api/v1/panel/appointments/{id}` | GET; POST `/{id}/cancel`, `/{id}/move` (solo dueño), `/{id}/attendance` | PAN-03, 04, 06 |
| `/api/v1/panel/notifications/{id}/resend` | POST | 06.7 |
| `/api/v1/panel/client-lookup` | GET `?q=` | Buscador del turno manual; al profesional solo sus clientes |
| `/api/v1/panel/clients` | GET `?q&cursor`; `/{id}` GET, PATCH; POST `/{id}/cancel-future`, `/{id}/anonymize` | PAN-05, 07, 08. Solo dueño |
| `/api/v1/panel/subscription` | GET | Plan, estado, vencimiento, promo vigente, `paymentInstructions` |

## Super-admin (sesión + `is_super_admin` + 2FA verificado)

Toda mutación escribe `admin_audit_log` en la misma transacción (D-16). Sin ser super-admin: `404`.

**Implementado** (ver `invitaciones-duenos-implementacion.md`): `/api/v1/admin/access-requests` (GET; `/{id}/invite`, `/{id}/discard`) y `/api/v1/admin/owner-invitations` (GET, POST; `/{id}/resend`, `/{id}/cancel`). El resto de la tabla es de la etapa 9.

| Ruta | Métodos | Historias |
|---|---|---|
| `/api/v1/admin/businesses` | GET `?q&status&cursor` (nombre, slug, estado, plan, días restantes, vencimiento, alta) | ADM-01 |
| `/api/v1/admin/businesses/{id}` | GET detalle (sin datos personales de clientes finales, decisión 30) | ADM-05 |
| `/api/v1/admin/businesses/{id}/extend` | POST `{ days, reason }` | ADM-02, ADM-06 |
| `/api/v1/admin/businesses/{id}/payments` | POST `{ paidAt, amountCents, method, periodStart, periodEnd, note? }` | Pago manual |
| `/api/v1/admin/businesses/{id}/suspend` · `/reactivate` | POST `{ reason }` | ADM-03 |
| `/api/v1/admin/businesses/{id}/promotions` | GET, POST `{ kind, percent?, months, startsAt, note }`; `/{promoId}/revoke` POST | ADM-07 |
| `/api/v1/admin/plan` | GET, PATCH `{ monthlyPriceCents, trialDays }` | Pregunta abierta A |
| `/api/v1/admin/settings` | GET, PATCH `{ paymentInstructions, supportWhatsapp }` | Pregunta abierta B |
| `/api/v1/admin/audit` | GET `?businessId&action&cursor` | ADM-08 |

## Tareas programadas

`POST /api/cron/notifications` y `POST /api/cron/subscriptions`, con encabezado `Authorization: Bearer ${CRON_SECRET}` (comparación en tiempo constante). Idempotentes: `notifications` toma las filas `pendiente` con `next_attempt_at <= now()` (responde `{ processed, sent, failed, skipped }`); `subscriptions` (etapa posterior) marcará vencimientos y avisos. Ver D-07.

## Estado de implementación
Etapa 2 implementa solo el esquema, migraciones, seed y la base del proyecto. Los endpoints se construyen desde la etapa 4 según `docs/PLAN.md`.
