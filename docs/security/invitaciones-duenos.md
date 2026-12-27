# BENi — Auditoría de Seguridad: alta de dueños por invitación

Fecha: 2026-12-26. Auditor: agente de Seguridad. Rama `invitaciones/duenos` (HEAD `ce2bbb5`). Alcance: `git log etapa-7/gestion..HEAD` (19 commits, 156 archivos). Lo de `etapa-7/gestion` ya estaba auditado (`docs/security/etapa-7.md`).

Entorno, solo local:
- **App:** `next build` y `next start -H 127.0.0.1 -p 3120` (PID 10312), con `BETTER_AUTH_URL=http://127.0.0.1:3120`, `TRUSTED_IP_HEADER=x-real-ip` y `EMAIL_DRIVER=outbox`.
- **Base:** `beni-wt-db-1` (5433), base propia `beni_seg_inv`.
  - Se migró primero hasta la 0009 y se cargaron filas de prueba para el backfill. Después se aplicó la 0010 con `npm run db:migrate` y se cargó el seed demo.
  - Al terminar se borró entera.
- **Pruebas de Backend:** `beni-wt-db-test-1` (5434), con `npm run test:db`.
- **Navegador:** Chromium 1260 del Playwright del repo, en modo headless.
- **Datos:** cuentas `seg-inv-*` y `seg-bf-*@example.com` y pedidos `seg-inv-*`. Las IP de prueba eran 10.x. Todo quedó en `beni_seg_inv`, que se borró.
  - Además se borraron del outbox los 45 emails de esta sesión (19:18 a 19:33 UTC). Eran todos de `seg-*`, salvo los 2 avisos de `demo-barberia` de la reserva de regresión.
- **Terceros:** la app consultó `api.pwnedpasswords.com` por su cuenta (D-26, k-anonimato), solo con contraseñas de prueba.
- **Instalaciones:** ninguna. Gitleaks, trufflehog y semgrep no están instalados: los secretos se buscaron con `grep` sobre el diff.

Evidencia versionada (tokens reemplazados por `<token>`):
- `docs/evidencia/invitaciones-seg-dinamico.txt`: backfill, cierre del registro, otras vías de Better Auth, tokens, link reutilizado, vencido, cancelado y reenviado, carreras, accept, pedidos de acceso (respuesta, tiempos, topes, 100 simultáneos, abuso), y super-admin (guard, 2FA, respaldo, IDOR, CSRF y auditoría de rechazos).
- `docs/evidencia/invitaciones-seg-navegador-cabeceras.txt`: navegador real (XSS en el panel y en el email, referer, almacenamiento, `/admin` sin permiso), cabeceras y caché de `/admin` y `/registro`, auditoría sin tokens y log completo del servidor.
- `docs/evidencia/invitaciones-seg-script-deps.txt`: `admin:crear` sin terminal, regresión en ejecución, `npm run test:db`, dependencias y `npm audit`, y búsqueda de secretos.
- `docs/evidencia/invitaciones-seg-scripts.txt`: los scripts usados.

## Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos ni altos. Las reservas son:
- **SEG-INV-01 (Media):** con 30 pedidos por hora desde 6 IP, o con 30 envíos que llenan la trampa, cualquiera deja "Solicitar acceso" respondiendo 429 a todos durante una hora, y puede sostenerlo. No expone datos. El Director sigue pudiendo invitar directo. Es consecuencia de D-62 y D-63: hay que aceptarlo por escrito o acotarlo como se propone abajo.
- **SEG-INV-02 (Baja):** la sesión de super-admin dura 7 días y se renueva sola.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 1 | SEG-INV-01 |
| Baja | 1 | SEG-INV-02 |
| Informativa | 5 | SEG-INV-03, 04, 05, 06, 07 |

### Qué funcionó, verificado en ejecución

**1. Cierre del registro (RNF-INV-01, D-61, D-62)**
- `POST /api/auth/sign-up/email` sin invitación da siempre `403 {"code":"INVITATION_REQUIRED",…}` con el mismo cuerpo. Se probó:
  - email nuevo, de un dueño, en mayúsculas y sin verificar;
  - con campos extra (`isSuperAdmin`, `canOwnBusiness`, `can_own_business`, `emailVerified`, `role`, `twoFactorEnabled`);
  - con un token inventado y con un token que no es texto.
- No se creó ninguna cuenta ni salió ningún email.
- Los emails mal formados, que no son texto o que tienen espacios dan 400 de la validación de Better Auth. No pueden ser de ninguna cuenta.
- El límite de 3 por minuto sigue vigente: 403, 403, 403, 429, 429.
- **Otras vías de Better Auth 1.7.31:**
  - El código del paquete crea usuarios solo en `sign-up` y en el alta por OAuth (y en plugins que no se usan).
  - `sign-in/social` y `link-social` dan 404 `PROVIDER_NOT_FOUND`.
  - Las rutas de magic link, anónimo, email-otp, `admin/create-user` y teléfono dan 404.
  - `change-email` da 400 `CHANGE_EMAIL_DISABLED`, y `update-user` con `email` da 400.
  - `update-user` con `isSuperAdmin`, `canOwnBusiness` o `twoFactorEnabled` da 400 `FIELD_NOT_ALLOWED`. Con `emailVerified` o en snake_case, el campo se ignora: la base no cambió.
  - `update-session` con `twoFactorVerified` o `activeBusinessId` da 400 `FIELD_NOT_ALLOWED`.
