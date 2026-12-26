# API de las etapas 4 y 5: referencia de lo implementado

Dueño: Backend. El contrato es `etapa-4-5.md` (del Líder); acá se documenta cómo quedó y en qué se aparta.
Tipos y esquemas Zod para el cliente: `src/contracts/`.

## Reglas comunes

- Errores de `/api/v1`: `{ "error": { "code", "message", "fields"? } }`. `fields` usa rutas con punto (`weekly.1`).
- Toda mutación exige `Origin` igual al de `BETTER_AUTH_URL` (403 `FORBIDDEN`).
- Sin sesión 401; sin negocio activo válido 409 `NO_ACTIVE_BUSINESS`; rol insuficiente 403; id ajeno, inexistente o mal formado 404.
- Negocio `suspendida`: toda mutación de `/panel/*` sobre él responde 403 `READ_ONLY` (se decide en `requireMembership`, antes de validar el cuerpo). Siguen los GET y `brand/preview`. `POST /panel/business` y `PUT /panel/active-business` no se ven afectados. La prueba vencida no bloquea.
- Cuerpos estrictos: un campo no declarado da 400. Máximo 64 KB de JSON.
- `Content-Type` (D-40): `POST`, `PUT` y `PATCH` exigen `application/json` (se admiten parámetros, p. ej. `; charset=utf-8`); las subidas de imágenes, `multipart/form-data`; `DELETE` y `accept` no llevan cuerpo. Se controla después del `Origin` y antes de la sesión: 415 `UNSUPPORTED_MEDIA_TYPE`.
- Caracteres de control (D-43): 400 `VALIDATION_ERROR` con el campo en `fields`. Solo las descripciones (negocio y servicio) admiten `\n`, `\r` y `\t`.
- Teléfonos (D-38): se guardan como `+549…` (celular) o `+54…` (fijo, solo en `phone`).

Ejemplos:

```
PATCH /api/v1/panel/business   Content-Type: application/json
{ "whatsapp": "+54 11 4555-1234" }
400 { "error": { "code": "VALIDATION_ERROR", "message": "Revisá los datos ingresados.",
      "fields": { "whatsapp": "WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000" } } }

{ "phone": "5555-0000" }
400 fields: { "phone": "Escribí el número con el código de área, por ejemplo 11 5555-0000 o +54 9 11 5555 0000" }

POST /api/v1/panel/services    Content-Type: text/plain
415 { "error": { "code": "UNSUPPORTED_MEDIA_TYPE", "message": "El pedido tiene que ser application/json." } }

GET /api/v1/panel/me
200 { "user": { ... }, "memberships": [{ "businessId": "uuid", "businessName": "Barbería Demo",
      "slug": "demo-barberia", "role": "dueno", "suspended": false }], "activeBusinessId": "uuid" }
```
- Respuestas con `Cache-Control: no-store` (salvo `/media`).
- Una sesión nueva no tiene negocio activo: leer `GET /panel/me` y elegir con `PUT /panel/active-business`.

## Endpoints

Rol: D = dueño, P = profesional, S = cualquier sesión. Además de 401/403/409 comunes.

| Método y ruta (`/api/v1`) | Rol | Entrada | Éxito | Errores propios |
|---|---|---|---|---|
| POST `/panel/business` | S, email verificado | datos del negocio (nombre, slug, rubro y teléfono o WhatsApp obligatorios) | 201 `BusinessDto` (ya publicado: `publishedAt`) | 400, 409 `SLUG_TAKEN`, 429 (3 altas cada 24 h) |
| GET / PATCH `/panel/business` | D | PATCH parcial, sin `slug` | 200 `BusinessDto` | 400 |
| GET `/panel/business/slug-check?slug=` | S | | 200 `{ slug, available, reason }` | 429 (30/min) |
| GET `/panel/me` | S | | 200 `MeDto` | |
| PUT `/panel/active-business` | S | `{ businessId }` | 200 `{ activeBusinessId }` | 404 |
| POST `/panel/business/brand/preview` | D | `{ brandColor }` | 200 colores calculados | 400 |
| PUT `/panel/business/brand` | D | `{ brandColor }` | 200 igual que preview | 400 |
| PUT / DELETE `/panel/business/images/{logo,cover}` | D | multipart `file` | 200 `{ url }` / 204 | 400, 413, 415, 404 (otro `kind`) |
| GET `/panel/services` | D, P (solo activos) | | 200 `ServiceDto[]` | |
| GET `/panel/services/{id}` | D, P (activo y que él hace) | | 200 `ServiceDto` | 403, 404 |
| POST `/panel/services` | D | ver `createServiceSchema` | 201 `ServiceDto` | 400, 404 (profesional ajeno) |
| PATCH `/panel/services/{id}` | D | parcial | 200 `ServiceDto` | 400, 404 |
| DELETE `/panel/services/{id}` | D | | 204, o 200 `{ deactivated: true }` | 404 |
| PUT `/panel/services/{id}/professionals` | D | `{ professionalIds }` | 200 `ServiceDto` | 400, 404 |
| GET `/panel/professionals` | D (todos), P (el propio) | | 200 `ProfessionalDto[]` | |
| POST `/panel/professionals` | D | `{ displayName, active?, sortOrder? }` | 201 `ProfessionalDto` | 400 |
| GET `/panel/professionals/{id}` | D, P (el propio) | | 200 `ProfessionalDto` | 403, 404 |
| PATCH `/panel/professionals/{id}` | D | parcial | 200 `ProfessionalDto` | 400, 404 |
| PUT / DELETE `/panel/professionals/{id}/photo` | D | multipart `file` | 200 `{ url }` / 204 | 400, 404, 413, 415 |
| PUT `/panel/professionals/{id}/services` | D | `{ serviceIds }` | 200 `ProfessionalDto` | 400, 404 |
| GET `/panel/professionals/{id}/schedule` | D, P (el propio; otro del negocio 403) | | 200 `{ weekly }` | 404 |
| PUT `/panel/professionals/{id}/schedule` | D, P (el propio; otro del negocio 403) | `{ weekly }` | 200 `{ weekly }` | 400, 404 |
| POST `/panel/professionals/{id}/invite` | D | `{ email }` | 201 `{ email, expiresAt }` | 400 (ya tiene cuenta), 404, 429 (10/h) |
| GET `/invitations/{token}` | con o sin sesión | | 200 `InvitationPreviewDto` | 404, 410 `TOKEN_EXPIRED`, 429 (30/15 min por IP) |
| POST `/invitations/{token}/accept` | S, email invitado | sin cuerpo | 200 `{ businessId, role, professionalId }` | 400 (ya es parte), 403 (otro email), 404, 410 `TOKEN_EXPIRED`, 429 (10/15 min) |
| GET `/panel/time-off?from=&to=` | D (todos), P (propios y del negocio) | rango de hasta 366 días | 200 `TimeOffDto[]` | 400 |
| POST `/panel/time-off` | D, P (solo su agenda) | rango, o `allDay` + `date` | 201 `TimeOffDto` | 400, 403, 404 |
| DELETE `/panel/time-off/{id}` | D, P (solo su agenda) | | 204 | 403, 404 |

