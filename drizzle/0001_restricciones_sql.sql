CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_no_overlap"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    tstzrange("starts_at", "occupied_until", '[)') WITH &&
  ) WHERE ("status" = 'confirmado');
--> statement-breakpoint
ALTER TABLE "weekly_schedule" ADD CONSTRAINT "weekly_schedule_no_overlap"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    "weekday" WITH =,
    tsrange(('2000-01-01'::date + "start_time"), ('2000-01-01'::date + "end_time"), '[)') WITH &&
  );
--> statement-breakpoint
CREATE FUNCTION "admin_audit_log_reject_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log es de solo insercion (% rechazado)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "admin_audit_log_no_update_delete"
  BEFORE UPDATE OR DELETE ON "admin_audit_log"
  FOR EACH ROW EXECUTE FUNCTION "admin_audit_log_reject_change"();
--> statement-breakpoint
CREATE TRIGGER "admin_audit_log_no_truncate"
  BEFORE TRUNCATE ON "admin_audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION "admin_audit_log_reject_change"();
