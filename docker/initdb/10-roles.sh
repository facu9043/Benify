#!/bin/bash
# Roles de base (SEG-E2-03). Corre solo al crear un volumen nuevo; es idempotente, asi que
# sobre un volumen existente se puede reejecutar con:
#   docker compose exec db bash /docker-entrypoint-initdb.d/10-roles.sh
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" \
  -v owner_pw="${BENI_OWNER_PASSWORD:-beni_owner_dev_only}" \
  -v app_pw="${BENI_APP_PASSWORD:-beni_app_dev_only}" <<'SQL'
SELECT format('CREATE ROLE beni_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'owner_pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'beni_owner') \gexec
SELECT format('CREATE ROLE beni_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'app_pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'beni_app') \gexec

ALTER DATABASE :"db" OWNER TO beni_owner;

-- Volumenes creados antes de separar los roles: pasar los objetos existentes a beni_owner.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT nspname FROM pg_namespace WHERE nspname = 'drizzle' LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO beni_owner', r.nspname);
  END LOOP;
  FOR r IN
    SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r', 'p')
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I OWNER TO beni_owner', r.nspname, r.relname);
  END LOOP;
  FOR r IN
    SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typtype = 'e'
  LOOP
    EXECUTE format('ALTER TYPE public.%I OWNER TO beni_owner', r.typname);
  END LOOP;
  FOR r IN SELECT proname FROM pg_proc WHERE proname = 'admin_audit_log_reject_change' LOOP
    EXECUTE format('ALTER FUNCTION public.%I() OWNER TO beni_owner', r.proname);
  END LOOP;
END
$$;
SQL