Fuera de `/api/v1`:

- `POST /api/cron/maintenance`, `Authorization: Bearer $CRON_SECRET`: 200 `{ sessionsDeleted, sessionsCleared }` o 401. Todavía no hay programador que lo llame.
- `GET /media/{businessId}/{uuid}.webp`: público; 404 para cualquier otra clave.

## Cuentas (`/api/auth/*`, formato de error de Better Auth: `{ code, message }`)

| Caso | Respuesta |
|---|---|
| Registro (email nuevo o ya usado) | 200 `{ token: null, user }`, sin cookie |
| Login sin verificar | 403 `EMAIL_NOT_VERIFIED` (no reenvía solo: usar `send-verification-email`) |
| Contraseña filtrada | 400 `PASSWORD_COMPROMISED` |
| Nombre vacío o de más de 80 (alta y `update-user`) | 400 `INVALID_NAME`; se guarda recortado |
| Error interno | 500 `{ code: "INTERNAL" }`, sin detalles |
| Cuenta bloqueada | además se avisa por email (una vez por bloqueo) con enlace a `/ingresar/restablecer`, pantalla que construye Frontend |
| 10 fallos en 15 min | 429 `TOO_MANY_ATTEMPTS` con `Retry-After` |
| Límite por IP | 429 con `X-Retry-After`, sin `code` |
| `request-password-reset` | `{ email, redirectTo? }`: el enlace vuelve a `redirectTo` (por defecto `/ingresar/restablecer`) con `?token=`. Destino de otro origen: 403 `INVALID_REDIRECT_URL` |
| Caracteres de control en cualquier texto (salvo contraseñas) | 400 `VALIDATION_ERROR` |

La invitación enlaza a `/invitacion/{token}`: la pantalla puede pedir antes la vista previa y después llamar a `accept`.

```
GET /api/v1/invitations/{token}
200 { "businessName": "Barbería Pulgar", "role": "profesional", "professionalName": "Lucía",
      "expiresAt": "2027-01-02T15:00:00.000Z", "emailHint": "a***@example.com" }
404 { "error": { "code": "NOT_FOUND", "message": "No encontramos lo que buscás." } }
410 { "error": { "code": "TOKEN_EXPIRED", "message": "La invitación venció o ya se usó. Pedí una nueva." } }
```
- Con un solo carácter antes de la arroba, `emailHint` es `***@dominio`.
- En `next dev`, `next.config.ts` (`logging.incomingRequests.ignore`) deja fuera de la consola las URLs de `/api/v1/invitations/…` y `/invitacion/…`. En producción los registros de acceso del proveedor se revisan al desplegar.

```
GET /api/v1/panel/services/{id}
200 { "id": "uuid", "name": "Corte", "description": null, "durationMin": 30, "priceCents": 800000,
      "active": true, "sortOrder": 0, "professionalIds": ["uuid"] }

GET /api/v1/panel/professionals/{id}
200 { "id": "uuid", "displayName": "Lucía", "photoUrl": null, "active": true, "sortOrder": 0,
      "serviceIds": ["uuid"], "hasLogin": true }
403 { "error": { "code": "FORBIDDEN", "message": "No tenés permiso para hacer esto." } }
```

## Diferencias con el contrato

Los puntos 1 y 2 quedaron aprobados en D-30 y D-31. El contrato §2 y §4 ya refleja D-29 (`contrast.strongOnCanvas`) y las rutas nuevas.

1. **Texto sobre la marca**: blanco y `#0a0a0a` no alcanzan 4,5:1 en todos los colores (con `#777777` dan 4,48 y 4,42). En esa franja `brandForeground` es `#000000`.
2. **Slugs reservados**: se agregan `media` e `invitacion`, que chocarían con rutas de la app.
3. **Teléfono**: el alta exige teléfono o WhatsApp (HU-NEG-03) y el PATCH no deja borrar los dos.
4. **Duración de servicio**: múltiplo de 5 (HU-SRV-01).
5. **Rate limit de Better Auth**: la ventana se mide desde el último pedido aceptado, así que es algo más estricto que "N por minuto".
6. **Ficha de cliente**: `findOrCreateClientByPhone` recibe además `{ name, email? }`, porque `client.name` es obligatorio.
7. Extras no pedidos: límites en invitar y aceptar; el reseteo de contraseña cierra las sesiones abiertas.