- **Profesional (B12):**
  - Dan el mismo 403 y no crean nada: sin token (con un email invitado), con el token de otra invitación, con un email que no es el invitado o que ya existe, con el token vencido y con el token aceptado.
  - Con su token, aunque mande el email en mayúsculas y campos extra, crea la cuenta sin verificar, sin habilitación de dueño y sin super-admin. No puede ingresar hasta verificar.
  - El dueño que invita no ve el token (`POST /panel/professionals/{id}/invite` devuelve `{ email, expiresAt }`). Por eso un tercero no puede crear la cuenta antes que el invitado.

**2. Alta de negocio y backfill**
- Una cuenta sin `can_own_business` recibe `403 OWNER_INVITATION_REQUIRED`, y `/me` responde `canCreateBusiness:false` y `createBlockedReason:"invitation_required"`.
- Las cuentas previas que el backfill habilita ingresan y crean su negocio (201). La que solo era profesional recibe 403.
- Backfill sobre 6 filas previas:
  - dueño, mixto (dueño y profesional) y sin membresía quedan en `true`;
  - solo profesional queda en `false`;
  - la cuenta sin verificar y la de super-admin quedan en `true` (ver SEG-INV-05).

**3. Invitaciones de dueño (RNF-INV-03, 04)**
- **Token:** 43 caracteres base64url (32 bytes). La fila guarda `sha256(token)` y el token en claro no está en ninguna columna. 5 altas dieron 5 tokens distintos. Vence a las 24 h.
- **Preview:** no gasta el link. Después de 11 aperturas la invitación sigue `pendiente`. Responde con `Cache-Control: no-store`.
- **404 uniforme:** un token inexistente, uno corto, uno largo, uno en mayúsculas, un path traversal, una inyección y el hash usado como token dan el mismo 404, todos en 184 a 215 ms (hay un piso de 150 ms).
- **activate:**
  - Un `email`, `isSuperAdmin` o `canOwnBusiness` en el cuerpo se ignoran: la cuenta se crea con el email invitado, verificada, habilitada y sin super-admin.
  - La cookie de sesión sale `HttpOnly; SameSite=lax`. No sale email de verificación.
- **Link que no sirve:** reutilizado da 404 en preview, activate y accept. Vencido a las 24 h 01 min da 404; a las 23 h 59 min funciona. Cancelado da 404. Reenviado: el viejo da 404 y el nuevo 200. El tope de reenvío es de 3 por hora.
- **Doble activación:** 10 en paralelo dan un 200 y nueve 404, con 1 cuenta y 1 registro de auditoría.
- **Carreras:** activar y cancelar a la vez (6 rondas) queda siempre consistente: cancelada y sin cuenta. Activar y reenviar a la vez (3 rondas): aceptada y reenvío 409.
- **accept:**
  - Sin sesión: 401. Con la sesión de otro email: 403 `INVITATION_EMAIL_MISMATCH`, y esa cuenta no se habilita.
  - El super-admin con su propio email recibe 403 `FORBIDDEN`. Con el email correcto se habilita.
  - Sin `Origin` o con uno ajeno: 403, también en activate.
- **Cuenta existente sin verificar:** preview da `hasAccount:true` y activate da 409 sin gastar el link. Ingresar da `EMAIL_NOT_VERIFIED` y la invitación sigue pendiente.
- **Datos de activate:** la contraseña corta, la filtrada y un nombre con caracteres de control dan 400 sin gastar el link. El límite de activate es de 10 cada 15 min por IP (el 11.º da 429).
- **Navegador real:**
  - La página del link sale con `<meta name="referrer" content="no-referrer">` y las cabeceras `Referrer-Policy: no-referrer`, `Cache-Control: no-store` y `X-Robots-Tag: noindex`. No carga recursos externos.
  - Al terminar, `document.referrer` en `/panel/alta` está vacío y ningún pedido salió con un referer que tuviera el token.
  - El token y la contraseña no quedan en `localStorage` ni en `sessionStorage`. El link reabierto muestra "Esta invitación venció o ya se usó."
- **Logs y auditoría:**
  - El log completo del servidor no tiene tokens ni emails.
  - En `admin_audit_log` no hay hashes, links, contraseñas ni cadenas de 43 caracteres.
  - `beni_app` no tiene UPDATE ni DELETE sobre la auditoría, y siguen los triggers `no_update_delete` y `no_truncate`.

**4. Solicitar acceso (RNF-INV-06, 07, 08)**
- **Respuestas:** nuevo, repetido, de un dueño y trampa dan `202 {}` con el mismo conjunto de cabeceras. Solo se guardó el primero.
- **Tiempos** (15 por caso, intercalados): p50 de 414 a 416 ms y máximo de 418 en los cuatro casos. Hay un piso de 400 ms.
- **Límite por IP:** de 7 pedidos de una IP, 5 dan 202 y 2 dan 429 con `Retry-After`.
- **100 simultáneos:** 30 dan 202 y 70 dan 429, y se guardan 30. El tope global es atómico y cuenta todo pedido válido (B13), así que ya no revela si un email se guardó.
- **Validación:** un campo extra da 400 y los caracteres de control dan 400. Sin `Origin` o con uno ajeno: 403. Con `text/plain`: 415. No se mandó ningún email a quien pidió acceso.
- **Inyección:** se envió por pantalla un nombre `<img src=x onerror=…>` y un negocio `"><svg onload=…>`.
  - En `/admin` el texto se ve literal: no hay `img` ni `svg` en el DOM, `window.__xss` queda en null y no hubo diálogos.
  - En el email, el HTML queda escapado (`&lt;img …`), y el texto plano lo muestra tal cual, que es inofensivo.

