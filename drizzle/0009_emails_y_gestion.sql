ALTER TYPE "public"."notification_kind" ADD VALUE 'aviso_negocio_reprogramacion';--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "professional_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "appointment_change_id" uuid;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "appointment_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_appointment_change_fk" FOREIGN KEY ("business_id","appointment_change_id") REFERENCES "public"."appointment_change"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_pending_next_attempt_idx" ON "notification" USING btree ("next_attempt_at") WHERE "notification"."status" = 'pendiente';
--> statement-breakpoint
-- Lo que ya estaba pendiente lo toma la cola en su hora prevista.
UPDATE "notification" SET "next_attempt_at" = "scheduled_for" WHERE "status" = 'pendiente';
