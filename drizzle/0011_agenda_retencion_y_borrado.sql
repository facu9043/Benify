ALTER TABLE "client" ALTER COLUMN "phone_e164" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "client" ALTER COLUMN "phone_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "client" ADD COLUMN "anonymized_by" text;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_cancelled_by_values" CHECK ("appointment"."cancelled_by" IS NULL OR "appointment"."cancelled_by" IN ('cliente', 'negocio'));--> statement-breakpoint
ALTER TABLE "appointment_change" ADD CONSTRAINT "appointment_change_changed_by_values" CHECK ("appointment_change"."changed_by" IN ('cliente', 'negocio'));--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_phone_required" CHECK ("client"."anonymized_at" IS NOT NULL OR "client"."phone_e164" IS NOT NULL);--> statement-breakpoint
-- DIR-07: las filas anteriores no tenían fecha de alta; se toma la de su envío o programación.
UPDATE "notification" SET "created_at" = LEAST("scheduled_for", COALESCE("sent_at", "scheduled_for"), now());
--> statement-breakpoint
-- D-66: "Vino" y "No vino" siguen ocupando su horario. Si ya hay turnos encimados se corta acá, sin
-- cambiar nada.
DO $$
DECLARE
  encimados text;
BEGIN
  SELECT string_agg(format('%s y %s', a.id, b.id), '; ') INTO encimados
  FROM appointment a
  JOIN appointment b ON b.professional_id = a.professional_id AND a.id < b.id
    AND tstzrange(a.starts_at, a.occupied_until, '[)') && tstzrange(b.starts_at, b.occupied_until, '[)')
  WHERE a.status IN ('confirmado', 'asistio', 'no_vino') AND b.status IN ('confirmado', 'asistio', 'no_vino');
  IF encimados IS NOT NULL THEN
    RAISE EXCEPTION 'Hay turnos encimados que impiden migrar. Resolvelos a mano y volvé a migrar. No se borró nada. %', encimados;
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "appointment" DROP CONSTRAINT "appointment_no_overlap";
--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_no_overlap"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    tstzrange("starts_at", "occupied_until", '[)') WITH &&
  ) WHERE ("status" IN ('confirmado', 'asistio', 'no_vino'));