**5. Super-admin (RNF-INV-05, 09, 10)**
- **Guard:** sin sesión, dueño y profesional reciben 404 en `GET` y `POST`. El super-admin sin 2FA recibe 403 `TWO_FACTOR_REQUIRED`, también después de `enable` y antes de verificar el código.
- **Sesión previa al 2FA:** al configurar el 2FA, Better Auth revoca la sesión que solo tenía contraseña: después da 404 en admin y 401 en `/me`. Solo la sesión creada por `verify-totp` o `verify-backup-code` queda con `two_factor_verified`.
- **Ingreso:** el nuevo ingreso devuelve `twoFactorRedirect` sin sesión, y la cookie del desafío no sirve para admin (404).
- **Intentos de 2FA:** 5 códigos errados desde 5 IP dan 401, y el 6.º da 429 `ACCOUNT_TEMPORARILY_LOCKED`. El código correcto también queda bloqueado, incluso desde un desafío nuevo.
- **Códigos de respaldo:** funcionan una sola vez (la segunda da 401) y la sesión que crean vale para admin. Los códigos y el secreto TOTP se guardan cifrados.
- **"Confiar en este dispositivo":** con `trustDevice:true` no sale ninguna cookie de confianza y el siguiente ingreso vuelve a pedir el código. `verify-otp` y `send-otp` dan error porque no están configurados.
- **IDOR:** un id inexistente o mal formado da 404. El dueño, el profesional y la sesión sin 2FA reciben 404 sobre una invitación real, que sigue pendiente.
- **CSRF:** sin `Origin` o con uno ajeno: 403. Con `text/plain` o `form`: 415.
- **Auditoría de rechazos:** de 25 rechazos desde una IP se registran 20, con `actor=anonimo`, método y ruta, sin datos.
- **Caché:**
  - `/admin`, `/admin/invitaciones` y `/registro` salen con `s-maxage=31536000`, pero son la misma cáscara estática para cualquiera: el HTML es idéntico byte a byte sin sesión y con la sesión del super-admin, y no tiene datos.
  - Los datos llegan por `/api/v1/admin/*`. `src/server/http/route.ts:52` pone `no-store` en toda respuesta de la API; se vio en el preview (200) y en los 404 de admin. Los pedidos RSC dan 307 a ambos.
  - No se cachea nada privado.

**6. `npm run admin:crear` (CA-15.x)**
- Por código, en `scripts/crear-admin.ts`:
  - Rechaza cualquier argumento y exige `stdin` y `stdout` TTY antes de leer nada.
  - La contraseña se lee con `readline` sin eco (la salida está silenciada) y con `historySize: 0`. No pasa por argumentos, variables ni archivos, y no se imprime: los errores muestran solo `error.message`.
  - Valida largo, filtración (k-anonimato) y repetición.
  - Lo que bloquea (super-admin existente o email tomado) se revisa dentro de un advisory lock.
  - Guarda solo el hash y deja registro en la auditoría.
- En ejecución: con la entrada por tubería o desde `/dev/null` rechaza ("Este comando es interactivo…", exit 1). Con `--password=…` rechaza ("no recibe argumentos", exit 1). No se creó nada.
- No se pudo probar la sesión interactiva: el entorno no tiene una pseudo-terminal y no se instaló nada para eso.

**7. Regresión**
- `npm run test:db`: 20 archivos y 493 pruebas pasan.
- En ejecución sobre 3120:
  - ingreso de cuentas previas;
  - recuperación de contraseña, con la misma respuesta para una cuenta existente, un invitado sin aceptar y un email inexistente, y sin crear cuentas (CA-14.4);
  - invitación de profesional completa: invitar, link, alta con token, verificación, ingreso y aceptación, con `can_own_business=false`;
  - reserva pública, y gestión por link (ver y cancelar).

**8. Dependencias**
- No hay paquetes nuevos: `package.json` solo suma el script `admin:crear` y `package-lock.json` no cambió.
- `npm audit` da las mismas 4 moderadas de D-59 (GHSA-67mh-4wv8-2f99, `esbuild` vía `drizzle-kit`). No hay nada nuevo.
- No hay secretos en el diff. El único `.env` versionado es `.env.example`.

## Hallazgos

