# BENi — Auditoría de Seguridad, etapas 4 y 5 (API del panel)

Fecha: 2026-12-26. Auditor: agente de Seguridad. Rama `etapa-4-5/api`, commits `e02f608..b69759f`.
Entorno: solo local.
- App: `npm run build` y luego `next start -p 3120 -H 127.0.0.1`, con `BETTER_AUTH_URL=http://localhost:3120` (NODE_ENV=production) y `TRUSTED_IP_HEADER` vacío, como en `.env.example`.
- Base: `beni-wt-db-1` (127.0.0.1:5433). La app se conectó como `beni_app`: 8 conexiones en `pg_stat_activity`.
- Datos: solo cuentas `seg.e45.*@example.com` y los negocios `seg-e45-a` y `seg-e45-b`. Al final se borraron por id.

## Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos ni altos. Se verificó en ejecución lo siguiente:
- **Aislamiento entre negocios:** 17 rutas con ids de otro negocio dan 404 y el negocio B no cambia (huella md5 igual antes y después).
- **Permisos del profesional:** 22 casos con el rol profesional se rechazan con 403 o 404.
- **Origen (CSRF):** se exige `Origin` exacto en todas las mutaciones.
- **Registro sin enumeración:** la respuesta es idéntica exista o no el email.
- **Verificación de email:** es obligatoria.
- **Bloqueo por cuenta:** funciona y el reseteo de contraseña lo limpia.
- **Tokens de reseteo:** son de un solo uso, vencen y cierran las sesiones abiertas.
- **haveIBeenPwned:** se usa k-anonimato (solo viaja el prefijo SHA-1 de 5 caracteres) y es fail-open con aviso, sin datos sensibles en el log.
- **Invitaciones:** el token se guarda solo como hash, es de uso único, vence, exige que coincida el email y resiste la carrera de dos aceptaciones simultáneas.
- **Subida de imágenes:**
  - el tipo se valida por bytes mágicos;
  - las imágenes se recodifican a WebP sin EXIF;
  - los archivos políglotas se neutralizan;
  - funcionan el límite de 2 MB y `limitInputPixels`.
- **`/media`:** resiste los intentos de path traversal.
- **Cron:** solo responde con el secreto, comparado en tiempo constante.
- **Rol `beni_app`:** no puede alterar `admin_audit_log` ni cambiar `session_replication_role`.

Las reservas son un hallazgo de severidad Media y cuatro Bajos. **SEG-E45-01 tiene que estar resuelto antes de cualquier despliegue**: sin `TRUSTED_IP_HEADER`, una sola persona puede bloquear el login y el registro de toda la plataforma.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 1 | SEG-E45-01 |
| Baja | 4 | SEG-E45-02, 03, 04, 05 |
| Informativa | 6 | SEG-E45-06 a 11 |

Evidencia versionada (tokens, cookies y secretos redactados):
- `docs/evidencia/etapa-4-5-seg-runtime.txt`: auth, enumeración, IDOR, roles, invitaciones, CSRF, cron, purga de 30 días, bloqueo, reseteo, seed, color de marca y limpieza.
- `docs/evidencia/etapa-4-5-seg-archivos.txt`: subidas, `/media` y cabeceras.
- `docs/evidencia/etapa-4-5-seg-db.txt`: privilegios de `beni_app`.
- `docs/evidencia/etapa-4-5-seg-hibp.txt`: sonda en proceso de haveIBeenPwned.
- `docs/evidencia/etapa-4-5-seg-deps.txt`: `npm audit`, licencias y secretos en los commits.
- `docs/evidencia/etapa-4-5-seg-logs.txt`: revisión del log del servidor.

## Modelo de amenazas breve

- **Activos:**
  - cuentas de dueño y de profesional;
  - datos del negocio: contacto, horarios, servicios y bloqueos;
  - sesión y negocio activo;
  - tokens de invitación y de reseteo;
  - imágenes subidas;
  - `admin_audit_log`;
  - `CRON_SECRET`;
  - credenciales de la base.
- **Actores:**
  - visitante anónimo;
  - usuario registrado sin negocio;
  - dueño del negocio A que ataca al negocio B;
  - profesional que intenta actuar como dueño o sobre la agenda de otro;
  - sitio externo (CSRF);
  - quien obtiene acceso de lectura a la base o a los logs.
