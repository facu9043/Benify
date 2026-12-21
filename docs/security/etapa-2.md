# BENi — Auditoría de Seguridad, etapa 2 (base del proyecto)

Fecha: 2026-12-21. Auditor: agente de Seguridad. Rama: `etapa-2/base` (commits `04aa384..8d2fa79`, base `8b0c68d`).
Entorno: solo local. `next start --port 3120` (NODE_ENV=production) con `BETTER_AUTH_URL=http://localhost:3120`, Postgres 16 en Docker `127.0.0.1:5433`. Solo cuentas de prueba `seg.pruebaN@example.com`, borradas al final por id.

## Veredicto (solo sobre el alcance de la etapa 2): **Apto con reservas**

No hay hallazgos críticos ni altos. La base cumple con lo que promete: las FK compuestas evitan mezclar negocios, el anti-solapamiento funciona, el cliente no puede asignarse `isSuperAdmin` ni `activeBusinessId`, la comprobación de origen (CSRF) funciona, las contraseñas se guardan con hash, no hay secretos en el historial y los puertos de Docker solo escuchan en 127.0.0.1.

Las reservas son 4 hallazgos de severidad Media. Ninguno bloquea la etapa 2, pero **los cuatro tienen que estar corregidos antes de cualquier despliegue con usuarios reales**: enumeración de cuentas en el registro, rate limit débil, rol de base superusuario que puede saltear el trigger de auditoría, y cabeceras de seguridad ausentes.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 4 | SEG-E2-01, 02, 03, 04 |
| Baja | 4 | SEG-E2-05, 06, 07, 08 |
| Informativa | 6 | SEG-E2-09 a 14 |

Evidencia (versionada):
- `docs/evidencia/etapa-2-seg-runtime.txt`: cabeceras, registro, sesión, enumeración, rate limit, CSRF y limpieza.
- `docs/evidencia/etapa-2-seg-db.txt`: rol de la base, trigger de auditoría, FK compuestas y CHECKs.
- `docs/evidencia/etapa-2-seg-npm-audit.txt`: `npm audit --omit=dev` y completo.
- `docs/evidencia/etapa-2-seg-brand.txt`: `brandStyle` frente a cargas de inyección CSS y render de React.

## Modelo de amenazas breve (alcance etapa 2)

- **Activos**: cuentas (dueño, profesional, super-admin), flag `is_super_admin`, negocio activo de la sesión, datos de clientes finales (teléfono, email), registro de auditoría, secreto de Better Auth y credenciales de base.
- **Superficies que existen hoy**: `/api/auth/*` de Better Auth (registro, login, sesión, update-user, 2FA), la página `/`, la base y los scripts `seed`/`migrate`.
- **Qué podría salir mal**: escalar a super-admin desde el cliente, elegir un negocio ajeno como activo, mezclar datos de negocios por FK, dobles reservas, borrar o alterar la auditoría, enumerar cuentas, fuerza bruta en el login, inyección CSS desde el color de marca, y secretos o dependencias vulnerables.

## Hallazgos

### SEG-E2-01 — El registro revela si un email ya tiene cuenta
- **Severidad**: Media. El impacto es moderado: sirve para phishing dirigido y relleno de credenciales. La explotación es trivial (una petición) e incumple la decisión 31, RNF-SEG-11 y HU-NEG.
- **Estado**: Confirmado.
- **Ubicación**: `src/server/auth.ts:11` (`emailAndPassword` sin `requireEmailVerification` ni `autoSignIn: false`). Endpoint `POST /api/auth/sign-up/email`.
- **Descripción**: con un email ya registrado, la respuesta es `422 {"code":"USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"}`. Con uno nuevo, `200` más una sesión iniciada. El login sí usa un mensaje genérico (`INVALID_EMAIL_OR_PASSWORD` en los dos casos). Además, el registro abre sesión enseguida y no verifica el email (decisión 7: el dueño verifica su email antes de publicar).
- **Reproducción**: evidencia runtime, puntos 9 y 10.
- **Recomendación** (Backend, etapa 4): Better Auth 1.7.31 ya devuelve una respuesta genérica (200 con `token: null`, después de hashear la contraseña para igualar tiempos) cuando `requireEmailVerification: true` o `autoSignIn: false` (`node_modules/better-auth/dist/api/routes/sign-up.mjs:155-210`). Activar `requireEmailVerification: true` con `emailVerification.sendVerificationEmail` (Resend, D-08) y usar `onExistingUserSignUp` para avisar por email al dueño real. Agregar una prueba E2E que compare las dos respuestas.
- **Referencia**: OWASP ASVS V2.2 / API Security Top 10 API2; CWE-204.

