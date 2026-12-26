# BENi — Contrato detallado de las etapas 4 y 5

Dueño: Líder Técnico (2026-12-26). Complementa `docs/api/README.md` (convenciones, formato de error) y `docs/api/modelo-de-datos.md`. Cambios: los decide el Líder.
Fuera de alcance: todo lo de pagos (decisión del Director 2026-12-26), reservas, emails de turnos, agenda (etapas 6–8), pantallas.

## 0. Reglas comunes

- Toda ruta del panel resuelve el negocio con `requireMembership(request, { roles })`: lee la sesión de Better Auth y `session.activeBusinessId`, verifica membresía del usuario en ese negocio, devuelve `{ user, businessId, role, professionalId }` o error `UNAUTHENTICATED` / `NO_ACTIVE_BUSINESS` (409) / `FORBIDDEN`.
- Acceso a datos por repositorios en `src/server/repos/*` que reciben `businessId` como primer argumento y lo incluyen en el `WHERE` de cada consulta. Ningún handler arma consultas por id sin `businessId`.
- Id de otro negocio → `404 NOT_FOUND`.
- Mutaciones: `Origin` igual al origen de la app (`BETTER_AUTH_URL`), si no `403 FORBIDDEN`.
- Entrada validada con Zod en `src/contracts/` (exportados para Frontend).
- Ningún texto de entrada lleva caracteres de control, incluido NUL (`400 VALIDATION_ERROR`, D-43). Las descripciones admiten saltos de línea y tabulación.
- Las mutaciones JSON exigen `Content-Type: application/json` y las subidas `multipart/form-data`; si no, `415 UNSUPPORTED_MEDIA_TYPE` (D-40). `DELETE` y `accept` de invitaciones van sin cuerpo.
- Respuestas en `camelCase`. Horas de horario `"HH:MM"` (24 h). Fechas-hora ISO 8601 con offset.
- Error nuevo: `409 NO_ACTIVE_BUSINESS` (usuario sin negocio activo elegido o sin negocios).
- El fin de la prueba no bloquea nada: la suscripción se crea en `prueba` con `trial_ends_at`; no hay chequeos de vencimiento (interpretación del Líder 2026-12-26).
- Negocio `suspendida` (pregunta K, aprobada por el Director 2026-12-26): panel en solo lectura. Toda mutación de `/api/v1/panel/*` sobre ese negocio → `403 READ_ONLY`; los GET y la vista previa de color siguen. No afecta el cambio de negocio activo. El alta de otro negocio se rechaza para su dueño (DIR-01, `403 OWNER_SUSPENDED`).

## 1. Cuentas (Better Auth, `/api/auth/*`)