### SEG-INV-01 — Cualquiera puede agotar el tope global de "Solicitar acceso" y bloquear los pedidos legítimos
- **Severidad:** Media. Afecta la disponibilidad de la única vía pública de alta. Hacerlo es trivial (30 pedidos por hora desde 6 IP, o con la trampa) y se puede sostener. No expone datos, y el Director puede invitar directo.
- **Estado:** Confirmado.
- **Ubicación:** `src/server/repos/access-requests.ts:35-45` (`saveAccessRequest`: tope `access-request-global` de 30 por hora, que se evalúa antes de mirar la trampa) y `src/app/api/v1/access-requests/route.ts:16-24` (5 por IP).
- **Descripción:**
  - El tope global de 30 por hora en ventana fija (D-63) cuenta todo pedido válido, incluida la trampa (D-62).
  - Desde cero, 6 IP × 5 pedidos lo llenan, y desde ahí un pedido legítimo desde otra IP recibe 429 con `Retry-After: 3597`.
  - Lo mismo con 30 envíos que llenan la trampa: no guardan nada, pero bloquean a todos.
  - Con 100 pedidos simultáneos desde 100 IP: 30 dan 202 y 70 dan 429.
  - El costo de sostenerlo es de unos 30 pedidos por hora. Con IPv6 o proxies residenciales es casi gratis.
  - Contar la trampa no hace falta para cerrar el oráculo de B13. La trampa no depende del email, y el atacante ya sabe que la llenó.
- **Cómo reproducirlo:** dinámico §4.4, "Abuso del tope", con 6 IP × 5 pedidos (`x-real-ip`) y después un pedido desde una IP nueva, que da 429.
- **Recomendación** (Backend; la decisión es del Líder, y del Director si cambia lo que ve el público). Combinar:
  - (a) No contar la trampa en el tope global: responder `202 {}` sin incrementar. Mantiene la respuesta idéntica y no reabre B13.
  - (b) Agrupar el límite por origen por red y no por IP: /24 en IPv4 y /64 en IPv6.
  - (c) Subir el tope global (cada pedido es una fila, sin email) y, al acercarse al tope, pedir un desafío anti-bots (por ejemplo, Turnstile) en lugar de rechazar a todos.
  - (d) Si se acepta tal cual, dejarlo escrito en D-62 o D-63 con este costo, e indicar en "Solicitar acceso" un camino alternativo para contactar al Director.
- **Referencia:** OWASP API Security Top 10 API4:2023 (consumo de recursos sin restricción) y API6:2023 (flujos de negocio sensibles), CWE-770.

### SEG-INV-02 — La sesión de super-admin dura 7 días y se renueva sola
- **Severidad:** Baja. Para usar una cookie robada de super-admin hace falta robarla primero, pero esa sesión da acceso a todos los pedidos e invitaciones (datos personales) durante una semana, y la renovación automática la extiende.
- **Estado:** Confirmado por configuración. En ejecución se vio `Max-Age=604800` en la cookie de sesión de la misma instancia (activate, dinámico §3.3). No se midió la renovación en la sesión de admin.
- **Ubicación:** `src/server/auth.ts`: `session` no define `expiresIn` ni `updateAge`, así que valen los de Better Auth (7 días y renovación diaria). `requireSuperAdmin` (`src/server/http/guards.ts:67-76`) no mira la antigüedad de la sesión.
- **Descripción:** el 2FA se pide al ingresar, pero después la sesión de super-admin vale lo mismo que la de un dueño. ASVS L2 pide volver a autenticar cada 12 h, o tras 30 min sin uso, en cuentas con este nivel de acceso.
- **Recomendación** (Backend): en `requireSuperAdmin`, exigir que `session.createdAt` tenga menos de 12 h (y, si se quiere, inactividad de menos de 30 min). Si no, responder 401 para que la pantalla vuelva a pedir el ingreso con 2FA. No cambia nada para dueños ni profesionales.
- **Referencia:** OWASP ASVS 4.0 V3.3.2, CWE-613.

### SEG-INV-03 — El primer ingreso del super-admin configura el 2FA: quien tenga la contraseña antes puede configurarlo
- **Severidad:** Informativa.
- **Estado:** Confirmado (diseño, CA-03.1). Lo muestra dinámico §5.1: con solo la contraseña, `enable` y `verify-totp` dejan una sesión válida para admin.
- **Descripción:** entre `npm run admin:crear` y el primer ingreso del Director, la cuenta solo tiene contraseña. Quien la conozca en ese lapso puede ingresar primero, configurar su propia app de autenticación y quedarse con el panel.
  - El riesgo es bajo porque la contraseña solo se escribe en la terminal del Director.
  - Antes de desplegar importa: "cómo crear el primer super-admin en el entorno publicado" sigue pendiente.
- **Recomendación** (Líder y Backend): en `docs/PROBAR-EN-TU-PC.md` y en la guía de despliegue, indicar que el Director ingrese y configure el 2FA apenas crea la cuenta. Opcional: que el script ofrezca configurar el TOTP en la misma terminal.
- **Referencia:** OWASP ASVS V2.8, CWE-306.

