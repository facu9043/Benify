# Invitaciones de dueños: implementación del servidor (para Frontend y QA)

Contrato: `invitaciones-duenos.md`. Tipos y esquemas Zod: `src/contracts/owners.ts` y `src/contracts/business.ts` (`MeDto`). Desvíos: §9 del contrato.

Errores: `{ "error": { "code", "message", "fields"? } }`. Todas las mutaciones de `/api/v1` exigen `Origin` propio y `Content-Type: application/json` (las que dicen "sin cuerpo" no lo llevan).

## 1. Registro (`/api/auth/sign-up/email`)
Solo sirve con el token de una invitación de profesional vigente (el de `/invitacion/[token]`) y con el email invitado (D-62).

**Qué tiene que mandar Frontend:** el campo `invitationToken` en el body, además de los de siempre.
```json
POST /api/auth/sign-up/email
{ "name": "Ana", "email": "ana@example.com", "password": "…", "callbackURL": "/invitacion/<token>", "invitationToken": "<token>" }
```
- El token es el segmento de la URL del enlace. A `/registro` llega dentro de `siguiente=/invitacion/<token>`: sacarlo de ahí.
- Sin un `siguiente` de ese tipo, el registro no puede funcionar: conviene mostrar que hace falta una invitación.
- No guardarlo ni registrarlo en otro lado. Better Auth no lo guarda en el usuario ni lo devuelve.
- Crear la cuenta no acepta la invitación: después de verificar el email sigue `POST /api/v1/invitations/{token}/accept`.

Si falta el token, es de otra invitación, está vencido o usado, o el email no coincide:
```
403 {"code":"INVITATION_REQUIRED","message":"Para crear una cuenta necesitás una invitación."}
```
Idéntico en todos los casos (email nuevo, registrado, invitado o no); no manda email. Es el formato de Better Auth (sin `error`). Un email mal formado sigue dando 400. El email de la activación de dueño no pasa por acá.

## 2. Solicitar acceso
`POST /api/v1/access-requests` (sin sesión)
```json
{ "name": "Juan Pérez", "email": "juan@example.com", "businessName": "La Navaja", "category": "barberia", "website": "" }
```
`website` es la trampa: campo invisible, sin foco ni lectura de pantalla; se manda vacío.
`202 {}` siempre que se acepta (nuevo, repetido, de un dueño, trampa). Tarda al menos 400 ms.
Errores: `400 VALIDATION_ERROR` (`fields`); `429 TOO_MANY_REQUESTS` "Estamos recibiendo muchos pedidos. Probá de nuevo en un rato." (5 por hora por red de origen: /24 en IPv4, /64 en IPv6; y 30 en total por hora; `Retry-After`). El tope total cuenta todo pedido válido, se guarde o no (repetido y de dueño), en una ventana fija de una hora. El pedido con trampa cuenta para la red pero no para el total (D-64): responde 202 aunque el total esté lleno.
Categorías: `barberia | unas | pestanas_cejas | estetica | peluqueria | otro`.

## 3. Invitación de dueño
El email lleva `{origen}/invitacion-negocio/{token}`. La página (de Frontend) ya sale con `no-referrer`, `no-store` y `noindex`. No registrar el token ni mandarlo a terceros.

### `GET /api/v1/owner-invitations/{token}` (no la gasta)
```json
200 { "email": "juan@example.com", "name": "Juan Pérez", "hasAccount": false, "businessName": "La Navaja", "category": "barberia" }
404 { "error": { "code": "NOT_FOUND", "message": "No encontramos lo que buscás." } }
```
El 404 es igual para vencida, cancelada, usada, reemplazada o inventada: mostrar la pantalla de HU-INV-11. Límite 30 cada 15 min por IP (`429 RATE_LIMITED`).

### `POST …/{token}/activate` (sin cuenta)
`{ "name": "Juan Pérez", "password": "…" }`: `200 { "next": "/panel/alta" }` y cookie de sesión.
Si la cuenta se creó pero no se pudo abrir la sesión, `next` es `"/ingresar"`: navegar a `next` siempre.
Errores: `400 VALIDATION_ERROR` (`fields.name`, `fields.password`, incluida la contraseña filtrada); `404`; `409 ACCOUNT_EXISTS` (mostrar el ingreso); `429` (10 cada 15 min por IP). "Repetí la contraseña" se valida solo en la pantalla.

