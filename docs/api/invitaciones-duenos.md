# BENi: contrato del alta de dueños por invitación

- **Responsable:** Líder Técnico (2026-12-26).
- **Spec:** `docs/specs/invitaciones-duenos.md` (HU-INV-01..16). La spec manda en el comportamiento y en los textos.
- **Decisiones:** DIR-05, D-60 y D-61.
- **Complementa:** `docs/api/README.md` (errores, Origin, Content-Type, rate limit), `etapa-4-5.md` §4 (invitación de profesionales) y `modelo-de-datos.md`.

**Fuera de alcance:**
- Resto del panel de super-admin (etapa 9: listado de negocios, extensiones, consulta de auditoría).
- Emails reales (sigue el adaptador outbox).
- Pagos.

## 1. Datos (migración nueva)

### `user.can_own_business`
`boolean not null default false`. Habilitación de dueño (CA-01.6).

Backfill dentro de la migración:
- `true` para los usuarios que hoy son `dueno` de algún negocio.
- `true` para los usuarios sin ninguna membresía (PA-9).
- `false` para los que solo son `profesional`.

### `access_request`

| Columna | Tipo |
|---|---|
| `id` | uuid |
| `name` | text, 2–80 |
| `email` | text en minúsculas, ≤ 254 |
| `business_name` | text, 2–80 |
| `category` | enum de rubro existente |
| `status` | enum `access_request_status`: `nuevo`, `invitado`, `descartado` |
| `discard_reason` | text null, 5–1000 |
| `resolved_by` | text null, FK a `user` |
| `resolved_at` | null |
| `owner_invitation_id` | null |
| `created_at` | |

Índice único parcial `(email) WHERE status = 'nuevo'` (CA-02.3).

### `owner_invitation`

| Columna | Tipo |
|---|---|
| `id` | uuid |
| `email` | text en minúsculas |
| `name` | text null, ≤ 80 |
| `business_name` | text null |
| `category` | null |
| `token_hash` | text, SHA-256 hex, unique |
| `status` | enum `owner_invitation_status`: `pendiente`, `aceptada`, `cancelada` |
| `send_status` | enum: `enviado`, `fallido` |
| `expires_at` | |
| `last_sent_at` | |
| `created_by` | FK a `user` |
| `created_at` | |
| `accepted_at` | null |
| `accepted_user_id` | null |
| `cancelled_at` | null |
| `cancel_reason` | null, 5–1000 |

- Índice único parcial `(email) WHERE status = 'pendiente'` (CA-06.3, CA-06.8).
- "Vencida" no es un estado guardado: es `pendiente` con `expires_at < now()`.

### Auditoría
`admin_audit_log` ya existe. Se usa con acciones como `owner_invitation.create`, `.resend`, `.cancel`, `access_request.invite`, `.discard`, `owner_invitation.accept` y `super_admin.create`. Nunca guarda tokens ni links (CA-16.4).

## 2. Token de invitación de dueño
- 32 bytes de `crypto.randomBytes`, en base64url (43 caracteres). En la base se guarda solo `sha256`.
- Vence 24 h después de `last_sent_at`.
- Reenviar reemplaza `token_hash` y `expires_at`, así que el link anterior deja de servir (CA-07.2).
- Cancelar invalida el link.
- El link se gasta solo al activar o aceptar (D-60), en una transacción con `SELECT … FOR UPDATE` sobre la invitación (CA-09.4).
- Ruta de la página: `/invitacion-negocio/{token}`. Se agrega al proxy y a los slugs reservados si hace falta.
- La página lleva `Referrer-Policy: no-referrer`, `Cache-Control: no-store` y `noindex`. El token nunca va a logs (como `/gestion`, I15).