### SEG-INV-04 — El token de la invitación viaja en la query de `/ingresar`
- **Severidad:** Informativa. Es la misma clase de riesgo que I15, ya pendiente para el despliegue.
- **Estado:** Confirmado por código y cabeceras.
- **Ubicación:** `src/app/(cuenta)/invitacion-negocio/[token]/invitacion-negocio.tsx:206-210` arma `/ingresar?siguiente=%2Finvitacion-negocio%2F<token>%3Fcontinuar%3D1`.
- **Descripción:**
  - `/ingresar` sale con `Referrer-Policy: strict-origin-when-cross-origin` (hacia otros sitios manda solo el origen) y `Cache-Control: s-maxage=31536000`. Hoy no carga recursos de terceros, así que no hay fuga por referer.
  - Pero la URL con el token queda en los registros de acceso del hosting y en el historial.
  - El `redact` de `src/server/log.ts` y el `logging.incomingRequests.ignore` de `next.config.ts` no cubren la forma codificada (`%2Finvitacion-negocio%2F`).
  - Pasa lo mismo con el link de profesional (`/registro?siguiente=/invitacion/<token>`), que ya existía.
- **Recomendación** (Frontend, con Backend para el log):
  - Aplicar `privateLinkHeaders` (`no-referrer`, `no-store`) también a `/ingresar` y `/registro`.
  - O guardar el destino en `sessionStorage` y no pasarlo en la URL.
  - En la lista de despliegue (I15), incluir las URL con `siguiente`.
- **Referencia:** OWASP ASVS V8.3.1, CWE-598.

### SEG-INV-05 — El backfill habilita al super-admin y a cuentas sin verificar, y el alta de negocio no excluye al super-admin
- **Severidad:** Informativa. No hay datos productivos (no se desplegó), así que solo afecta a bases locales con cuentas viejas.
- **Estado:** Confirmado (dinámico, "Backfill" y §3.11).
- **Ubicación:** `drizzle/0010_alta_de_duenos.sql` (`UPDATE … WHERE … OR NOT EXISTS (membership)`) y `src/server/repos/membership.ts` (`createBlockedReason` no mira `is_super_admin`).
- **Descripción:**
  - Un super-admin previo, por ejemplo el de `SEED_ADMIN_*` de etapas anteriores, queda con `can_own_business=true` y podría crear negocios. Eso contradice la regla que `accept` sí aplica (B6).
  - Las cuentas sin verificar quedan habilitadas. Una cuenta creada por un tercero con el email de otra persona, cuando el registro era abierto, sigue con la contraseña del tercero.
  - Si la víctima la verifica con "reenviar verificación" (B15), el tercero puede ingresar hasta que la víctima restablezca la contraseña (se verificó: login 200 y `/me` responde). El link de dueño sigue siendo necesario para habilitarla.
- **Recomendación** (Backend):
  - En la 0010 (todavía no aplicada en ningún entorno real), agregar `AND email_verified AND NOT is_super_admin`.
  - En `createBlockedReason`, devolver `invitation_required` para el super-admin.
  - Antes de desplegar, borrar las cuentas sin verificar con más de N días.
- **Referencia:** OWASP ASVS V4.1.3 y V2.5, CWE-269.

### SEG-INV-06 — `/admin` revela que existe para quien no es admin
- **Severidad:** Informativa.
- **Estado:** Confirmado (navegador real, B4).
- **Descripción:**
  - Un dueño en `/admin` ve "No encontramos esta página", pero el título de la pestaña es "Pedidos de acceso · BENi", y el JS público trae las rutas `/api/v1/admin/*`.
  - Las API siguen dando 404 y no hay datos expuestos. Es la cáscara estática, que se cachea igual para todos.
- **Recomendación** (Frontend): en el estado "no encontrado", poner el mismo título que el 404 general. Lo demás se acepta: la protección real está en el servidor.
- **Referencia:** CWE-200.

### SEG-INV-07 — Los rechazos de admin se auditan sin tope global
- **Severidad:** Informativa.
- **Estado:** Confirmado: 20 por hora por IP (dinámico §5.8).
- **Descripción:** la auditoría no se puede borrar (D-16, D-20). Con muchas IP, cualquiera puede agregar 20 filas por hora por IP sin sesión. El costo es de almacenamiento y de ruido para la consulta de la etapa 9.
- **Recomendación** (Backend): sumar un tope global (por ejemplo, 500 por hora) y contar en un contador los rechazos que no se registren. O aceptarlo en B11.
- **Referencia:** OWASP API4:2023, CWE-779.

## Qué se revisó y qué no

**Revisado:**
- Código: `src/server/auth.ts`, `signup-gate.ts`, `http/guards.ts`, `services/owner-invitations.ts`, los repos `owner-invitations`, `access-requests`, `accounts` y `membership`, todas las rutas nuevas de `/api/v1`, la migración 0010, `admin-bootstrap.ts`, `scripts/crear-admin.ts`, `next.config.ts`, `proxy.ts`, `log.ts`, las plantillas de email y las pantallas nuevas (fuentes de XSS y almacenamiento).
- Código de Better Auth 1.7.31: `sign-up`, `update-user`, `update-session` y el plugin `two-factor`.
- Todo lo de "Qué funcionó", en ejecución sobre `next start` y, donde aplica, en el navegador.

**No revisado:**
- La sesión interactiva de `admin:crear`: no hay pseudo-terminal en el entorno.
- El proveedor de email real.
- Las cabeceras y el caché del hosting (CDN real) y el encabezado de IP del proveedor.
- El comportamiento con IPv6.
- Las E2E de Frontend y QA, que corren en puertos de otros agentes. Se cubrió con mis pruebas en el navegador y con `test:db`.
- Rendimiento con 500 pedidos.
- Accesibilidad.
- Semgrep, gitleaks y trufflehog: no están instalados.

