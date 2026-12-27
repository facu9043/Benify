CREATE TABLE "owner_notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "owner_notification_source_uk" UNIQUE("business_id","source_key"),
	CONSTRAINT "owner_notification_kind_values" CHECK ("owner_notification"."kind" IN ('negocio_suspendido', 'negocio_reactivado', 'prueba_extendida'))
);
--> statement-breakpoint
ALTER TABLE "owner_notification" ADD CONSTRAINT "owner_notification_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "owner_notification_business_idx" ON "owner_notification" USING btree ("business_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "owner_notification_unread_idx" ON "owner_notification" USING btree ("business_id") WHERE "owner_notification"."read_at" IS NULL;
--> statement-breakpoint
-- D-77: beni_app crea, lee y borra (retención) los avisos; de una fila existente solo puede marcar la lectura.
GRANT SELECT, INSERT, DELETE ON "owner_notification" TO beni_app;
--> statement-breakpoint
REVOKE UPDATE, TRUNCATE ON "owner_notification" FROM beni_app;
--> statement-breakpoint
GRANT UPDATE ("read_at") ON "owner_notification" TO beni_app;
