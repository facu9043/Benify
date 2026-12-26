# BENi — Contrato de la etapa 6: disponibilidad y reserva pública

Dueño: Líder Técnico (2026-12-26). Complementa `docs/api/README.md`, `docs/api/modelo-de-datos.md` y `docs/api/etapa-4-5.md`. Specs: HU-DIS-01..07, HU-RES-01..05, CL-xx de `docs/specs/v1.md`. Dirección de arte aprobada: `docs/design/direccion-de-arte.md` (decisiones 7, 9, 10, 14).
Fuera de alcance: gestión por link (etapa 7, NO adelantar: la confirmación no devuelve `manageUrl` todavía), emails de recordatorio (etapa 7), agenda del panel (etapa 8), pagos.

## 1. Motor de disponibilidad (`src/domain/availability/`)

Función pura, sin base ni reloj implícito:
```ts
computeAvailability(input: {
  now: Date; timeZone: string;                 // "America/Argentina/Buenos_Aires"
  fromDate: string; days: number;              // "YYYY-MM-DD" en la zona del negocio, 1..14
  service: { durationMin: number };
  settings: { slotIntervalMin; bufferMin; minAdvanceMin; maxAdvanceDays };
  professionals: Array<{ id; sortOrder; displayName;
    weekly: Array<{ weekday; start: "HH:MM"; end: "HH:MM" }>;
    timeOff: Array<{ startsAt: Date; endsAt: Date }>;        // propios + del negocio (professionalId null)
    busy: Array<{ startsAt: Date; occupiedUntil: Date }> }>; // turnos confirmados
}): Array<{ date; slots: Array<{ startsAt: Date; professionalIds: string[] }> }>
```
Reglas (todas con tests):
- Inicios en marcas de la grilla contadas desde el inicio de cada tramo (HU-DIS-01).
- Spec HU-PRO-02: duración + buffer deben caber completos dentro del tramo. El servicio `[start, start + duración)` no debe pisar `timeOff`; el rango ocupado `[start, start + duración + buffer)` no debe pisar el rango ocupado de otro turno (`busy`). Rangos semiabiertos.
- Anticipación: `start >= now + minAdvanceMin`; `start < startOfDay(now) + maxAdvanceDays días` en la zona del negocio.
- Las horas locales se convierten con `@date-fns/tz` (zona con nombre, nunca offset fijo).
- "Cualquiera": `professionalIds` lista todos los libres en ese inicio.
- Asignación con "cualquiera" (decisión 21): el profesional con menos turnos confirmados ese día; empate por `displayName` (orden alfabético, `localeCompare` es-AR), luego `id`.
- Rendimiento: 14 días × 10 profesionales × grilla de 10 min en < 50 ms en Node (test de humo).

## 2. API pública (sin sesión)

Comunes:
- El negocio se resuelve por slug (minúsculas). No existe → `404 NOT_FOUND` (sin distinguir "no publicado").
- Bloqueos de reserva: `onlineBookingEnabled=false`, `publishedAt` null o `subscription.status='suspendida'` (pregunta K) → `GET` de la página responde con `bookingOpen:false` y `bookingClosedReason: "paused" | "unavailable"`; `availability` y `POST appointments` → `423 BOOKING_UNAVAILABLE`. El fin de prueba NO bloquea.
- Rate limit por IP (con la IP confiable de D-36): `GET` 120/min, `POST appointments` 10/10 min por IP y 5/10 min por teléfono+negocio. Excedido → `429` con `Retry-After`.
- Cache: los datos de la página pública (`/{slug}` y `/{slug}/reservar`) se cachean hasta 60 s en el servidor y **se invalida al guardar** (HU-COL-02): marca, datos, logo y portada, servicios, profesionales, horarios, bloqueos, pausa y cada reserva nueva. La siguiente carga ya ve el cambio. La respuesta JSON de `GET /public/{slug}` sigue mandando `Cache-Control: public, max-age=60` (la página no la usa; una copia en el navegador o en un intermediario no se puede invalidar). `availability` es `no-store`.

### `GET /api/v1/public/{slug}`
```json
{ "slug": "...", "name": "...", "category": "unas", "description": null, "address": null,
  "phone": "+5491100000001", "whatsapp": "+5491100000001", "instagram": null,
  "logoUrl": null, "coverUrl": null,
  "brand": { "brandColor": "#be185d", "brandForeground": "#ffffff", "brandStrong": "#be185d" },
  "timeZone": "America/Argentina/Buenos_Aires",
  "weeklySummary": [{ "weekday": 1, "ranges": [["09:00","13:00"],["15:00","20:00"]] }],
  "services": [{ "id", "name", "description", "durationMin", "priceCents": 1500000 | null, "professionalIds": [] }],
  "professionals": [{ "id", "displayName", "photoUrl" }],
  "showPrices": true, "bookingOpen": true, "bookingClosedReason": null,
  "nextFreeSlot": { "startsAt": "ISO", "serviceId": "uuid", "professionalId": "uuid" } | null }
```
- `priceCents` es `null` si `showPrices=false`. Solo servicios y profesionales activos; profesionales sin servicios activos no aparecen.
- `weeklySummary`: unión de tramos de todos los profesionales activos por día (para "horarios" en la página).
- `nextFreeSlot` (decisión 7): primer hueco en los próximos 14 días del servicio activo de menor `sortOrder` con "cualquiera"; `null` si no hay o si la reserva está cerrada.