## Fuera de alcance / preexistente (no cambia el veredicto)
- **D-59 (Moderada, aceptada):** las mismas 4 de `npm audit`. No hay nada nuevo.
- **Cookie de sesión sin `Secure` en local (pendiente de despliegue):** se vio `HttpOnly; SameSite=lax` sin `Secure`, en http local.
- **I15 (pendiente de despliegue):** tokens en la ruta y registros del hosting. SEG-INV-04 lo extiende a la query.
- **D-26 (aceptada):** HIBP sigue en fail-open, con un tiempo máximo de 3 s.
- **Cuentas viejas sin verificar creadas por terceros cuando el registro era abierto:** es el clásico pre-hijack. Este cambio lo acota, porque ya no se pueden crear cuentas así. SEG-INV-05 cubre la parte nueva.

## Próximos pasos recomendados
1. **Líder y Director:** decidir SEG-INV-01 (aplicar a + b, o aceptarlo por escrito en D-62 o D-63).
2. **Backend:** SEG-INV-02 (antigüedad de la sesión de admin), SEG-INV-05 (backfill y `createBlockedReason`; la 0010 todavía se puede cambiar) y, si se decide, SEG-INV-07.
3. **Frontend:** SEG-INV-04 (cabeceras privadas en `/ingresar` y `/registro`, o el destino fuera de la URL) y SEG-INV-06 (título).
4. **Antes de desplegar:** SEG-INV-03 (guía del primer ingreso), más I15, la cookie `Secure` y el encabezado de IP.
5. **Seguridad:** re-auditar cada corrección en ejecución cuando el Líder la informe.

## Re-auditoría (2026-12-26, D-64)

Alcance: las correcciones de D-64 en `invitaciones/duenos` (HEAD `0db6873`): Backend `ba84915` a `003435d`, Frontend `cdb299e` y `0db6873`, y la guía `f466e52` (SEG-INV-03).

Entorno, solo local:
- **App:** `next build` y `next start -H 127.0.0.1 -p 3120` (PID 13716, parado), con `TRUSTED_IP_HEADER=x-real-ip` y `EMAIL_DRIVER=outbox`.
- **Base:** `beni-wt-db-1` (5433), base propia `beni_seg_reinv`. Se migró hasta la 0009, se cargaron filas para el backfill y después se aplicó la 0010 y el seed demo. Al terminar se borró.
- **Pruebas de Backend:** `beni-wt-db-test-1` (5434).
- **Navegador:** Chromium 1260 (`playwright-core` del repo), headless, sin mocks.
- **Instalaciones:** ninguna.

Evidencia: `docs/evidencia/invitaciones-seg-reaudit.txt`, con salidas y scripts.

### Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos ni altos. La única reserva es **SEG-INV-01 (Media)**: está mitigado en parte pero sigue abierto. Con 30 pedidos por hora todavía se agota el tope global. En IPv6 alcanza con una sola conexión doméstica.

| ID | Severidad original | Estado tras la re-auditoría |
|---|---|---|
| SEG-INV-01 | Media | **Parcialmente corregido: sigue abierto (Media)** |
| SEG-INV-02 | Baja | **Cerrado** |
| SEG-INV-03 | Informativa | **Cerrado** para el entorno local. Falta la guía de despliegue |
| SEG-INV-04 | Informativa | **Cerrado** para `/ingresar` y `/registro`. El registro de URL del hosting sigue en I15 |
| SEG-INV-05 | Informativa | **Cerrado** para el super-admin. Las cuentas sin verificar siguen habilitadas (no entró en D-64, sigue Informativa) |
| SEG-INV-06 | Informativa | **Cerrado** para cuentas con sesión. Nuevo: SEG-INV-08 para quien no tiene sesión |
| SEG-INV-07 | Informativa | **Cerrado** |
| SEG-INV-08 (nuevo) | Informativa | Abierto |

### Verificación de cada corrección

**SEG-INV-01: tope de "Solicitar acceso" (evidencia §1)**

Lo que se corrigió funciona:
- **Límite por red:**
  - Desde 10.201.1.10, seis pedidos dan 202 ×5 y 429.
  - Otras dos IP de la misma /24 reciben 429, y una de otra /24 recibe 202.
  - En IPv6, seis IP de la misma /64 dan 202 ×5 y 429. Se probaron escritas en mayúsculas, con ceros de más y completas.
  - Una IPv4 escrita como IPv6 mapeada (`::ffff:10.202.5.x`, también en hexadecimal) comparte la clave `10.202.5.0/24`.
  - Una IP con zona (`fe80::1%eth0`) se normaliza sin error.
- **La trampa no cuenta:**
  - 40 trampas desde 40 /24 dan `202 {}`, con el contador global en 0. Cinco trampas con emails propios no guardan ninguna fila.
  - Un pedido legítimo posterior da 202 y se guarda.
  - La trampa sí gasta el cupo de su red, y eso está bien.
- **No reabre el oráculo de B13:** trampa y normal salen con las mismas cabeceras. Los tiempos son p50 de 415 ms en el normal y 416 ms en la trampa, con un máximo de 418 en los dos.
- **Atomicidad:** 100 pedidos simultáneos desde 100 /24 dan 30 × 202 y 70 × 429.

