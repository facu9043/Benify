# BENi

SaaS de turnos para negocios (barberias, unas, pestanas, etc.). Documentacion de producto y contratos en `docs/` (empezar por `docs/STACK.md` y `docs/api/`).

## Requisitos

- Node.js 24 (`.nvmrc`) y npm 11
- Docker (Docker Desktop en Windows/Mac)

## Levantar en local

1. Instalar dependencias: `npm ci`
2. Crear la configuracion local: copiar `.env.example` a `.env.local` y completar `BETTER_AUTH_SECRET`
   (generar con `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
   `.env.local` esta ignorado por git; nunca se versionan secretos.
3. Levantar Postgres 16 (puerto 5433): `npm run db:up`
4. Aplicar migraciones: `npm run db:migrate` (usa `DATABASE_URL_OWNER`)
5. Cargar datos de demo (negocios `demo-barberia`, `demo-unas` y `demo-pestanas`, datos ficticios; atienden de lunes a sabado, así que siempre hay turnos en los próximos 14 días): `npm run db:seed`
   - El seed no crea cuentas. El super-admin se crea con `npm run admin:crear` (interactivo; uno solo). El registro está cerrado: las demás cuentas entran por invitación.
6. Arrancar la app: `npm run dev` y abrir http://127.0.0.1:3100 (no `localhost`: tiene que coincidir con `BETTER_AUTH_URL`)
7. Apagar la base: `npm run db:down` (conserva los datos en el volumen `beni_pgdata`)

## Roles de base

La app se conecta como `beni_app` (solo datos) y las migraciones como `beni_owner`. Los crea `docker/initdb/10-roles.sh` al crear el volumen.
Si el volumen es anterior a esta separacion, una sola vez (no borra datos): actualizar `.env.local` segun `.env.example` y correr
`docker compose up -d --wait db` y despues `docker compose exec db bash /docker-entrypoint-initdb.d/10-roles.sh`; luego `npm run db:migrate`.
(En Git Bash, anteponer `MSYS_NO_PATHCONV=1`.) Una base nueva creada a mano necesita `OWNER beni_owner`.

## Arranque en modo produccion

Con `NODE_ENV=production` (incluido `npm run build && npm start` en local y las pruebas E2E) la app no arranca sin `TRUSTED_IP_HEADER`.
En local alcanza con `TRUSTED_IP_HEADER=x-real-ip` en `.env.local`. `npm run build` no lo necesita.

## Emails, imagenes y mantenimiento en local

- Los emails (verificacion, reseteo, invitaciones) quedan en `.data/outbox/`, un JSON por mensaje. `npm run ultimo-link` imprime el link del email mas reciente; con `npm run ultimo-link -- amigo@example.com`, el del ultimo email a esa direccion.
- Las imagenes subidas quedan en `.data/uploads/` y se sirven por `/media/`.
- Purga de IP y user-agent: `POST /api/cron/maintenance` con `Authorization: Bearer $CRON_SECRET`.

En un worktree, crear un archivo `.env` con `COMPOSE_PROJECT_NAME=beni-wt` para no compartir contenedores ni volumenes.

Para que dos worktrees levanten cada uno su base a la vez, sumar en ese `.env` puertos libres:

```
COMPOSE_PROJECT_NAME=beni-otro
DB_PORT=5435
DB_TEST_PORT=5436
```

Sin definirlos son 5433 (dev) y 5434 (test). Docker Compose los lee de `.env` o del shell, no de `.env.local`: hay que poner el mismo puerto en `DATABASE_URL`, `DATABASE_URL_OWNER` y `TEST_DATABASE_URL` de `.env.local`. Las pruebas E2E usan `E2E_DATABASE_URL` (por defecto, el puerto 5433).

## Scripts

| Comando | Para que |
|---|---|
| `npm run dev` / `build` / `start` | App Next.js (puerto 3100) |
| `npm run lint` / `typecheck` | ESLint / TypeScript estricto |
| `npm test` | Pruebas unitarias (sin base) |
| `npm run db:test:up` y `npm run test:db` | Pruebas de integracion contra Postgres en 5434 (recrea la base `beni_test` en cada corrida) |
| `npm run db:generate` | Generar migracion desde `src/server/db/schema/` |
| `npm run db:migrate` / `db:seed` | Aplicar migraciones / cargar demo |
| `npm run ultimo-link -- [email]` | Link del email mas reciente de la bandeja local |
| `npm run db:up` / `db:down` | Postgres local en Docker |

## Base de datos

- Esquema en `src/server/db/schema/*.ts`; migraciones en `drizzle/` (versionadas).
- `drizzle/0001_restricciones_sql.sql` es SQL propio: `btree_gist`, `appointment_no_overlap`, `weekly_schedule_no_overlap` y el trigger de solo insercion de `admin_audit_log`.
- Tablas de autenticacion generadas con la CLI oficial: `npx auth@latest generate --config src/server/auth.ts --output src/server/db/schema/auth.ts -y` (con las variables de `.env.local` cargadas). Al regenerar hay que reaplicar los ajustes manuales: columnas `timestamptz` y `session.active_business_id` como `uuid` con FK a `business`.