Endpoints de Better Auth (`sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, `verify-email`, `request-password-reset`, `reset-password`, `two-factor/*`). Configuración obligatoria:

| Tema | Regla | Origen |
|---|---|---|
| Verificación de email | `requireEmailVerification: true`; el registro no inicia sesión hasta verificar; la respuesta del registro es la misma exista o no el email; con email existente se manda un aviso al dueño real (`onExistingUserSignUp`, si existe en la versión instalada; verificar) | SEG-E2-01, decisión 31 |
| Email de verificación y reseteo | Por el adaptador de email (§5). Reseteo: vence en 1 h, un solo uso | decisiones 7 y 32 |
| Destino del reseteo | `redirectTo` opcional: sin él se usa `/ingresar/restablecer`. De otro origen → 403 (D-44) | QA-E45-02 |
| Contraseña | Mínimo 10. Plugin `haveIBeenPwned`: rechaza contraseñas filtradas con su código propio; si el servicio falla, deja pasar y registra aviso (D-26). Verificar en el código del plugin qué hace ante falla; si no es fail-open, envolverlo o documentar la diferencia al Líder. En tests, doble sin red (respuesta OK, filtrada, caída) | decisión 2026-12-26 |
| Rate limit | `rateLimit.storage = "database"` (tabla de Better Auth, migración incluida). Reglas: `sign-in` 5/min por IP, `sign-up` 3/min por IP, `request-password-reset` 3/15 min. Además bloqueo por cuenta: 10 fallos de login en 15 min bloquean esa cuenta 15 min, sin revelar si existe | SEG-E2-02 |
| IP confiable | `advanced.ipAddress.ipAddressHeaders` desde la variable `TRUSTED_IP_HEADER` (local: sin definir; no confiar en `X-Forwarded-For`; Vercel: se define al desplegar) | SEG-E2-02 |
| Retención | `purgeSessionMetadata()`: pone en NULL `ip_address` y `user_agent` de sesiones de más de 30 días y borra las vencidas. Expuesta en `POST /api/cron/maintenance` (Bearer `CRON_SECRET`, comparación en tiempo constante) | decisión 2026-12-26 |
| Super-admin | `is_super_admin` no asignable. Seed: aborta si `SEED_ADMIN_EMAIL` existe y no es admin | SEG-E2-05 |

## 2. Negocio (etapa 4)

### `POST /api/v1/panel/business` (sesión con email verificado; no requiere negocio activo)
```json
{ "name": "Barbería Pulgar", "slug": "barberia-pulgar", "category": "barberia",
  "address": null, "phone": "+5491155550000", "whatsapp": null, "instagram": null,
  "contactEmail": null, "description": null }
```
- `slug`: `parseSlug` (trim, minúsculas, formato, reservados D-19). Tomado o reservado → `409 SLUG_TAKEN`.
- Teléfonos (D-38, lógica en `src/domain/phone.ts`): `+54 9`, nacional con 15 o nacional sin 15 → celular `+549…`; `+54` (o `0054`, `54`) sin 9 ni 15 → fijo `+54…`; sin código de área → `VALIDATION_ERROR`; con prefijo de otro país (`+` que no es `+54`, `00` que no es `0054`) → `422 VALIDATION_ERROR` "Por ahora solo aceptamos teléfonos de Argentina." (DIR-03; vale también en el PATCH y en la reserva pública). `phone` acepta fijos; `whatsapp` solo celulares.
- En una transacción crea: `business` (colores por defecto), `membership` (`dueno`), un `professional` con el nombre del usuario vinculado a la membresía, `subscription` (`prueba`, `trial_ends_at = now + plan.trial_days`), y fija `session.activeBusinessId`.
- 201 → `BusinessDto`.
- DIR-01: si el usuario es `dueno` de algún negocio con suscripción `suspendida` → `403 OWNER_SUSPENDED`, "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro." (un profesional de un negocio suspendido sí puede crear).

### `GET /api/v1/panel/business`, `PATCH /api/v1/panel/business` (dueño)
PATCH acepta subconjunto de: `name, category, description, address, phone, whatsapp, instagram, contactEmail, slotIntervalMin, bufferMin, minAdvanceMin, maxAdvanceDays, cancelLimitHours, reminderEnabled, reminderHoursBefore, maxFuturePerPhone, showPrices, onlineBookingEnabled` con los rangos del modelo de datos. `slug` no se acepta (decisión 26) → `VALIDATION_ERROR` si viene.

`BusinessDto`:
```json
{ "id": "uuid", "slug": "...", "name": "...", "category": "barberia", "description": null,
  "address": null, "phone": null, "whatsapp": null, "instagram": null, "contactEmail": null,
  "logoUrl": null, "coverUrl": null,
  "brand": { "brandColor": "#0a0a0a", "brandForeground": "#ffffff", "brandStrong": "#0a0a0a", "brandContrast": 19.8 },
  "settings": { "slotIntervalMin": 30, "bufferMin": 0, "minAdvanceMin": 120, "maxAdvanceDays": 30,
    "cancelLimitHours": 12, "reminderEnabled": true, "reminderHoursBefore": 24,
    "maxFuturePerPhone": 3, "showPrices": true, "onlineBookingEnabled": true },
  "publishedAt": null, "trialEndsAt": "ISO", "suspended": false, "role": "dueno" }
```

### `GET /api/v1/panel/business/slug-check?slug=` (sesión)
200 `{ "slug": "barberia-pulgar", "available": false, "reason": "taken" | "reserved" | "invalid" | null }`. Rate limit 30/min por usuario.

### `GET /api/v1/panel/me`, `PUT /api/v1/panel/active-business`
`me`: `{ user: { id, name, email, emailVerified }, memberships: [{ businessId, businessName, slug, role, suspended }], activeBusinessId, canCreateBusiness }`. `canCreateBusiness` es `false` solo por DIR-01 (no refleja email sin verificar ni el límite diario de altas). Sin datos de suscripción/pagos salvo `suspended` (D-42: el negocio está en solo lectura).
`PUT { businessId }`: solo si hay membresía (si no, 404); actualiza la sesión.

### Color de marca: `POST /api/v1/panel/business/brand/preview` y `PUT /api/v1/panel/business/brand` (dueño)
Body `{ "brandColor": "#1D4ED8" }`. Acepta `#rrggbb` en cualquier caja y normaliza a minúsculas (SEG-E2-12); otro formato → `VALIDATION_ERROR`.
Cálculo en `src/domain/brand-color.ts`, función pura con `culori` (`wcagContrast`):
1. `brandForeground`: entre `#ffffff` y `#0a0a0a`, el de mayor contraste sobre `brandColor` (siempre ≥ 4,5:1; test que lo cubre).
2. `brandStrong` (D-29): tiene que llegar a ≥ 3:1 sobre `#ffffff` Y sobre el canvas `#f5f5f5` (manda el canvas, que es el más exigente). Si `brandColor` ya cumple, es igual. Si no, bajar L en OKLCH (manteniendo C y H, recortando croma a sRGB) en pasos de 0,01 hasta cumplir; resultado `#rrggbb` (decisiones 5 y 43).
3. Respuesta (preview y PUT):
```json
{ "brandColor": "#f5e642", "brandForeground": "#0a0a0a", "brandStrong": "#8a7f00",
  "contrast": { "foregroundOnBrand": 14.1, "brandOnWhite": 1.2, "strongOnWhite": 3.3, "strongOnCanvas": 3.02 },
  "adjusted": true }
```
Números con 2 decimales; los del ejemplo son ilustrativos (los reales los fija el cálculo en los tests). Casos obligatorios: `#e7000b`, `#f5e642`, `#1d4ed8`, `#ffffff`, `#000000`. PUT guarda los tres colores y `brand_contrast`; nunca confía en valores del cliente.

### Imágenes: `PUT/DELETE /api/v1/panel/business/images/{logo|cover}` (dueño)
- Multipart, campo `file`, ≤ 2 MB → si no, `413 FILE_TOO_LARGE` (código nuevo).
- Tipo por bytes mágicos (JPEG, PNG, WebP), no por extensión ni `Content-Type`; otro → `415 UNSUPPORTED_MEDIA_TYPE` (código nuevo). Sin SVG.
- Reprocesar con `sharp` (verificar que existe y su licencia): quitar EXIF, logo ≤ 512×512, portada ≤ 1600×900, salida WebP; nombre aleatorio `{businessId}/{uuid}.webp`.
- Se guarda por el adaptador de almacenamiento (§5); devuelve `{ "url": "..." }`; se borra el anterior.

## 3. Servicios (etapa 5)

| Ruta | Rol | Body / respuesta |
|---|---|---|
| `GET /api/v1/panel/services` | dueño, profesional (lectura) | `[ServiceDto]` por `sortOrder`, nombre; incluye inactivos para el dueño |
| `GET /api/v1/panel/services/{id}` | dueño; profesional (solo un servicio activo que hace) | `ServiceDto`. Profesional: activo que no hace → 403; inactivo → 404 (como en su lista). De otro negocio → 404 |
| `POST /api/v1/panel/services` | dueño | `{ name, description?, durationMin, priceCents, active?, sortOrder?, professionalIds? }` → 201 |
| `PATCH /api/v1/panel/services/{id}` | dueño | subconjunto |
| `PUT /api/v1/panel/services/{id}/professionals` | dueño | `{ professionalIds: uuid[] }` reemplaza; ids de otro negocio → 404 |
| `PUT /api/v1/panel/professionals/{id}/services` | dueño | `{ serviceIds: uuid[] }` reemplaza los servicios del profesional; ids de otro negocio → 404. Devuelve `ProfessionalDto` |
| `DELETE /api/v1/panel/services/{id}` | dueño | con turnos → se desactiva, 200 `{ deactivated: true }`; sin turnos → 204 |

`ServiceDto`: `{ id, name, description, durationMin, priceCents, active, sortOrder, professionalIds }`.

## 4. Profesionales, horarios y bloqueos (etapa 5)

| Ruta | Rol | Body / respuesta |
|---|---|---|
| `GET /api/v1/panel/professionals` | dueño (todos); profesional (solo el propio) | `[ProfessionalDto]` |
| `POST /api/v1/panel/professionals` | dueño | `{ displayName, active?, sortOrder? }` → 201 |
| `GET /api/v1/panel/professionals/{id}` | dueño; profesional (el propio) | `ProfessionalDto`. Otro del negocio → 403; de otro negocio → 404 |
| `PATCH /api/v1/panel/professionals/{id}` | dueño | `{ displayName?, active?, sortOrder? }` |
| `PUT/DELETE /api/v1/panel/professionals/{id}/photo` | dueño | como imágenes del negocio (≤ 512×512) |
| `GET /api/v1/panel/professionals/{id}/schedule` | dueño; profesional (el propio) | `{ weekly: [{ weekday, start, end }] }` |
| `PUT /api/v1/panel/professionals/{id}/schedule` | dueño; profesional (el propio, D-41; otro del negocio 403, de otro negocio 404) | `{ weekly: [{ weekday: 0-6, start: "09:00", end: "13:00" }] }` reemplaza todo en una transacción; tramos superpuestos el mismo día → `VALIDATION_ERROR` con el índice (además de la restricción en base); `start >= end` → error; `end` ≤ `23:59` |
| `POST /api/v1/panel/professionals/{id}/invite` | dueño | `{ email }` crea invitación de un solo uso (vence en 7 días, token guardado como hash) y la envía por el adaptador de email. Aceptación: `POST /api/v1/invitations/{token}/accept` con sesión del invitado cuyo email verificado coincide; crea la membresía `profesional` con `professional_id`. Tabla nueva `invitation` (`id, business_id, professional_id, email, token_hash, expires_at, accepted_at, created_by, created_at`) |

`ProfessionalDto`: `{ id, displayName, photoUrl, active, sortOrder, serviceIds, hasLogin }`.

### Vista previa de la invitación: `GET /api/v1/invitations/{token}` (con o sin sesión)
200 `{ "businessName": "Barbería Pulgar", "role": "profesional", "professionalName": "Lucía", "expiresAt": "ISO", "emailHint": "a***@example.com" }`.
Token mal formado, desconocido o reemplazado → 404 `NOT_FOUND`; vencido o usado → 410 `TOKEN_EXPIRED` (mismos códigos y mensajes que `accept`). 30 pedidos cada 15 min por IP (429). El email completo nunca sale y el token no se registra.

### Bloqueos
| Ruta | Rol | Body / respuesta |
|---|---|---|
| `GET /api/v1/panel/time-off?from=YYYY-MM-DD&to=YYYY-MM-DD` | dueño (todos); profesional (propios + del negocio) | `[TimeOffDto]`, rango ≤ 366 días |
| `POST /api/v1/panel/time-off` | dueño; profesional (solo su `professionalId`, HU-PRO-03) | `{ professionalId: uuid \| null, startsAt, endsAt, kind, reason? }` o atajo `{ professionalId, allDay: true, date: "2027-01-01", kind, reason? }` (00:00–24:00 en la zona del negocio). `feriado` exige `professionalId` null. Profesional sobre otro del negocio o sobre todo el negocio → 403; id de otro negocio → 404 |
| `DELETE /api/v1/panel/time-off/{id}` | dueño (todos); profesional (solo los de su `professionalId` que cargó él, DIR-02) | 204; del negocio, de otro profesional, cargado por otro o sin autor → `403 FORBIDDEN` "Solo podés quitar bloqueos que cargaste vos."; de otro negocio → 404 |

`TimeOffDto`: `{ id, professionalId, startsAt, endsAt, kind, reason, canDelete }`. `canDelete` sale de la misma función que autoriza el DELETE (`src/domain/time-off.ts`). No contempla el negocio suspendido: ahí todo DELETE da `READ_ONLY` (ver `suspended`).

## 5. Adaptadores (D-27)

- `src/server/email/`: `EmailSender.send({ to, subject, html, text, replyTo? })`. Dev/test: `OutboxEmailSender` (un JSON por mensaje en `.data/outbox/`; en tests, en memoria). Resend: no se instala todavía. Selección por `EMAIL_DRIVER=outbox`.
- `src/server/storage/`: `put(key, bytes, contentType)`, `delete(key)`, `publicUrl(key)`. Dev: `LocalDiskStorage` en `.data/uploads/`, servido por `GET /media/[...key]` (valida la clave contra path traversal, solo `.webp`, `X-Content-Type-Options: nosniff`). Selección por `STORAGE_DRIVER=local`.
- `.data/` en `.gitignore`.

## 6. Cabeceras (SEG-E2-04, parte Backend)
`next.config.ts`: `poweredByHeader: false`; `headers()` con `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. La CSP completa de scripts/estilos se define en la etapa 6 con Frontend y Seguridad. HSTS solo en producción.
Scripts `dev`/`start` con `-H 127.0.0.1` (SEG-E2-11).

## 7. Base de datos (SEG-E2-03)
- Dos roles: `beni_owner` (migra, dueño del esquema) y `beni_app` (no dueño; `SELECT/INSERT/UPDATE/DELETE` en las tablas de la app, salvo `admin_audit_log`: solo `SELECT, INSERT`). La app usa `DATABASE_URL` (`beni_app`); migraciones `DATABASE_URL_OWNER`.
- Creación por script de inicialización de Docker + migración de `GRANT`. Test en `tests/db`: como `beni_app` no puede `UPDATE/DELETE/TRUNCATE/ALTER` sobre `admin_audit_log` ni `SET session_replication_role`.

### Ficha de cliente (D-39)
`client.phone_key`: columna generada con área + número (10 dígitos, sin 54 ni 9), única por negocio. `findOrCreateClientByPhone(businessId, phone, { name, email? })` (`src/server/repos/clients.ts`) devuelve `{ client, created }` y no modifica una ficha existente. Todavía no la usa ninguna ruta (etapa 6).

## 8. Pruebas mínimas (Backend)
- Unidad: `phone`, `brand-color` (5 colores de QA + bordes), `slug`, validación de tramos.
- Integración (base de test; handlers invocados directo o por `fetch` a la app):
  - Aislamiento: negocios A y B; con sesión de A, cada ruta de §2–§4 con ids de B → 404 y sin cambios.
  - Roles: profesional → 403 en rutas de dueño.
  - Mutaciones sin `Origin` válido → 403.
  - Auth: registro con email existente = misma respuesta que nuevo; rate limit en base y no saltable con `X-Forwarded-For` sin `TRUSTED_IP_HEADER`; bloqueo por cuenta; haveIBeenPwned con doble (filtrada rechazada, caída deja pasar con aviso); purga de 30 días.
