-- D-47 / CL-12: cada turno guarda el nombre y el email con los que se reservó.
ALTER TABLE "appointment" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "client_email" text;--> statement-breakpoint
-- Los turnos anteriores toman los datos actuales de su ficha (es lo único que se conserva de ellos).
UPDATE "appointment" AS a SET "client_name" = c."name", "client_email" = c."email"
  FROM "client" AS c WHERE c."business_id" = a."business_id" AND c."id" = a."client_id";--> statement-breakpoint
ALTER TABLE "appointment" ALTER COLUMN "client_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_client_name_len" CHECK (char_length("appointment"."client_name") BETWEEN 1 AND 80);