### `POST …/{token}/accept` (con sesión, sin cuerpo)
`200 { "next": "/panel/alta" }`. Errores: `401`; `403 INVITATION_EMAIL_MISMATCH` "Esta invitación es para otro email." (ofrecer "Cerrar sesión y continuar": `POST /api/auth/sign-out`); `403 FORBIDDEN` (cuenta de super-admin); `404`; `429`.
La pantalla puede comparar `preview.email` con `me.user.email` antes de mostrar el botón.
Una cuenta sin verificar recibe `EMAIL_NOT_VERIFIED` al ingresar: ofrecer reenviar con `POST /api/auth/send-verification-email { email }`.

## 4. `GET /api/v1/panel/me` (campos nuevos)
```json
{ "user": { "id": "…", "name": "Juan", "email": "juan@example.com", "emailVerified": true, "isSuperAdmin": false, "twoFactorEnabled": false },
  "memberships": [], "activeBusinessId": null,
  "canCreateBusiness": true, "createBlockedReason": null,
  "ownerInvitationPrefill": { "businessName": "La Navaja", "category": "barberia" } }
```
`createBlockedReason`: `"suspended" | "invitation_required" | null`. `ownerInvitationPrefill` es `null` si no vino de un pedido o ya tiene un negocio propio.
El alta (`POST /api/v1/panel/business`) responde `403 OWNER_INVITATION_REQUIRED` "Para crear un negocio necesitás una invitación.".

## 5. Super-admin
Ingreso normal en `/ingresar`; si `me.user.isSuperAdmin`, ir a `/admin`.

### 2FA (rutas de Better Auth; errores sin `error`: `{ code, message }`)
| Paso | Pedido | Respuesta |
|---|---|---|
| Configurar | `POST /api/auth/two-factor/enable { password }` | `{ totpURI, backupCodes[10] }` (QR con `totpURI`; la clave manual es su parámetro `secret`) |
| Confirmar | `POST /api/auth/two-factor/verify-totp { code }` | 200 y sesión nueva, ya válida para `/admin` |
| Ingresar | `POST /api/auth/sign-in/email` | `{ "twoFactorRedirect": true, "twoFactorMethods": ["totp"] }` (sin sesión) |
| Código | `POST /api/auth/two-factor/verify-totp { code }` | 200 y sesión |
| Respaldo | `POST /api/auth/two-factor/verify-backup-code { code }` | 200 y sesión; cada código sirve una vez |

Errores: `401 INVALID_CODE`; `429 ACCOUNT_TEMPORARILY_LOCKED` (5 errados seguidos, 10 min); `429` por límite de `/two-factor/*` (3 cada 10 s por IP); `401 INVALID_TWO_FACTOR_COOKIE` (volver a ingresar; el desafío dura 10 min). `trustDevice` se ignora.
El enrolamiento pide la contraseña otra vez: conservarla en memoria desde el ingreso o pedirla en la pantalla.

### Respuestas del guard
`404 NOT_FOUND` (no es super-admin) · `403 TWO_FACTOR_REQUIRED` (configurar) · `401 UNAUTHENTICATED` (la sesión no pasó el segundo factor, o tiene 12 h o más desde que se ingresó: cerrar sesión y volver a ingresar). Las 12 h no se renuevan con el uso y pueden vencer con `/admin` abierto, así que el 401 puede llegar en cualquier `GET` o `POST`.

Los 404 quedan en la auditoría con tope de 20 por hora por IP y 200 por hora en total; pasado el tope se rechaza igual, sin registrar.

El super-admin nunca es dueño: `canCreateBusiness: false`, `createBlockedReason: "invitation_required"` y `403 OWNER_INVITATION_REQUIRED` en el alta.