### `GET /api/v1/public/{slug}/availability?serviceId=&professionalId=<uuid|any>&from=YYYY-MM-DD&days=1..14`
```json
{ "timeZone": "America/Argentina/Buenos_Aires",
  "days": [{ "date": "2027-01-04", "status": "open" | "full" | "closed",
             "freeCount": 12,
             "slots": [{ "startsAt": "2027-01-04T09:00:00-03:00", "professionalIds": ["uuid"] }] }],
  "nextAvailableDate": "2027-01-05" | null }
```
- `status` (decisión 9): `closed` = ningún profesional atiende ese día (sin tramos o todo bloqueado); `full` = atiende pero sin huecos; `open` = hay huecos. `freeCount` = cantidad de inicios disponibles (decisión 10).
- `nextAvailableDate`: primer día con huecos dentro de la anticipación máxima, aunque esté fuera del rango pedido (para el estado "sin horarios").
- Servicio que el profesional no hace → `400 VALIDATION_ERROR`.

### `POST /api/v1/public/{slug}/appointments`
Body:
```json
{ "serviceId": "uuid", "professionalId": "uuid" | "any", "startsAt": "ISO con offset",
  "client": { "name": "Ana", "phone": "11 5555-0000", "email": null },
  "comment": null, "acceptPrivacy": true, "website": "" }
```
- `website` es un honeypot: si viene con texto → responder 201 falso sin crear nada (y log). Antes pasa por los mismos controles que una reserva real (límite por teléfono, ids, anticipación, horario y hueco libre: 404, 422, 409, 429), para no distinguirse.
- Validación: nombre 2–80, teléfono normalizado con `src/domain/phone.ts` (obligatorio), email opcional válido, comentario ≤ 300, `acceptPrivacy === true`.
- En una transacción: buscar o crear el cliente con `findOrCreateClientByPhone` (D-39: unifica por `phone_key`, con y sin 9; la ficha existente conserva su teléfono; y su nombre y email **no se modifican** con una reserva anónima, D-47); si es el mismo pedido reciente, devolver ese turno (reintento); recalcular disponibilidad del inicio pedido con el motor (fuera de horario/bloqueo → `422 OUTSIDE_WORKING_HOURS`; fuera de anticipación → `422 OUTSIDE_BOOKING_WINDOW`); recién entonces verificar `maxFuturePerPhone` (→ `422 TOO_MANY_FUTURE_APPOINTMENTS`, D-48); con "any" elegir profesional según §1; insertar `appointment` (`source=online`, `client_name` y `client_email` de este pedido, snapshot de duración y precio, `occupied_until = ends_at + buffer`, `payment_status=sin_pago`). Violación `23P01` → con "any" reintentar con el siguiente profesional libre (máx. N profesionales); si no queda → `409 SLOT_TAKEN` con `{ error, availability }` de ese día para no perder los datos (HU-DIS-06).
- Al confirmar: notificaciones por el adaptador local (D-27) — `confirmacion` al cliente si tiene email, `aviso_negocio_nueva` al `contactEmail` del negocio o al dueño, y al profesional si tiene login (decisión 12). Registrar en `notification` (estado `enviado` en el adaptador local). Contenido mínimo de HU-EML-01; sin link de gestión hasta la etapa 7.
- 201:
```json
{ "appointmentId": "uuid", "startsAt": "ISO", "endsAt": "ISO",
  "service": { "id", "name", "durationMin", "priceCents": null | 0 },
  "professional": { "id", "displayName" },
  "business": { "name", "address", "phone", "whatsapp" },
  "emailSent": true }
```
- La respuesta nunca incluye datos de otros clientes.

## 3. Página pública y flujo (Frontend)

- Rutas: `/[slug]` (página del negocio) y `/[slug]/reservar` (flujo por pasos con estado en la URL: `?servicio=&profesional=&dia=&hora=`), según las maquetas aprobadas `docs/design/maquetas/publica-*.html` y `reserva.html` y la dirección de arte.
- Render en servidor de la página del negocio (datos de §2), color de marca con `brandStyle`, campos de 16px, sin cuenta.
- Estados: cargando, sin horarios (con `nextAvailableDate`), horario tomado (409, conserva datos), reservas pausadas/no disponibles, 404 del slug sin color de marca (decisión 21), error de red.
- Correcciones pedidas por el Director: tarjeta "Próximo lugar libre" sin el ícono tipo radio (o con significado claro).
- Leyenda "hora de Argentina" (HU-DIS-05).

## 4. Rendimiento (regla 17, PLAN.md)

Dónde y cómo se mide la línea base: build de producción local (`npm run build && npm start`), base local con datos de demo, Lighthouse (paquete `lighthouse`, verificar que exista) en modo móvil emulado (perfil por defecto de Lighthouse: Moto G Power, 4G lento, CPU ×4) sobre `/demo-barberia` y `/demo-barberia/reservar`, 3 corridas, mediana. Se informa LCP, CLS, TBT, peso transferido JS/CSS, y qué NO cubre (red real, Vercel, CDN). Las metas se fijan después con el Director.

## 5. Notas de Backend (2026-12-26): puntos a confirmar por el Líder
No cambian el contrato; el detalle de lo implementado está en `etapa-6-implementacion.md`.
1. **Borde de la anticipación máxima.** Se implementó §1 (`start < startOfDay(now) + maxAdvanceDays`): con 30, el último día reservable es hoy + 29. HU-DIS-04 ("no más de N días") y CL-04 ("límite inclusivo") admitirían hoy + 30.
2. **Reintento sin duplicar (HU-RES-03, CL-18).** El contrato no lo dice y la spec lo exige: ver `etapa-6-implementacion.md`, "Reintentos".
3. **Nombre anterior en el turno (CL-12).** Resuelto con D-47: `appointment.client_name` y `client_email` (migración 0007). La ficha ya no toma "el nombre más reciente" desde la reserva pública: se cambia solo desde el panel.