### SEG-E2-02 — El rate limit por defecto no alcanza para producción
- **Severidad**: Media. Facilita la fuerza bruta (RNF-SEG-05, HU-MT-02) y además permite bloquear el login de otras personas.
- **Estado**: Confirmado en local (los puntos 2 y 3). El comportamiento en Vercel es **Potencial**: verificarlo en preview.
- **Ubicación**: `src/server/auth.ts:8-32` (sin bloque `rateLimit` ni `advanced.ipAddress`). Valores por defecto en `node_modules/better-auth/dist/context/create-context.mjs:171-177`, `api/rate-limiter/index.mjs:236-318` y `@better-auth/core/dist/utils/ip.mjs:188-233`.
- **Descripción**:
  1. Solo se activa con NODE_ENV=production y guarda los contadores **en memoria**. En Vercel cada instancia lleva su propio contador y se pierde con cada arranque en frío. El límite real es incierto.
  2. La IP sale de `X-Forwarded-For` tal como la manda el cliente. En local, rotando ese encabezado se hicieron 10 intentos de login fallidos seguidos sin ningún 429 (punto 13). Con IP fija aparece 429 al 4.º intento (punto 12).
  3. Sin IP confiable, todas las peticiones caen en **un solo contador compartido** por ruta: un atacante con 3 intentos cada 10 s bloquea el login de todos. Se reprodujo: otro usuario con la contraseña correcta recibió 429 (punto 14).
  4. No hay bloqueo por cuenta ("N intentos fallidos" de HU-MT-02).
- **Reproducción**: evidencia runtime, puntos 12 a 14.
- **Recomendación** (Backend, etapa 4):
  - Usar `rateLimit.storage: "database"` o `secondaryStorage` compartido, y fijar `enabled: true` en forma explícita.
  - Configurar `advanced.ipAddress.ipAddressHeaders` con el encabezado que el proveedor de hosting garantiza y no se puede falsificar. Verificar el nombre exacto en la documentación de Vercel y probarlo en preview.
  - Sumar un límite por cuenta o email en `customRules` o en un hook, con valores definidos por Seguridad. Propuesta: 5 fallos en 15 min por cuenta, 20 por IP.
  - Agregar pruebas que confirmen que no se puede saltear con `X-Forwarded-For`.
- **Referencia**: OWASP API4 (consumo de recursos sin límite), ASVS V2.2.1; CWE-307, CWE-348.

### SEG-E2-03 — La app se conecta con un rol superusuario y dueño de las tablas: el trigger de solo inserción de `admin_audit_log` se puede saltear
- **Severidad**: Media. Hoy es local, pero si en producción se repite el esquema "un solo rol dueño", una inyección SQL o un error en el código podría borrar o alterar la auditoría que pidió el Director (D-16, RNF-SEG-09).
- **Estado**: Confirmado (local, todo dentro de `BEGIN … ROLLBACK`).
- **Ubicación**: `docker-compose.yml:7-9` y `.env.example:7` (`beni` es `POSTGRES_USER`, o sea superusuario). `drizzle/0001_restricciones_sql.sql:15-30` (trigger). `src/server/db/client.ts:12` (la app usa `DATABASE_URL`, el mismo rol que migra).
- **Descripción**: el rol `beni` tiene `rolsuper=t` y `rolbypassrls=t` y es dueño de todas las tablas. Con ese rol, `UPDATE`/`DELETE` normales quedan rechazados por el trigger (correcto), pero:
  - `SET LOCAL session_replication_role = replica` permite el `UPDATE`;
  - `ALTER TABLE admin_audit_log DISABLE TRIGGER …` permite el `DELETE`.

  El modelo de datos ya anticipa "roles separados" (`docs/api/modelo-de-datos.md:167`), pero no está implementado. En Neon, el rol por defecto no es superusuario, pero sí es dueño de las tablas, así que la segunda forma igual funcionaría.