- **Superficies:**
  - `/api/auth/*`;
  - `/api/v1/panel/*`;
  - `/api/v1/invitations/{token}/accept`;
  - `/api/cron/maintenance`;
  - `/media/[...key]`;
  - subida multipart con sharp;
  - roles de Postgres;
  - seed;
  - logs.

## Hallazgos

### SEG-E45-01 — Sin `TRUSTED_IP_HEADER`, el límite por IP es un solo contador para toda la plataforma
- **Severidad**: Media. El impacto es alto en producción: nadie puede entrar ni registrarse. La explotación es trivial: 5 pedidos por minuto a `/sign-in/email`. Depende de la configuración del despliegue.
- **Estado**: Confirmado en local. En producción es Potencial: depende de que se defina la variable.
- **Ubicación**:
  - `src/server/auth.ts:14` y `:50`: `ipAddressHeaders: []` cuando la variable está vacía.
  - `.env.example`: `TRUSTED_IP_HEADER=` está vacío.
  - Comportamiento de Better Auth en `node_modules/better-auth/dist/api/rate-limiter/index.mjs:236-247` (clave `no-trusted-ip`).
- **Descripción**: ignorar `X-Forwarded-For` está bien, porque así no se puede evadir el límite (evidencia runtime 2 y 17). El problema es que sin una IP confiable Better Auth pone a todos en el mismo contador por ruta. En local:
  - el login de C dio 429 porque otras cuentas habían gastado el cupo (punto 4 de la evidencia);
  - 7 intentos seguidos rotando `X-Forwarded-For` dieron `401 401 429 429 429 429 429` (punto 17).

  Con los valores del contrato, la plataforma entera acepta 5 logins por minuto, 3 registros por minuto y 3 reseteos cada 15 min. No hay ninguna protección que impida arrancar en producción sin la variable: solo queda el aviso `WARN` de Better Auth en el log (evidencia de logs). Es el punto 3 de SEG-E2-02, que sigue abierto.
- **Reproducción**: con la app en local sin la variable, mandar 5 `POST /api/auth/sign-in/email` con cualquier email. El 6.º pedido de cualquier persona recibe 429.
- **Recomendación** (Backend con el Líder, antes del primer despliegue):
  1. Que la app no arranque en producción (o que `/api/auth` responda 503) si `TRUSTED_IP_HEADER` está vacío, con una prueba que lo cubra.
  2. Definir en DECISIONES.md el encabezado del proveedor. En Vercel, verificar en su documentación cuál no se puede falsificar y comprobarlo en un preview real con dos IP distintas.
  3. Agregar una prueba que confirme que, con la variable definida, dos IP tienen contadores separados.
- **Referencia**: OWASP API4:2023 (consumo de recursos sin límite), ASVS V2.2.1; CWE-400, CWE-770.

### SEG-E45-02 — Cuando falla una consulta de Better Auth, el log guarda el email y el nombre
- **Severidad**: Baja. Son datos personales en los logs (Ley 25.326). Hace falta un error de base, por ejemplo dos registros simultáneos del mismo email.
- **Estado**: Confirmado (evidencia de logs: extracto del error de las dos altas simultáneas del mismo email).
- **Ubicación**: `src/server/auth.ts:21-95`. `betterAuth` no tiene `logger` propio. El error de Drizzle (`DrizzleQueryError`) se registra entero con `params` y `detail`.
- **Descripción**:
  - **Qué se reprodujo:** dos `sign-up/email` simultáneos con el mismo email nuevo. Uno da 200; el otro da 422 `FAILED_TO_CREATE_USER` y Better Auth registra `Failed to create user` con la consulta completa: `params: [id, "Seg Carrera Nombre", "seg.e45.carrera@example.com", ...]` y `detail: Key (email)=(...) already exists`.
  - **Qué no se reprodujo:** la misma vía, en un fallo al insertar en `account` o en `session`, registraría el hash de la contraseña o el token de sesión. Queda como Potencial.
  - **Contraste:** el `errorResponse` de `/api/v1` sí está bien: solo registra el código de Postgres y la restricción (`src/server/http/errors.ts:62-67`).
  - **Búsqueda en el log:** no aparecieron contraseñas, tokens, `Bearer` ni enlaces de invitación (evidencia de logs).
- **Recomendación** (Backend): configurar `logger` en Better Auth con una función que reciba el error y registre solo el nivel, el mensaje y `pgError(error)` (código y restricción), igual que `errorResponse`. Agregar una prueba que fuerce el registro concurrente y verifique que el log no contiene el email.
- **Referencia**: OWASP A09:2021, ASVS V7.1.1 y V7.1.2; CWE-532.