## 3. Cierre del registro (D-61)
- `databaseHooks.user.create.before` de Better Auth rechaza la creación salvo que se cumpla una de estas dos condiciones:
  - **(a) Activación de dueño:** la llamada viene del servicio de activación de dueño. Se marca con un contexto del servidor (`AsyncLocalStorage`) y no puede activarse desde el pedido HTTP.
  - **(b) Invitación de profesional:** el email tiene una invitación de profesional `invitation` vigente: no aceptada, no vencida y con el mismo email sin distinguir mayúsculas.
- Si rechaza, `POST /api/auth/sign-up/email` responde siempre lo mismo, sea el email nuevo o existente (CA-01.2), y no manda ningún email. Desaparece el `onExistingUserSignUp` para los emails sin invitación. Backend define el código exacto y lo documenta.
- Campos extra en el sign-up (`isSuperAdmin`, `can_own_business`, `emailVerified`, etc.): se ignoran o se rechazan. Hay que verificar `additionalFields` con `input: false` (CA-01.3).
- **Alta de negocio:** `POST /api/v1/panel/business` exige `can_own_business`. Si falta, responde `403 OWNER_INVITATION_REQUIRED` con "Para crear un negocio necesitás una invitación.".
  - `GET /me` lo refleja en `canCreateBusiness` y agrega `createBlockedReason: "suspended" | "invitation_required" | null`.
  - Rigen además DIR-01 y D-35.

## 4. API pública

### `POST /api/v1/access-requests` (sin sesión, con Origin y JSON)
- **Body:** `{ name, email, businessName, category, website }`. `website` es la trampa anti-bots.
- **Respuesta:** siempre `202 {}` para pedidos nuevos, repetidos, de un email que ya es dueño y con trampa (CA-02.2, CA-02.5, CA-02.6).
- **Tiempo de respuesta:** parejo en todos los casos (mismo trabajo de base en cada camino, o un piso de tiempo; Backend elige y lo mide).
- **Errores:**
  - Datos inválidos: `400 VALIDATION_ERROR` con `fields`.
  - Tope global de 30 pedidos guardados por hora, que se evalúa primero (CA-02.7, CA-02.8): `429 TOO_MANY_REQUESTS` con el texto de la spec.
  - Límite por IP de 5 por hora: también `429`.

### `GET /api/v1/owner-invitations/{token}` (sin sesión)
- **Vigente:** `200 { email, name, hasAccount: boolean, businessName, category }`. No la consume (CA-08.1, CA-08.2).
- **Cualquier otro caso:** `404 NOT_FOUND`, con la misma respuesta y un tiempo parejo (CA-11.1).

### `POST /api/v1/owner-invitations/{token}/activate` (sin sesión)
- **Body:** `{ name, password }`. Si viene un email, se ignora (CA-09.3).
- **Solo para emails sin cuenta.** Si el email ya tiene cuenta: `409 ACCOUNT_EXISTS`.
- **Qué hace:** crea el usuario con Better Auth (`auth.api.signUpEmail`) dentro del contexto (a), con `emailVerified = true` y `can_own_business = true`. Además:
  - marca la invitación `aceptada`;
  - si viene de un pedido, deja el pedido en `invitado`;
  - inicia sesión (cookie);
  - deja registro en la auditoría.
  - Todo es atómico respecto a la invitación.
- **Respuesta:** `200 { next: "/panel/alta" }`.
- **Errores:**
  - Contraseña corta o filtrada (HIBP): `400` con el campo.
  - Invitación no vigente: `404` (CA-09.5).
- **Rate limit:** 10 por IP cada 15 min.

### `POST /api/v1/owner-invitations/{token}/accept` (con sesión)
- Exige que el email de la sesión sea el de la invitación, sin distinguir mayúsculas. Si no coincide: `403 INVITATION_EMAIL_MISMATCH` (CA-09.6, CA-10.4).
- Si coincide:
  - pone `can_own_business = true` y `emailVerified = true` (CA-10.2);
  - marca la invitación `aceptada`;
  - deja registro en la auditoría.
