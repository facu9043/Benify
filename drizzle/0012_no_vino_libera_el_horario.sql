-- D-66 ajustada (BE-1): "No vino" libera el horario. El conjunto nuevo es un subconjunto del de 0011,
-- así que la restricción no puede fallar por datos existentes y no se modifica ninguna fila.
ALTER TABLE "appointment" DROP CONSTRAINT "appointment_no_overlap";
--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_no_overlap"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    tstzrange("starts_at", "occupied_until", '[)') WITH &&
  ) WHERE ("status" IN ('confirmado', 'asistio'));