### SEG-E45-03 — El token de reseteo de contraseña se guarda en claro en la base
- **Severidad**: Baja. Hace falta acceso de lectura a la base (copia de seguridad, inyección SQL, consola del proveedor). El token sirve durante 1 h para tomar la cuenta.
- **Estado**: Confirmado (evidencia runtime 18: `identifier = 'reset-password:<token>'` existe tal cual).
- **Ubicación**: `src/server/auth.ts:21-38`, sin la opción `verification.storeIdentifier`.
- **Descripción**: los tokens de invitación (`invitation.token_hash`) y los de gestión de turnos (D-11) se guardan solo como hash. El de reseteo, en cambio, queda en texto plano en la tabla `verification`. Better Auth 1.7.31 trae `verification: { storeIdentifier: "hashed" }` (`node_modules/better-auth/dist/db/verification-token-storage.mjs`). Los enlaces de verificación de email son JWT firmados y no se guardan.
- **Recomendación** (Backend): activar `verification: { storeIdentifier: "hashed" }`. Probar de nuevo el reseteo de punta a punta: uso único, vencimiento y la prueba de integración que hoy consulta `identifier like 'reset-password:%'`.
- **Referencia**: ASVS V2.5.x y V6.4; CWE-312, CWE-640.

### SEG-E45-04 — El nombre del usuario no tiene largo máximo
- **Severidad**: Baja.
- **Estado**: Confirmado (evidencia runtime 20: `update-user` aceptó y guardó un `name` de 1.000.000 caracteres, que `/panel/me` devuelve entero).
- **Ubicación**:
  - `/api/auth/sign-up/email` y `/api/auth/update-user` (Better Auth, sin validación propia en `src/server/auth.ts`).
  - Se usa en `src/server/repos/business.ts:119`, donde se recorta bien a 60 para el profesional.
- **Descripción**:
  - **Impacto inmediato:** cada usuario puede inflar filas de 1 MB y las respuestas de `/me`.
  - **A futuro:** el nombre va a aparecer en el panel del super-admin, en las invitaciones y en los emails.
  - **Contraste:** la API del panel limita el JSON a 64 KB, pero `/api/auth` no tiene un límite equivalente.
- **Recomendación** (Backend): validar `name` (recortar espacios, 1 a 80 caracteres) en un `hooks.before` para `/sign-up/email` y `/update-user`, o en `databaseHooks.user.create.before` y `update.before`. Evaluar un límite de tamaño del cuerpo en `/api/auth`.
- **Referencia**: ASVS V5.1.3 y V13.1; CWE-1284, CWE-770.

### SEG-E45-05 — El bloqueo por cuenta se puede usar para bloquear a otra persona
- **Severidad**: Baja. Es un efecto conocido del diseño pedido en el contrato. El daño es acotado y hay una salida: el reseteo limpia el bloqueo.
- **Estado**: Confirmado (evidencia runtime 16 y 18c).
- **Ubicación**: `src/server/security/lockout.ts:16-37` y `src/server/auth.ts:53-65`.
- **Descripción**:
  - Con 10 intentos fallidos contra el email de la víctima (unos 2 minutos al ritmo del límite por IP), la cuenta queda bloqueada 15 min, aun con la contraseña correcta (`429 TOO_MANY_ATTEMPTS`). El atacante puede repetirlo indefinidamente.
  - Las variantes en mayúsculas y `X-Forwarded-For` no evaden el bloqueo (punto 16).
  - El bloqueo no revela si la cuenta existe: también cuenta para emails inexistentes (punto 17).
  - El reseteo de contraseña lo limpia: la víctima entra enseguida con la clave nueva (18c).
- **Recomendación**:
  - Backend: avisar por email al dueño de la cuenta cuando se bloquea.
  - PO / Frontend: que el mensaje de 429 en pantalla ofrezca "restablecer contraseña".
  - Más adelante: evaluar que el bloqueo cuente por cuenta e IP, o un desafío (CAPTCHA) en lugar del bloqueo total.
- **Referencia**: OWASP ASVS V2.2.1; CWE-645.