- **Reproducción**: evidencia db, puntos 1 y 2. Efecto secundario: se consumió el valor 1 de la secuencia `admin_audit_log_id_seq`; no quedan filas.
- **Recomendación** (Backend con el Líder; decisión técnica en DECISIONES.md; antes del primer despliegue):
  - Separar dos roles: `beni_migrator`, dueño del esquema y usado solo por `db:migrate`, y `beni_app`, sin ownership, con `SELECT/INSERT/UPDATE/DELETE` sobre las tablas de negocio y **solo `SELECT, INSERT`** sobre `admin_audit_log` (`REVOKE UPDATE, DELETE, TRUNCATE`).
  - Mantener el trigger como segunda barrera.
  - Agregar una prueba en `tests/db` que conecte como `beni_app` y verifique que `ALTER TABLE` y `session_replication_role` fallan.
- **Referencia**: OWASP A01/A05, ASVS V7.3 (protección de logs); CWE-250, CWE-284.

### SEG-E2-04 — Faltan las cabeceras de seguridad HTTP (línea base)
- **Severidad**: Media antes de producción, porque el login y el panel podrían cargarse dentro de un iframe (clickjacking) y no hay CSP. En local no tiene impacto.
- **Estado**: Confirmado (evidencia runtime, puntos 1 a 3).
- **Ubicación**: `next.config.ts` (sin `headers()` ni `poweredByHeader: false`).
- **Descripción**: en `/` y `/api/auth/*` no aparecen `Content-Security-Policy` (ni `frame-ancestors`), `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` ni `Strict-Transport-Security`. Sí aparece `X-Powered-By: Next.js`. Lo que está bien: `/api/auth/get-session` responde con `cache-control: no-store`, y el preflight CORS con origen ajeno no devuelve `Access-Control-Allow-*`.
- **Recomendación** (Frontend con Backend, etapa 3 o 4; verificar en navegador real con E2E):
  - `poweredByHeader: false`.
  - `headers()` con `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` o `frame-ancestors 'none'`, un `Permissions-Policy` mínimo y CSP. Con Next 16 y RSC hace falta nonce o `'strict-dynamic'`: diseñarlo y probarlo.
  - HSTS en producción, revisando si Vercel ya lo agrega en el dominio final.
- **Referencia**: OWASP A05, ASVS V14.4; CWE-1021, CWE-693.

### SEG-E2-05 — El seed convierte en super-admin a cualquier cuenta existente con `SEED_ADMIN_EMAIL`
- **Severidad**: Baja. Hace falta correr el seed contra una base donde un tercero ya registró ese email, pero si pasa, el resultado es una toma completa del panel de administración.
- **Estado**: Confirmado por lectura de código. No se ejecutó para no alterar la cuenta existente de la base local.
- **Ubicación**: `scripts/seed.ts:146-160`. Si el email ya existe, no crea la cuenta pero igual hace `UPDATE user SET is_super_admin = true WHERE email = …`, sin comprobar la contraseña ni que el email esté verificado.
- **Descripción**: como el registro está abierto y no verifica email (SEG-E2-01), alguien puede registrar antes el email del Director. Si después se corre el seed contra esa base (por ejemplo, una preview compartida), esa cuenta queda como super-admin. El seed no tiene contraseñas fijas en el código (correcto).
- **Recomendación** (Backend, etapa 4 o antes del primer entorno compartido): si el usuario ya existe y no es admin, abortar con error. Crear el super-admin con un script aparte que exija `--confirm` y nunca se ejecute en producción sin autorización del Director. Documentar que el seed de demo es solo para local.
- **Referencia**: OWASP A04 (diseño inseguro); CWE-269.

### SEG-E2-06 — La política de contraseñas solo exige largo
- **Severidad**: Baja.
- **Estado**: Confirmado (evidencia runtime, punto 11: rechaza 9 caracteres y acepta `0123456789`).
- **Ubicación**: `src/server/auth.ts:11`.
- **Recomendación** (Backend, etapa 4): agregar el plugin `haveIBeenPwned` de Better Auth (existe en `node_modules/better-auth/dist/plugins/haveibeenpwned`). Consulta un servicio externo con k-anonimato; el Director tiene que aprobar esa dependencia externa. Mostrar un indicador de fortaleza en el formulario (Frontend).
- **Referencia**: ASVS V2.1.7; CWE-521.