Lo que sigue abierto, **costo actual de agotar el tope**:
- **IPv6:** 6 /64 de **una sola /48** (`2001:db8:bb:0..5::/64`) × 5 pedidos = 30 pedidos, todos 202.
  - Después, una víctima IPv4 y una IPv6 de otras redes reciben `429` con `Retry-After: 3588`, y no se guarda nada.
  - Una conexión doméstica con IPv6 suele recibir una /56 (256 /64) o una /48. Un túnel IPv6 gratuito entrega una /48.
  - O sea: una sola persona, con una sola conexión y 30 pedidos por hora, deja "Solicitar acceso" en 429 para todos, y lo puede sostener.
  - Depende de que el hosting pase la IPv6 real en el encabezado de confianza (pendiente de despliegue, D-50).
- **IPv4:** hacen falta 6 /24 distintas (6 × 5 = 30 dan 202, y la víctima recibe 429). Es más caro que antes, porque ya no alcanza con 6 IP de una misma red: hacen falta VPS en distintas redes o proxies residenciales. Sigue siendo barato.
- El impacto no cambió:
  - no se exponen datos;
  - se pierde la única vía pública de alta durante la hora;
  - el Director puede seguir invitando directo.
- Recomendación (Backend, con la decisión del Líder, y del Director si cambia lo que ve el público). Elegir una:
  - (c) del informe: subir el tope global, porque cada pedido es una fila chica, y al acercarse al tope pedir un desafío anti-bots en lugar de rechazar a todos.
  - Contar también por /48 en IPv6. Iguala el costo de IPv6 al de IPv4, pero no lo resuelve.
  - Aceptarlo por escrito en D-64 con este costo. En ese caso, que la pantalla de 429 ofrezca otro camino de contacto (decide el Director).

**SEG-INV-02: sesión de super-admin de 12 h (evidencia §2.1 y §4 B2)**
- Por API:
  - Con la sesión creada hace 11 h 59 min: `GET` da 200 y `POST` invitar da 201.
  - A las 12 h 01 min: `GET`, `POST` invitar y `POST` cancelar dan 401 `UNAUTHENTICATED`. No se creó la invitación.
- La renovación de Better Auth no lo evita: `expires_at` se extendió, pero `created_at` no cambió.
- Fuera de admin, la misma sesión sigue (`/panel/me` da 200), que es lo esperado.
- El nuevo ingreso pide 2FA (`twoFactorRedirect:true`). Después de `verify-totp`, admin vuelve a dar 200.
- **Navegador real, sin mock:**
  - En `/admin/invitaciones` se completó "Invitar por email" y se envejeció la sesión en la base a 12 h 01 min.
  - Al enviar: `401 /api/v1/admin/owner-invitations`, después `200 /api/auth/sign-out`, y queda en `/ingresar?siguiente=%2Fadmin%2Finvitaciones` sin mostrar un error.
  - Quedan 0 sesiones vigentes del admin y 0 invitaciones creadas.
- No se implementó el cierre por 30 min de inactividad, que era opcional en la recomendación. Se acepta.

**SEG-INV-03: guía del primer ingreso (por lectura)**
- `docs/PROBAR-EN-TU-PC.md:47` dice: "Apenas termine, ingresá…". También dice que el primer ingreso pide configurar el 2FA y que hay que guardar los códigos de respaldo.
- Queda para la guía del entorno publicado, que todavía no existe ("cómo crear el primer super-admin").

**SEG-INV-04: `/ingresar` y `/registro` (evidencia §3 y §4 B3)**
- Con y sin `?siguiente=` que lleve un token, los dos salen con `Referrer-Policy: no-referrer` y `Cache-Control: no-store`.
- En el navegador:
  - 20 pedidos desde `/ingresar` y 19 desde `/registro`, con 0 que llevaran `Referer`;
  - ningún recurso externo;
  - nada guardado en `localStorage` ni en `sessionStorage`.
- El log del servidor no tiene tokens ni emails.
- La URL con el token sigue quedando en el historial y en los registros del hosting. Eso sigue en I15, antes de desplegar.

**SEG-INV-05: super-admin (evidencia §0 y §2.2)**
- Backfill de la 0010 sobre 7 filas previas:
  - los dos super-admin quedan en `false`, incluido el que era dueño de un negocio;
  - dueño, sin negocio y mixto quedan en `true`;
  - solo profesional queda en `false`;
  - la cuenta sin verificar queda en `true`.
- Un super-admin con `can_own_business=true` puesto a mano:
  - `/me` responde `canCreateBusiness:false` y `createBlockedReason:"invitation_required"`;
  - el alta de negocio da 403 `OWNER_INVITATION_REQUIRED` y no se crea nada.
- Control: un dueño habilitado crea su negocio (201).
- Sigue igual que en la auditoría (Informativa, no estaba en D-64): el backfill todavía habilita cuentas **sin verificar**. Hay que decidirlo antes de desplegar, si existieran cuentas viejas así.

**SEG-INV-06: `/admin` para quien no es admin (evidencia §3 y §4 B1)**
- El HTML estático de `/admin` y `/admin/invitaciones` tiene `<title>BENi</title>` y ningún texto de administración.
- Un dueño con sesión, en las dos rutas, ve título y texto idénticos al 404 general (`/no-existe-seg-xyz`): "No encontramos este negocio · BENi".
- El super-admin ve "Pedidos de acceso · BENi" e "Invitaciones · BENi".