### SEG-E45-06 (Info) — Un `%` mal codificado en una ruta dinámica da 500
- Confirmado: `/api/v1/panel/services/%c0%af` y `/media/x/..%c0%af` responden `500 Internal Server Error` en texto plano, sin datos (evidencia de archivos, punto 11). Fuera de las rutas dinámicas da 404. Lo genera Next al decodificar los parámetros, antes del handler.
- Recomendación (Backend, baja prioridad): normalizar a 404 si Next lo permite (middleware/proxy). Si no, aceptarlo como comportamiento del framework.

### SEG-E45-07 (Info) — Límite de píxeles y costo de procesamiento de imágenes
- Confirmado (evidencia de archivos):
  - una bomba PNG de 10000×10000 (285 KB) y otra WebP de 16383×16383 (10 KB) se rechazan con 415 en 14 ms;
  - 8 subidas simultáneas de 6300×6300 (39,7 Mpx, justo bajo el límite de 40 Mpx) se procesan en menos de 0,7 s, con un pico de 410 MB en el proceso.
- Solo puede subir el dueño autenticado y no hay límite de cantidad. Recomendación (Backend, antes de conectar Vercel Blob por los costos): límite de subidas por usuario, por ejemplo 30 por hora, con `enforceRateLimit`.

### SEG-E45-08 (Info) — Tiempos y carrera en el registro
- Los tiempos de nuevo y existente no muestran una diferencia consistente en 3 rondas alternadas: 1086/667, 686/736 y 759/624 ms (incluye la consulta real a HIBP). No concluyente.
- Una carrera de dos registros simultáneos del mismo email nuevo devuelve 422 en uno de ellos. Solo revela que ese email se estaba registrando en ese mismo instante: no sirve para enumerar cuentas existentes.

### SEG-E45-09 (Info) — La clave de `login_attempt` es el SHA-256 del email, sin secreto
- `src/server/security/lockout.ts:9`. Con un diccionario de emails se puede saber quién intentó entrar. Se conserva como máximo 1 día (`purgeRateLimits`). Recomendación (Backend): usar HMAC-SHA-256 con un secreto del servidor.

### SEG-E45-10 (Info) — Cabeceras: lo que queda pendiente
- HSTS (`max-age=63072000; includeSubDomains`) se envía en cualquier build de producción, también por `http://localhost`. Ahí es inofensivo, porque los navegadores lo ignoran sin HTTPS. Antes de agregar `includeSubDomains` y `preload` en el dominio real, decidir el dominio (pregunta C).
- `/media` responde `Cache-Control: public, max-age=31536000, immutable`: una foto borrada puede seguir en cachés y CDN. Reverlo al pasar a Vercel Blob.
- La CSP completa (scripts y estilos) queda para la etapa 6, como dice el contrato.

### SEG-E45-11 (Info) — Lo positivo, verificado en ejecución
- **IDOR (punto 6):** todas las rutas con ids de B dan 404. Se probaron:
  - `active-business` a B;
  - invitación sobre un profesional de B;
  - foto de B (multipart), sin dejar archivos;
  - mezclas de servicio de A con profesional de B y al revés;
  - borrado de bloqueos de B, tanto del negocio como del profesional.

  Los listados de A no incluyen ids de B y la huella md5 de las filas de B no cambió.
- **Roles (punto 8):** el profesional recibe 403 en las rutas del dueño (también al editar su propio perfil, horario, servicios o foto). También:
  - no ve ni bloquea a otro profesional, ni al negocio entero, ni crea feriados;
  - sí crea y borra sus propios bloqueos;
  - el listado de profesionales devuelve solo el propio.
- **CSRF (punto 9):** 7 mutaciones dan 403 con `Origin` ausente, ajeno, `null`, con sufijo (`localhost:3120.evil.example`), `127.0.0.1` o `https`. Un `text/plain` con origen ajeno también da 403. El preflight CORS no devuelve `Access-Control-Allow-*`. Better Auth rechaza un `Origin` ajeno.
- **Auth:**
  - registro idéntico (mismas claves y valores, `token: null`, sin cookie) y aviso al dueño real;
  - `send-verification-email` y `request-password-reset` responden igual exista o no el email;
  - login sin verificar: `403 EMAIL_NOT_VERIFIED` solo con la contraseña correcta;
  - el enlace de verificación no inicia sesión;
  - `callbackURL` y `redirectTo` externos se rechazan (403);
  - cookie `HttpOnly; SameSite=Lax`.
- **Reseteo:**
  - el token vencido se rechaza y además se borra;
  - una contraseña filtrada se rechaza (`PASSWORD_COMPROMISED`) sin consumir el token;
  - el token es de un solo uso;
  - cierra todas las sesiones, incluida una abierta justo antes;
  - vence en 1 h (3599 s).