### SEG-E2-07 — El tamaño del token de sesión y la configuración de cookies en producción no están verificados
- **Severidad**: Baja.
- **Estado**: Potencial (no se puede reproducir sin HTTPS).
- **Ubicación**: `.env.example:10` (`BETTER_AUTH_URL=http://localhost:3100`).
- **Descripción**: en local la cookie sale `HttpOnly; SameSite=Lax; Max-Age=604800` sin `Secure` (esperado en http, punto 4). Better Auth agrega `Secure` y el prefijo `__Secure-` cuando la base URL es https. Pero en las previews de Vercel cada rama tiene otra URL: si `BETTER_AUTH_URL` no coincide, fallan los orígenes; si falta, Better Auth toma el origen de la petición (`create-context.mjs:65`). La sesión dura 7 días, también para el super-admin.
- **Recomendación** (Backend, etapa de despliegue):
  - Fijar `BETTER_AUTH_URL` https por entorno, o usar `baseURL` dinámico con `allowedHosts`.
  - Comprobar `Secure` y `__Secure-` en preview con un navegador real.
  - Evaluar una sesión más corta y `freshAge` para el super-admin.
- **Referencia**: ASVS V3.4; CWE-614.

### SEG-E2-08 — `esbuild` vulnerable (GHSA-67mh-4wv8-2f99) a través de `drizzle-kit`
- **Severidad**: Baja. Afecta solo al servidor de desarrollo de esbuild (`serve`), que drizzle-kit no levanta. No llega al bundle de la app.
- **Estado**: Confirmado (evidencia npm-audit: 4 moderadas, 0 altas o críticas, igual con `--omit=dev`).
- **Descripción**: aparece aun con `--omit=dev` porque `better-auth` declara `drizzle-kit` como peerDependency opcional (`better-auth/package.json`). El "fix" que sugiere npm baja drizzle-kit a 0.18.1 (rompe compatibilidad): **no aplicarlo**. Lockfile v3: 597 paquetes, todos desde `registry.npmjs.org` y con `integrity`. Scripts de instalación: solo `esbuild` (3 copias) y `fsevents` (opcional, macOS).
- **Recomendación** (Backend, mantenimiento): seguir las versiones de `drizzle-kit` que eliminen `@esbuild-kit/*`, y correr `npm audit` en CI.
- **Referencia**: OWASP A06; CWE-1395.

### SEG-E2-09 (Info) — `session.active_business_id` no queda atado a una membresía en la base
- Confirmado: la base acepta un negocio sin membresía (evidencia db, punto 3). Es lo previsto en el diseño (`modelo-de-datos.md:26`). Por API no se puede asignar (`FIELD_NOT_ALLOWED`, punto 7).
- Recomendación (Backend, etapa 4): validar la membresía en cada request en la capa de repositorio (D-05) e incluir el caso en la batería de IDOR (HU-MT-01).

### SEG-E2-10 (Info) — Tokens de sesión en texto plano en la tabla `session`
- Confirmado (evidencia runtime, punto 5). La cookie va firmada con HMAC usando `BETTER_AUTH_SECRET` (`api/routes/session.mjs:42`), así que con solo leer la base no se puede armar una cookie válida: hacen falta la base y el secreto. Sign-up y get-session devuelven `token` en el JSON; sin el plugin `bearer` ese valor solo no sirve para autenticarse.
- Recomendación: no agregar el plugin `bearer` sin una nueva revisión de Seguridad, y no registrar respuestas de `/api/auth` en logs.

### SEG-E2-11 (Info) — `next start` / `next dev` escuchan en todas las interfaces
- Confirmado (`0.0.0.0:3120`, punto 18). En la red local, otros equipos pueden llegar a la app de desarrollo.
- Recomendación (Backend/Líder): `-H 127.0.0.1` en los scripts `dev` y `start` locales.

### SEG-E2-12 (Info) — Color de marca: sin inyección CSS
- Confirmado (`docs/evidencia/etapa-2-seg-brand.txt`): `brandStyle` (`src/ui/brand.ts:15-35`) devuelve `{}` ante `;`, `}`, `</style>`, saltos de línea, espacios, `var()`, `expression()`, NUL y valores que no son string. La base tiene CHECK `^#[0-9a-f]{6}$` en los tres campos (punto 3 de la evidencia db). El control muestra que React escapa el HTML pero dejaría pasar declaraciones CSS extra si el valor no se validara, así que la validación hace falta y está bien hecha.
- Detalle para Backend (etapa 4): la base rechaza mayúsculas (`#FFFFFF` falla el CHECK). Normalizar a minúsculas antes de guardar para no responder 500.