- **Respuesta:** `200 { next: "/panel/alta" }`.

## 5. API de super-admin (`/api/v1/admin/...`)

### Guard `requireSuperAdmin`
- **Requisitos:** sesión válida, `user.is_super_admin` y `user.twoFactorEnabled`.
  - Con el plugin `twoFactor`, la sesión existe solo si se pasó el segundo factor.
  - Hay que verificar que no se pueda obtener sesión sin pasarlo. Si no es así, Backend marca la sesión.
- **Cualquier otra persona** recibe `404 NOT_FOUND` (CA-03.4), y el intento queda registrado (CA-16.3).
- **Super-admin sin 2FA configurado** recibe `403 TWO_FACTOR_REQUIRED`, y la pantalla lo lleva a configurarlo (CA-03.1).
- **Intentos de 2FA:** 5 fallos en 10 min (CA-03.3), con la regla de rate limit de Better Auth en `/two-factor/*`.
- **Códigos de respaldo:** los del plugin (CA-03.6).

### Endpoints

| Método y ruta | Qué hace |
|---|---|
| `GET /api/v1/admin/access-requests?status=nuevo\|invitado\|descartado` | Lista con conteos por estado; `hasAccount` por fila (CA-04.4); estado de la invitación vinculada |
| `POST /api/v1/admin/access-requests/{id}/invite` | Si el pedido no está `nuevo`: `409 ALREADY_RESOLVED`. Si no, aplica las reglas de invitar directo (CA-05.6) |
| `POST /api/v1/admin/access-requests/{id}/discard` | `{ reason }` |
| `POST /api/v1/admin/owner-invitations` | `{ email, name? }`. `409 INVITATION_EXISTS` (CA-06.3). `409 ALREADY_OWNER` (CA-06.4). Si es cuenta no dueña: `201` con `hasAccount: true` (CA-06.5). Con pedido nuevo del mismo email, lo pasa a `invitado` (CA-06.7) |
| `GET /api/v1/admin/owner-invitations?status=pendiente` | Pendientes y vencidas, con `sendStatus` |
| `POST /api/v1/admin/owner-invitations/{id}/resend` | 3 por hora por invitación (CA-07.3, `429`). `409 NOT_PENDING` (CA-07.5) |
| `POST /api/v1/admin/owner-invitations/{id}/cancel` | `{ reason }`. `409 NOT_PENDING` |

- **Envío del email:** sincrónico dentro del pedido, con tiempo máximo de 5 s. Si falla: `send_status = fallido` y respuesta `502 EMAIL_FAILED`. La pantalla nunca dice "enviada" (CA-07.6).
- **Plantilla:** email "Te invitaron a BENi" según la spec, con HTML y texto plano y dos variantes (con o sin cuenta).

## 6. Primer super-admin (HU-INV-15)
- Script `npm run admin:crear` (`scripts/crear-admin.ts`).
  - Es interactivo: pide email, nombre y la contraseña dos veces, sin mostrarla en pantalla.
  - No acepta la contraseña por argumento ni por variable de entorno.
  - Usa `DATABASE_URL_OWNER` y crea al usuario con el hash de Better Auth.
  - Deja al usuario con `is_super_admin`, `emailVerified` y `can_own_business = false`.
  - Deja registro en la auditoría.
- Rechaza en estos casos:
  - un email que ya existe (CA-15.4);
  - si ya hay un super-admin (CA-15.5);
  - si el proceso no corre en una terminal interactiva.
- Las variables `SEED_ADMIN_*` del seed se quitan, o quedan solo para pruebas automáticas (Backend decide y lo documenta). La guía del Director usa el script.

## 7. Pantallas (Frontend)
Siguen el estilo aprobado del panel (neutro, `DESIGN.md`) y los textos de la spec.