- **haveIBeenPwned:**
  - solo se manda `GET /range/<prefijo de 5>` con `Add-Padding`, sin el hash completo, el sufijo ni la contraseña;
  - con el servicio caído o sin respuesta (timeout de 3 s) el registro sigue y se registra un aviso sin la contraseña ni el hash (D-26, RNF-SEG-12).
- **Invitaciones:**
  - `token_hash` = sha256(token) y el token no aparece en la fila;
  - una nueva invitación anula la anterior (404);
  - otro email da 403, sin sesión 401 y reuso 410;
  - una invitación vencida da 410 y no crea la membresía;
  - de dos aceptaciones simultáneas, una da 200 y la otra 410, con una sola membresía;
  - el token se valida contra `^[A-Za-z0-9_-]{43}$`.
- **Subidas:**
  - SVG o HTML con nombre `.png`: 415;
  - JPEG falso: 415;
  - políglota PNG+HTML: sale WebP sin el HTML;
  - JPEG con EXIF: sale WebP de 512×384 sin EXIF, ICC ni XMP;
  - más de 2 MB: 413, también sin `Content-Length` (stream);
  - quedan solo los 2 archivos vigentes.
- **`/media`:** `..`, `%2e%2e`, `%2F`, `%5C`, doble codificación, `%00`, mayúsculas en la extensión y `\` dan todos 404. Un archivo válido sale con `image/webp` y `nosniff`. La clave se valida con una expresión regular (`src/server/storage/index.ts:10-15`).
- **Cron:**
  - sin cabecera, con token malo, sin `Bearer` o con un prefijo del secreto: 401;
  - correcto: 200;
  - GET: 405;
  - comparación con `timingSafeEqual` sobre SHA-256 (`src/app/api/cron/maintenance/route.ts:5-12`);
  - purga de 30 días verificada: una sesión de 31 días queda sin IP ni user-agent y sigue válida (RNF-SEG-13).
- **Base (`beni_app`):** no es superusuario ni tiene `BYPASSRLS`. Tiene solo `SELECT` e `INSERT` en `admin_audit_log`. Recibe error en:
  - `UPDATE`, `DELETE` y `TRUNCATE`;
  - `ALTER ... DISABLE TRIGGER` y `DROP` (must be owner);
  - `SET session_replication_role`;
  - `CREATE` en `public`;
  - `ALTER` de otras tablas;
  - el esquema `drizzle`.

  Todas las tablas son de `beni_owner`.
- **Secretos:** `.env.example` solo trae valores `*_dev_only` y deja vacíos `BETTER_AUTH_SECRET` y `CRON_SECRET`. No hay secretos en los commits del tramo. `.env*` y `.data/` están ignorados. En el `.env.local` del worktree, `CRON_SECRET` y `BETTER_AUTH_SECRET` tienen 44 caracteres (no se copiaron).
- **Cabeceras** en `/`, `/api/auth/*`, `/api/v1/*`, `/api/cron/*` y `/media`: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, CSP `frame-ancestors 'none'` y HSTS. Sin `X-Powered-By`. `/api/*` responde `no-store`. Verificado con curl; falta confirmarlo en un navegador real (lección aprendida, QA).

## Estado de los hallazgos de la etapa 2

| ID | Estado | Evidencia |
|---|---|---|
| SEG-E2-01 (enumeración en el registro) | **Corregido** | runtime 1, 3, 14 y 18. Respuesta idéntica, sin sesión, aviso al dueño real y verificación obligatoria. Tiempos: no concluyente (Info 08). |
| SEG-E2-02 (rate limit) | **Parcial** | Corregido: contador en base, `X-Forwarded-For` ignorado y bloqueo por cuenta (runtime 2, 16 y 17). Sigue abierto el contador compartido sin IP confiable: SEG-E45-01. |
| SEG-E2-03 (rol superusuario y auditoría) | **Corregido** | Evidencia db: `beni_app` sin privilegios de esquema ni `session_replication_role`, y la app conectada como `beni_app`. |
| SEG-E2-04 (cabeceras, parte Backend) | **Corregido en el servidor** | Evidencia de archivos 11-12 (curl). Pendiente: confirmación en navegador real (QA) y CSP completa en la etapa 6 (Frontend + Seguridad). |
| SEG-E2-05 (seed super-admin) | **Corregido** | runtime 21: con un email existente no admin (con espacios y mayúsculas) el seed aborta antes de escribir y `is_super_admin` sigue en `false`. |
| SEG-E2-06 (política de contraseñas) | **Corregido** | Evidencia hibp y runtime 18b: filtrada rechazada, k-anonimato y fail-open con aviso. |
| SEG-E2-11 (escucha en todas las interfaces) | **Corregido** | `package.json`: `dev` y `start` con `-H 127.0.0.1` (evidencia deps). `netstat`: `127.0.0.1:3120 LISTENING`. |
| SEG-E2-12 (mayúsculas en el color) | **Corregido** | runtime 23: `#1D4ED8` se convierte en `#1d4ed8`. Se rechazan `red`, `#fff`, `;color:red` y un salto de línea final. |

## Fuera de alcance / preexistente

- **SEG-E2-08 (Baja, preexistente):** `npm audit` sigue con 4 moderadas por `esbuild` vía `drizzle-kit`, igual con `--omit=dev`; 0 altas y 0 críticas. No aplicar `npm audit fix --force`. No cambia el veredicto.
- **SEG-E2-07 (Baja, despliegue):** `Secure` y `__Secure-` en las cookies y `BETTER_AUTH_URL` por entorno. Atención: `route()` compara `Origin` contra `BETTER_AUTH_URL`, así que en un preview con otra URL todas las mutaciones darían 403.
- **SEG-E2-09, 10, 13 y 14:** sin cambios relevantes. SEG-E2-14 quedó resuelto por RNF-SEG-13 y se verificó la purga.
- **Dependencias nuevas:**
  - `sharp` 0.35.6: Apache-2.0. El binario `@img/sharp-win32-x64` es Apache-2.0 AND LGPL-3.0-or-later (libvips enlazada dinámicamente: para un SaaS sin distribuir binarios, solo hay que conservar los avisos). En Linux (Vercel) el paquete equivalente es `@img/sharp-libvips-linux-x64`; no se verificó.
  - `culori` 4.0.2 y `@date-fns/tz` 1.5.0: MIT.
  - Ninguna tiene scripts de instalación. Todas vienen de `registry.npmjs.org` con `integrity`. Están fijadas con `^` y el lockfile las congela.
- **No se auditaron:** pantallas, pagos, reservas públicas (etapa 6), despliegue en Vercel/Neon, flujo 2FA, adaptadores reales (Resend, Blob) ni comportamiento en un navegador real.

Herramientas:
- No hay `semgrep`, `gitleaks`, `trufflehog` ni `osv-scanner`, y **no se instaló nada**. La revisión estática fue manual y los secretos se buscaron con `git log -p` y patrones.
- Red externa usada:
  - consultas k-anónimas reales a `api.pwnedpasswords.com/range/` (las hace la propia app al registrar o resetear con contraseñas de prueba);
  - `npm audit` contra el registro de npm, pedido de forma explícita en la tarea.

## Próximos pasos recomendados
1. **Antes del despliegue** (Backend + Líder): SEG-E45-01, con una protección al arrancar y una prueba en preview con dos IP.
2. **Backend, en este tramo o el siguiente:** SEG-E45-02 (logger), 03 (`storeIdentifier: "hashed"`) y 04 (largo del nombre), con pruebas.
3. **PO / Frontend:** el mensaje de bloqueo con un enlace para restablecer la contraseña (SEG-E45-05).
4. **QA:** cabeceras y cookies en un navegador real; actualizar el E2E de registro (ya no inicia sesión).
5. **Re-auditoría:** de cada punto cuando el Líder informe la corrección.

## Procesos levantados por Seguridad
- `beni-wt-db-1` (5433) y `beni-wt-db-test-1` (5434): se levantaron con `docker compose up -d --wait`. Se pararon y removieron con `docker compose --profile test stop` + `rm -f`. Los volúmenes `beni-wt_*` se conservaron. `beni-wt-db-test-1` no se usó para pruebas.
- `next start -p 3120 -H 127.0.0.1`: PID 13960 (hijo de 14176), parado con `taskkill /T`. El puerto 3120 quedó libre.
- `.next/` del worktree se regeneró con `npm run build`.
- Datos: 11 usuarios y 2 negocios de prueba borrados por id; 23 emails de prueba y las imágenes de prueba borradas de `.data/`. Los contadores de rate limit se limpiaron (detalle en runtime 22).
- No se tocaron los contenedores `supabase_*` ni el checkout principal.

---

## Re-auditoría (2026-12-26, commits `e9c145d..0d48abf`)

Correcciones de Backend: `ab595b1`, `f8d8047`, `1b6683e`, `151ef11`, `38229c3`, `7907b74` y `0d48abf`. También se revisaron D-36, D-37 y la pregunta K.
Evidencia: `docs/evidencia/etapa-4-5-seg-reaudit.txt` (secciones R1 a R9).
Entorno: `npm run db:migrate` (6 migraciones), `npm run build` y `next start` en 127.0.0.1:3120 con `TRUSTED_IP_HEADER=x-real-ip` (NODE_ENV=production). Las cuentas `seg.r.*` y los negocios `seg-reaud-k` y `k2` se borraron por id.

### Veredicto final (solo sobre el alcance de las etapas 4–5): **Apto con reservas**

Los cinco hallazgos están corregidos y verificados en ejecución, y SEG-E45-09 también. La pregunta K funciona en todas las rutas de escritura del panel y resiste los intentos de evasión.

Las reservas son:
- **SEG-E45-12 (Baja, nuevo):** un dueño suspendido puede dar de alta otro negocio con una prueba nueva de 30 días.
- **Antes de desplegar:** elegir y probar en un preview el encabezado de IP del proveedor (parte residual de SEG-E45-01).

Nada de esto bloquea la integración de las etapas 4–5.

### Estado de los hallazgos

| ID | Estado | Evidencia |
|---|---|---|
| SEG-E45-01 | **Corregido** (el arranque); queda pendiente el despliegue | R1: `next start` con la variable vacía o con espacios sale con `exit=1` y el puerto no queda escuchando. R4: con la variable definida, cada IP tiene su propio contador (con la misma IP da 429 al 6.º intento; con otra IP, 401) y `X-Forwarded-For` sigue ignorado. **Pendiente antes de desplegar**: en local `x-real-ip` lo manda cualquiera (es lo esperado sin proxy); en Vercel hay que fijar en DECISIONES.md el encabezado que el proveedor sobrescribe y probarlo en un preview con dos IP. En serverless, `process.exit(1)` en `register()` deja cada instancia fallando: es fail-closed y aceptable. |
| SEG-E45-02 | **Corregido** | R7: en la carrera de dos registros (`422,200`) el log solo dice `[auth] Failed to create user \| postgres 23505 user_email_unique`. En todo el log hay 0 apariciones de `seg.r.`, nombres, `params`, `detail`, `insert into`, `reset-password` y `Bearer`. Con `onAPIError.throw` los errores esperados siguen con su código: 401, 403 por origen o `callbackURL`, 404 (R3). |
| SEG-E45-03 | **Corregido** | R6: 0 filas con `reset-password:<token>` y 0 filas que contengan el token; el `identifier` tiene 43 caracteres (hash). El reseteo da 200 y el reuso da 400 `INVALID_TOKEN`. |
| SEG-E45-04 | **Corregido** | R2: el registro rechaza con 400 `INVALID_NAME` un nombre vacío, solo espacios, de 81 caracteres, numérico, ausente o de 1.000.000 caracteres, y no crea el usuario. Recorta espacios: 78 caracteres guardados. `update-user` rechaza 81, 1.000.000 y vacío; acepta 80; sin `name` también responde 200. |
| SEG-E45-05 | **Corregido** | R5: 13 fallos sobre V dan 401 ×10 y luego 429 `TOO_MANY_ATTEMPTS`, con **un solo** email "Bloqueamos…" y enlace a `/ingresar/restablecer`. Un email inexistente tiene la misma secuencia de respuestas y no recibe ningún email. El reseteo destraba enseguida (R6). |
| SEG-E45-09 (Info) | **Corregido** | R5: ninguna fila con el SHA-256 simple y una fila con `HMAC(BETTER_AUTH_SECRET, "login-attempt:"+email)`. La migración 0005 vacía `login_attempt`, cuyas filas son transitorias. |
| SEG-E45-06, 07, 08, 10 (Info) | Sin cambios | Siguen informativos. No bloquean. |

### Pregunta K: negocio `suspendida` en solo lectura (R8)

Qué se verificó:
- **Lecturas:** las 7 lecturas del dueño dan 200.
- **Escrituras del dueño:** las 15 mutaciones JSON y las 2 subidas multipart (logo y foto) dan `403 READ_ONLY`.
- **Profesional:** al crear y al borrar su propio bloqueo recibe `READ_ONLY`; sus lecturas dan 200.
- **Sin efectos:** la huella md5 de las filas del negocio y la lista de archivos de `uploads` no cambiaron.

Intentos de evasión, todos sin efecto:
- `X-HTTP-Method-Override: GET`, `X-Method-Override: GET`, `X-HTTP-Method: GET`, `?_method=GET` y `PATCH` con override `HEAD`: `403 READ_ONLY`. Next no interpreta esos encabezados y `requireMembership` decide por `request.method`.
- `HEAD`: Next lo resuelve con el handler `GET`, que solo lee (200); en rutas sin `GET` da 405.
- `OPTIONS`: 204 automático de Next, sin pasar por los handlers.
- Métodos en minúsculas (`patch`, `delete`) o no estándar (`PROPFIND`): el servidor responde 400 antes de llegar a la ruta. Control: `PATCH` en mayúsculas da `READ_ONLY`.
- `findMembership` hace `leftJoin` con `subscription`, que tiene `business_id` único. Un negocio sin fila de suscripción no se trataría como suspendido; hoy no se pueden crear negocios así: el alta y el seed crean la suscripción.

**Opinión sobre los dos casos que se dejaron abiertos a propósito:**
1. **`POST /panel/business/brand/preview` suspendido**: **riesgo nulo, aceptable.** Solo calcula: la marca guardada no cambió (R8). Exige rol de dueño y `Origin` propio, y el JSON está limitado a 64 KB.
2. **`POST /invitations/{token}/accept` suspendido**: **riesgo bajo, aceptable** (C aceptó y quedó como profesional en solo lectura: su intento de escribir dio `READ_ONLY`).
   - **Por qué es aceptable:** el dueño no puede crear invitaciones mientras está suspendido (`READ_ONLY`), así que la aceptación solo completa algo que autorizó antes de la suspensión. Lo que gana el invitado es ver la agenda que el dueño ya decidió compartir.
   - **Recomendación para la etapa 9:** que la acción de suspender anule las invitaciones pendientes del negocio (Backend). Sirve sobre todo cuando se suspende por abuso.

### SEG-E45-12 — Un dueño con el negocio suspendido puede abrir otro negocio con una prueba nueva
- **Severidad**: Baja. Hoy no hay pagos y la suspensión es manual (etapa 9). Pero si se suspende por falta de pago o por abuso, alcanza con crear otro negocio para seguir recibiendo reservas.
- **Estado**: Confirmado (R8: `dueño suspendido crea OTRO negocio: 201`, con la suscripción nueva en `prueba` y `trial_ends_at` a 30 días). D-35 lo limita a 3 negocios cada 24 h.
- **Ubicación**: `src/app/api/v1/panel/business/route.ts:8-28`. `POST` usa `requireSession`, no `requireMembership`, así que la regla de solo lectura no lo alcanza.
- **Recomendación**: es una decisión de producto (Director/PO) que implementa Backend. Propuesta: si el usuario es dueño de algún negocio `suspendida`, el alta responde `403 READ_ONLY`, o se crea sin días de prueba. Agregar una prueba.
- **Referencia**: OWASP API6:2023 (acceso sin restricciones a flujos de negocio sensibles); CWE-840.

### SEG-E45-13 (Info) — El aviso de bloqueo también consume la cuota de emails
- Cada bloqueo manda un email (uno por bloqueo de 15 min y por cuenta). A eso se suman los reseteos (3 cada 15 min por IP) y los avisos de "ya tenés cuenta" (3 por minuto por IP).
- Una sola IP puede generar del orden de cientos de emails por día. Con Resend Free (100 por día, `docs/STACK.md`) eso puede agotar el envío de verificaciones y reseteos de todos.
- Recomendación (Backend, antes de conectar Resend): un tope diario de emails por destinatario y uno global, con alerta.

### Procesos de la re-auditoría
- `beni-wt-db-1` (5433): levantado, `db:migrate`, después `docker compose stop` + `rm`. El volumen se conserva.
- `next start` en 3120: PID 7336 (hijo de 13688), parado. Los arranques de prueba en 3121 salieron solos con exit 1.
- `.next/` regenerado por el build.
- Datos y archivos de prueba borrados por id; detalle en R9. Solo se borraron filas de `rate_limit` con las IP de prueba: no se vació ninguna tabla.
- No se tocaron `supabase_*` ni el checkout principal.
