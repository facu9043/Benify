-- DIR-16 / D-79. Migración nueva (no se edita la 0013: Drizzle no vuelve a correr una ya aplicada).
-- SET NULL solo sobre la columna del id: business_id no se toca y el aviso queda sin destino.
ALTER TABLE "owner_notification" DROP CONSTRAINT "owner_notification_kind_values";--> statement-breakpoint
ALTER TABLE "owner_notification" ADD COLUMN "appointment_id" uuid;--> statement-breakpoint
ALTER TABLE "owner_notification" ADD COLUMN "professional_id" uuid;--> statement-breakpoint
ALTER TABLE "owner_notification" ADD CONSTRAINT "owner_notification_appointment_fk" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointment"("business_id","id") ON DELETE SET NULL ("appointment_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_notification" ADD CONSTRAINT "owner_notification_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE SET NULL ("professional_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "owner_notification_appointment_idx" ON "owner_notification" USING btree ("appointment_id") WHERE "owner_notification"."appointment_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "owner_notification" ADD CONSTRAINT "owner_notification_kind_values" CHECK ("owner_notification"."kind" IN ('negocio_suspendido', 'negocio_reactivado', 'prueba_extendida', 'turno_reservado', 'turno_cancelado_cliente', 'turno_reprogramado_cliente', 'email_no_enviado', 'profesional_se_unio'));