- **`/registro`:** pasa a ser "Solicitar acceso" (HU-INV-02). Los links "Crear cuenta" de `/ingresar` y de las páginas de BENi cambian (CA-01.5). `/registro/revisa-tu-email` sigue para los profesionales.
- **`/invitacion/[token]` (profesional):** crea la cuenta con el formulario actual. El servidor ahora lo permite solo con esa invitación.
- **`/invitacion-negocio/[token]`:**
  - "Te invitaron a BENi" con el botón **Continuar** (no gasta el link).
  - Después:
    - formulario de nombre y contraseña (HU-INV-09);
    - o ingreso (HU-INV-10), con "Ingresá para aceptar la invitación" y vuelta a la página con "Aceptar invitación";
    - o "Esta invitación es para otro email." con "Cerrar sesión y continuar".
  - Pantalla única de link que no sirve (HU-INV-11).
- **`/panel/alta`:**
  - Con `createBlockedReason = "invitation_required"` muestra "Para crear un negocio necesitás una invitación." y "Solicitar acceso".
  - Con una invitación de pedido, el nombre del negocio y el rubro vienen precargados (PA-4). Backend los expone en `GET /me` como `ownerInvitationPrefill`, o Frontend los toma de la respuesta de activate/accept.
- **`/admin`:** layout mínimo con dos secciones, "Pedidos de acceso" (filtros, Invitar, Descartar) e "Invitaciones" (Invitar por email, pendientes, Reenviar, Cancelar). Incluye:
  - configuración del 2FA (QR o clave, código, códigos de respaldo);
  - pedido del código al ingresar.
  - Ingreso del super-admin: `/ingresar` normal, y si `isSuperAdmin`, va a `/admin`.
- **Capturas** a 375 y 1280 de cada pantalla nueva.

## 8. Pruebas mínimas
- Sign-up directo por API rechazado: email nuevo, email existente y con campos extra.
- El profesional invitado puede crear su cuenta, pero con otro email no.
- Link reutilizado, vencido (borde de 24 h), cancelado y reemplazado por un reenvío.
- Email distinto al invitado.
- Doble activación simultánea.
- Pedidos en masa: 100 simultáneos dejan como máximo 30.
- Respuesta idéntica en los casos de CA-02.2.
- Guard de super-admin: sin sesión, dueño, profesional, super-admin sin 2FA.
- Script de admin.
- Backfill de `can_own_business`.
- Cuentas existentes: ingreso y recuperación de contraseña.
- E2E en navegador real, en celular emulado y escritorio, del recorrido completo: solicitar → admin invita (con 2FA, usando el secreto TOTP de prueba) → email en outbox → Continuar → crear cuenta → alta del negocio.
- Evidencia versionada en `docs/evidencia/invitaciones-*.txt`.

## 9. Revisión
(Backend y Frontend anotan acá sus observaciones. El Líder decide.)

### Backend (2026-12-26)
Cada punto: observación → propuesta y estado. "Aplicado" mantiene el comportamiento de la spec.

