CREATE TYPE "public"."access_request_status" AS ENUM('nuevo', 'invitado', 'descartado');--> statement-breakpoint
CREATE TYPE "public"."owner_invitation_status" AS ENUM('pendiente', 'aceptada', 'cancelada');--> statement-breakpoint
CREATE TYPE "public"."send_status" AS ENUM('enviado', 'fallido');--> statement-breakpoint
CREATE TABLE "access_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"business_name" text NOT NULL,
	"category" "business_category" NOT NULL,
	"status" "access_request_status" DEFAULT 'nuevo' NOT NULL,
	"discard_reason" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"owner_invitation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"business_name" text,
	"category" "business_category",
	"token_hash" text NOT NULL,
	"status" "owner_invitation_status" DEFAULT 'pendiente' NOT NULL,
	"send_status" "send_status" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_user_id" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	CONSTRAINT "owner_invitation_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "two_factor_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "can_own_business" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_owner_invitation_id_owner_invitation_id_fk" FOREIGN KEY ("owner_invitation_id") REFERENCES "public"."owner_invitation"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_invitation" ADD CONSTRAINT "owner_invitation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_invitation" ADD CONSTRAINT "owner_invitation_accepted_user_id_user_id_fk" FOREIGN KEY ("accepted_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "access_request_new_email_uidx" ON "access_request" USING btree ("email") WHERE "access_request"."status" = 'nuevo';--> statement-breakpoint
CREATE INDEX "access_request_status_idx" ON "access_request" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "access_request_created_idx" ON "access_request" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "owner_invitation_pending_email_uidx" ON "owner_invitation" USING btree ("email") WHERE "owner_invitation"."status" = 'pendiente';--> statement-breakpoint
CREATE INDEX "owner_invitation_accepted_user_idx" ON "owner_invitation" USING btree ("accepted_user_id");--> statement-breakpoint
-- Backfill (CA-14.2 / PA-9): conservan el alta las cuentas que ya eran dueñas y las que no tenían
-- ningún negocio. Quien solo era profesional, y el super-admin (D-64), quedan sin habilitación.
UPDATE "user" u SET "can_own_business" = true
WHERE NOT u."is_super_admin"
  AND (EXISTS (SELECT 1 FROM "membership" m WHERE m."user_id" = u."id" AND m."role" = 'dueno')
    OR NOT EXISTS (SELECT 1 FROM "membership" m WHERE m."user_id" = u."id"));