**SEG-INV-07: tope global de auditoría (evidencia §2.3)**
- 300 pedidos anónimos desde 15 IP (20 cada una) dan 300 × 404 y **200** filas nuevas.
- Después, 25 pedidos desde una IP nueva dan 25 × 404 y **0** filas.
- El dueño sigue en 404 y el super-admin sigue entrando (200).
- Observación, sin hallazgo: quien llene el tope oculta en la auditoría los rechazos que lleguen después durante esa hora. El total queda solo en el contador de la ventana, que no se guarda. Es el costo aceptado del tope.

### Hallazgo nuevo

#### SEG-INV-08: sin sesión, `/admin` lleva a ingresar en lugar del 404 general
- **Severidad:** Informativa.
- **Estado:** Confirmado (navegador real, evidencia §4 B1).
- **Ubicación:** `src/app/admin/_componentes/admin-root.tsx`. Ante el 401 de `/me`, redirige a ingresar.
- **Descripción:**
  - Sin sesión, `/admin` y `/admin/invitaciones` redirigen a `/ingresar?siguiente=%2Fadmin` (o `%2Fadmin%2Finvitaciones`), mientras que una ruta inexistente da el 404 general.
  - Así, un visitante anónimo distingue que `/admin` existe, contra la intención de CA-03.4 y SEG-INV-06.
  - No expone datos, y las rutas ya están en el JS público (aceptado en SEG-INV-06).
- **Recomendación** (Frontend; decide el Líder):
  - sin sesión, mostrar el mismo 404 general; el Director entra por `/ingresar` y después va a `/admin`;
  - o aceptarlo como está.
- **Referencia:** CWE-200.

### Regresión (evidencia §5 y §6)
- **Registro:** sigue cerrado (403 `INVITATION_REQUIRED`, sin cuentas).
- **Invitación de dueño:**
  - el token tiene 43 caracteres base64url y la preview da 200;
  - un token inventado da 404;
  - `activate` sin `Origin` o con uno ajeno da 403;
  - `activate` ignora `email` e `isSuperAdmin` del cuerpo y crea la cuenta verificada y habilitada, sin super-admin, con la cookie `HttpOnly; SameSite=lax`;
  - el link reutilizado da 404.
- **Guard de admin:**
  - el dueño recibe 404 al leer y al cancelar una invitación real, que sigue pendiente;
  - el super-admin con solo contraseña recibe `twoFactorRedirect` y 404 en admin;
  - sin `Origin` da 403 y con `text/plain` da 415.
- **Pedido de acceso normal:** da 202 y se guarda, el admin lo ve y no sale ningún email a quien pidió. Sin `Origin` da 403 y un campo extra da 400.
- **Resto de la app:** la página y la API públicas de `demo-barberia` dan 200, y `/panel/me` del dueño da 200.
- **Suites:**
  - `client-ip.test.ts`: 9 de 9;
  - `npm run test`: 278 de 278;
  - `npm run test:db`: 498 de 498.
- **Dependencias y secretos:**
  - `npm audit`: las mismas 4 moderadas de D-59;
  - `package.json` y el lock no cambiaron;
  - no hay secretos en el diff.

### Qué no se revisó
- El comportamiento real del hosting con IPv6 y su encabezado de IP (D-50). El cálculo de costo de SEG-INV-01 supone que la app recibe la IPv6 del cliente.
- La sesión interactiva de `admin:crear`, porque no hay pseudo-terminal.
- Las E2E de Frontend y QA, en puertos ajenos. Lo cubrieron mis pruebas en el navegador.
- El proveedor de email real.
- Semgrep, gitleaks y trufflehog, que no están instalados.

### Fuera de alcance / preexistente (no cambia el veredicto)
- **`/ingresar/restablecer?token=…` (Informativa, preexistente desde la etapa 4-5):**
  - El link de restablecer contraseña lleva el token en la query, y la página sale con `Referrer-Policy: strict-origin-when-cross-origin` y `Cache-Control: s-maxage=31536000` (evidencia §3).
  - Es la misma clase que SEG-INV-04, en una ruta hermana que D-64 no cubrió. Hoy no carga recursos de terceros, y el token vence en 1 h y sirve una sola vez.
  - Recomendación (Frontend): agregar `/ingresar/restablecer` a las cabeceras privadas de `next.config.ts`, e incluirla en I15.
- D-59, la cookie sin `Secure` en local, I15 y D-26: sin cambios respecto de la auditoría.

### Próximos pasos
1. **Líder y Director:** cerrar SEG-INV-01, con el tope más alto y un desafío, o aceptándolo por escrito en D-64 con el costo medido. Decidir SEG-INV-08 y la parte de cuentas sin verificar de SEG-INV-05.
2. **Frontend (opcional):** SEG-INV-08 y las cabeceras privadas en `/ingresar/restablecer`.
3. **Antes de desplegar:** la guía del primer super-admin en el entorno publicado (SEG-INV-03), I15, la cookie `Secure` y el encabezado de IP, comprobando que la IPv6 llegue.
