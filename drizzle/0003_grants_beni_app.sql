-- SEG-E2-03: la app se conecta como beni_app, que no es duenio de nada. Los roles los crea
-- docker/initdb (o la consola del proveedor); esta migracion corre como beni_owner.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'beni_app') THEN
    RAISE EXCEPTION 'Falta el rol beni_app (ver docker/initdb/10-roles.sh)';
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO beni_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO beni_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO beni_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO beni_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO beni_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "admin_audit_log" FROM beni_app;