### SEG-E2-13 (Info) — Lo positivo, verificado
- `isSuperAdmin` y `activeBusinessId` no se pueden asignar desde el cliente. En sign-up se ignoran (la base queda en `false` y `NULL`, puntos 4 y 5); en `update-user` y `update-session` dan `400 FIELD_NOT_ALLOWED` (puntos 6 y 7). Tampoco se pudo forzar `emailVerified` ni `twoFactorEnabled`.
- CSRF: un `Origin` ajeno da 403 `INVALID_ORIGIN`, la falta de `Origin` con cookie da 403 `MISSING_OR_NULL_ORIGIN`, y un formulario `x-www-form-urlencoded` da 415 (punto 15).
- Contraseñas con scrypt (`salt:hash`, 161 caracteres, punto 5). Mínimo de 10 caracteres efectivo. Login con mensaje genérico.
- 2FA: el secreto TOTP y los códigos de respaldo se cifran por defecto (`plugins/two-factor/index.mjs:61,188`); rate limit de 3 cada 10 s en `/two-factor/*`. Falta exigir 2FA al super-admin en las rutas `/admin` (etapa 4).
- Integridad multi-tenant: las FK compuestas rechazan un turno con cliente, profesional o servicio de otro negocio, y una membresía con profesional ajeno. CHECK de `manage_token.token_hash` de 32 bytes (solo hash, D-11). Las 15 pruebas de `tests/db` cubren anti-solapamiento (incluidas 20 inserciones concurrentes), buffer, cancelación y trigger.
- Secretos:
  - `git log -p --all` (24 commits) sin claves privadas, tokens de proveedores ni `.env.local`.
  - `.env.local` ignorado (`.gitignore:34`).
  - `.env.example` solo trae la contraseña de dev `beni_dev_only` y deja `BETTER_AUTH_SECRET` vacío.
  - `BETTER_AUTH_SECRET` local de 44 caracteres; Better Auth rechaza el secreto por defecto en producción.
- Docker: `127.0.0.1:5433` y `127.0.0.1:5434` (`docker port`: `127.0.0.1:5433`).
- `tests/db/global-setup.ts` solo borra bases cuyo nombre contiene `test`. No verifica el host: no apuntar `TEST_DATABASE_URL` a un servidor remoto.

### SEG-E2-14 (Info) — Datos personales en las sesiones
- La tabla `session` guarda la IP y el user-agent (en local quedó `0000:…` porque no hay una IP confiable). Son datos personales (Ley 25.326, §4.2): definir cuánto se conservan las sesiones vencidas y si hace falta guardar la IP (Director/PO, etapa 4).

## Fuera de alcance / preexistente

Sin hallazgos preexistentes: en la rama anterior (`8b0c68d`) solo había documentación. No se auditaron (no existen todavía):
- endpoints `/api/v1/*` e IDOR por endpoint;
- pantallas;
- subida de archivos;
- emails y cron;
- despliegue en Vercel o Neon;
- `btree_gist` en Neon;
- HSTS y TLS reales;
- E2E en navegador: no hay pantallas que usen cookies todavía. Las pruebas de origen y cookie se hicieron con curl y las cabeceras de navegador quedan para QA y la etapa 3/4, según la lección aprendida.

Herramientas: no hay `gitleaks`, `trufflehog`, `semgrep` ni `osv-scanner` instalados y **no se instaló nada**. Los secretos se buscaron con `git log -p` y patrones; el análisis estático fue manual.

## Próximos pasos recomendados
1. Etapa 4 (Backend): SEG-E2-01, 02, 05 y 06, con pruebas automáticas.
2. Antes del primer despliegue (Backend + Líder): SEG-E2-03 (roles separados) y SEG-E2-07 (URL y cookies por entorno).
3. Etapa 3/4 (Frontend + Backend): SEG-E2-04 (cabeceras y CSP), verificadas con E2E en navegador real.
4. Re-auditoría de cada punto cuando el Líder informe la corrección.

## Procesos levantados por Seguridad
- `beni-db-1` (127.0.0.1:5433, volumen `beni_pgdata` conservado): levantado con `npm run db:up`, parado y removido con `docker compose stop db` + `docker compose rm -f db`. No se usó `npm run db:down` (`docker compose down`) para no arriesgar tocar `beni-db-test-1`, que no es de Seguridad (no se verificó si lo afecta).
- `next start --port 3120`, PID 16712: parado con `taskkill /PID 16712 /T /F`; puerto libre.
- Cuentas de prueba: 3 creadas y borradas por id (punto 17); queda el único usuario que existía antes.