**Aplicado (desvíos y precisiones)**
- **B1 (§3):** con solo `databaseHooks`, Better Auth 1.7.31 busca el email antes y responde distinto según exista (y dispara `onExistingUserSignUp`). → El rechazo está en `hooks.before` (403 `INVITATION_REQUIRED`, antes de buscar) y el hook de base queda como segunda barrera.
- **B2 (§4, "todo es atómico"):** Better Auth escribe la cuenta por otra conexión. → La invitación queda bloqueada (`FOR UPDATE`, pool aparte para no trabarse) mientras se crea; la habilitación y el gasto del link van en esa transacción. Si algo falla queda una cuenta sin habilitar y la invitación vigente (entra por "ingresar y aceptar", CL-I12). Si falla solo abrir la sesión, `next: "/ingresar"`.
- **B3 (§5, 2FA):** una sesión creada con contraseña antes de configurar el 2FA valdría como admin, y "confiar en este dispositivo" saltea el código. → `session.two_factor_verified` (sin marca: 401) y `trustDevice` forzado a false.
- **B4 (§5, intentos):** la regla de rate limit cuenta pedidos por IP, no fallos. → Bloqueo por cuenta del plugin: 5 fallos seguidos, 10 min. Queda además su límite de 3 cada 10 s.
- **B5 (§4):** los dos 429 del pedido usan `TOO_MANY_REQUESTS` y el mismo texto.
- **B6 (§4 y matriz de la spec):** `accept` con la cuenta de super-admin responde 403 `FORBIDDEN`.
- **B7 (§5):** invitar desde un pedido con email que falla deja el pedido `invitado` y la invitación "No se pudo enviar" (se reenvía desde Invitaciones).
- **B8 (§1, §6):** `session.two_factor_verified` es columna nueva; `SEED_ADMIN_*` se quitaron.
- **B9 (§7):** `/me` agrega `user.isSuperAdmin` y `user.twoFactorEnabled`.
- **B10 (§2):** `admin` sale del matcher del proxy (si no, `/admin` daría 404 siempre). Hasta que exista la página, `/admin` responde 200 con "no encontrado".
- **B11 (§5):** los rechazos de `/admin` se auditan con tope de 20 por hora por IP (la auditoría no se puede purgar).

**Para decidir (no aplicado)**
- **B12 (§3 b, seguridad):** la invitación de profesional se comprueba solo por email. Quien conozca el email invitado puede crear antes la cuenta (sin verificar) con su contraseña, y distinguir que ese email tiene una invitación (200 vs 403). → Que `/invitacion/[token]` mande el token en el alta y el servidor lo exija.
- **B13 (§4, tope):** como cuenta los **guardados**, quien llene 29 puede averiguar con dos pedidos más si un email se guardó (o sea, si es de un dueño o repetido). → Contar los pedidos aceptados (con o sin guardado). Cambia cuándo salta el tope.
- **B14 (CA-06.5, visible):** el aviso "ya tiene una cuenta" solo llega después de enviar (`hasAccount`). Si tiene que estar antes, hace falta una consulta previa. → Mostrarlo en la confirmación, o agregar el endpoint.
- **B15 (CA-10.x, visible):** una cuenta existente sin verificar no puede ingresar a aceptar sin reenviar la verificación. → `/ingresar` ofrece reenviarla (`/api/auth/send-verification-email`).
- **B16 (PA-7):** no se borran los pedidos descartados a los 12 meses; falta la decisión.

### Decisiones del Líder sobre B12–B16 (2026-12-26)
- B12: SE APLICA. El alta de cuenta de profesional exige el token de su invitación (campo en el sign-up desde `/invitacion/[token]`), con email coincidente; sin token válido, la misma respuesta 403 que cualquier sign-up rechazado (sin distinguir si el email tiene invitación). D-62.
- B13: SE APLICA. El tope global cuenta todos los pedidos válidos aceptados para procesar (guardados o no, incluida la trampa), no solo los guardados. D-62.
- B14: se muestra en la confirmación tras invitar ("Ese email ya tiene una cuenta. Va a aceptar ingresando con su contraseña."); sin endpoint previo. Se informa al Director.
- B15: `/ingresar` ofrece reenviar la verificación (como propone Backend). Se informa al Director.
- B16: pendiente del Director (PA-7); por ahora no se borra nada.

### Cambios por la auditoría (D-64, 2026-12-26)
Prevalecen sobre §1, §4 y §5: el backfill no habilita al super-admin; el límite de "Solicitar acceso" es 5/h por red (/24 IPv4, /64 IPv6) y la trampa no cuenta en el tope global; `requireSuperAdmin` exige una sesión de menos de 12 h (si no, `401 UNAUTHENTICATED` y reingreso); `/ingresar` y `/registro` van con `no-referrer` y `no-store`; tope global de 200 registros de auditoría de rechazos por hora.