### Pedidos
`GET /api/v1/admin/access-requests?status=nuevo|invitado|descartado` (por defecto `nuevo`, máximo 1000)
```json
{ "counts": { "nuevo": 1, "invitado": 0, "descartado": 0 },
  "items": [ { "id": "…", "name": "Juan Pérez", "email": "juan@example.com", "businessName": "La Navaja", "category": "barberia",
    "status": "nuevo", "createdAt": "2026-12-26T15:00:00-03:00", "resolvedAt": null, "discardReason": null,
    "hasAccount": false, "invitation": null } ] }
```
`invitation`: `{ id, status: "pendiente"|"vencida"|"aceptada"|"cancelada", sendStatus: "enviado"|"fallido", expiresAt }`.
- `POST …/{id}/invite` (sin cuerpo): `201 { id, email, hasAccount, expiresAt }` (`id` es el de la invitación). `409 ALREADY_RESOLVED | INVITATION_EXISTS | ALREADY_OWNER`, `502 EMAIL_FAILED`.
- `POST …/{id}/discard` `{ "reason": "5 a 1000 caracteres" }`: `204`. `409 ALREADY_RESOLVED`.

### Invitaciones
- `POST /api/v1/admin/owner-invitations` `{ "email": "juan@example.com", "name": "Juan" }` (`name` opcional): `201 { id, email, hasAccount, expiresAt }`. `400`, `409 INVITATION_EXISTS | ALREADY_OWNER`, `502 EMAIL_FAILED`.
- `GET /api/v1/admin/owner-invitations?status=pendiente`: `{ "items": [ { id, email, name, status: "pendiente"|"vencida", sendStatus, lastSentAt, expiresAt, createdAt, hasAccount } ] }`. "No se pudo enviar" = `sendStatus: "fallido"`.
- `POST …/{id}/resend` (sin cuerpo): `200` como el alta. `409 NOT_PENDING`, `429` "Ya enviamos un email hace poco. Esperá unos minutos para reenviar." (3 por hora), `502`.
- `POST …/{id}/cancel` `{ "reason" }`: `204`. `409 NOT_PENDING`.

Ante `502 EMAIL_FAILED` recargar la lista: la invitación existe y se puede reenviar.

## 6. Primer super-admin
`npm run admin:crear` (terminal interactiva; usa `DATABASE_URL_OWNER`). Reemplaza a `SEED_ADMIN_*`, que ya no existen: el seed no crea cuentas.

Una base local que aplicó la 0010 antes de la corrección de D-64 no la vuelve a ejecutar: un super-admin previo queda con `can_own_business=true`. No tiene efecto (el alta lo rechaza igual). Para verlo y, si hace falta, recrearla (borra todos los datos de esa base local):
```bash
docker compose exec db psql -U beni -d beni -c 'select count(*) from "user" where is_super_admin and can_own_business'
docker compose exec db psql -U beni -d postgres -c 'drop database beni with (force)' -c 'create database beni owner beni_owner'
npm run db:migrate && npm run db:seed && npm run admin:crear
```

## 7. Pruebas (E2E)
Nadie crea cuentas por HTTP sin invitación. `tests/e2e/support/owners.ts` las crea directo en la base:
```ts
import { allowSignUp, createSuperAdmin, registerOwner, totpFromUri } from "./support/owners";

// En lugar de registerVerified: dueño habilitado, verificado y con sesión.
await registerOwner(sql, actor, tracker, "Dueña de Prueba");
// Para probar el registro (sign-up): invitación de profesional mínima.
// `token` va en el body del sign-up como `invitationToken`.
const { token, businessId, creatorId } = await allowSignUp(sql, actor.email);
tracker.businessIds.push(businessId); tracker.userIds.push(creatorId);
// Super-admin con 2FA ya configurado y sesión iniciada.
const admin = await createSuperAdmin(sql, actor, tracker);
```
Login con 2FA en otra sesión (secreto TOTP de prueba = el de `admin.totpURI`):
```ts
await actor.signIn();                       // { twoFactorRedirect: true }
await actor.api("POST", "/api/auth/two-factor/verify-totp", { body: { code: totpFromUri(admin.totpURI) } });
```
Por pantalla, completar el campo con `totpFromUri(admin.totpURI)`. Espaciar los intentos: 3 llamadas a `/two-factor/*` cada 10 s por IP.
`createSuperAdmin` no respeta el "uno solo" del script; limpiar con `tracker`. La auditoría no se puede borrar.
Antes de correr E2E contra una base existente: `npm run db:migrate`. Antes de limpiar usuarios, borrar sus filas de `access_request.resolved_by` y `owner_invitation.created_by` (claves foráneas).
