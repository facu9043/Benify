CREATE TYPE "public"."appointment_source" AS ENUM('online', 'manual');--> statement-breakpoint
CREATE TYPE "public"."appointment_status" AS ENUM('confirmado', 'cancelado_por_cliente', 'cancelado_por_negocio', 'asistio', 'no_vino');--> statement-breakpoint
CREATE TYPE "public"."business_category" AS ENUM('barberia', 'unas', 'pestanas_cejas', 'estetica', 'peluqueria', 'otro');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('dueno', 'profesional');--> statement-breakpoint
CREATE TYPE "public"."notification_kind" AS ENUM('confirmacion', 'recordatorio', 'cancelacion', 'reprogramacion', 'aviso_negocio_nueva', 'aviso_negocio_cancelacion', 'aviso_vencimiento_7d', 'aviso_vencimiento_1d');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('pendiente', 'enviado', 'fallido', 'cancelado');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('sin_pago', 'pendiente', 'senado', 'pagado', 'reintegrado');--> statement-breakpoint
CREATE TYPE "public"."promotion_kind" AS ENUM('free_months', 'percent_off');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('prueba', 'activa', 'vencida', 'suspendida', 'cancelada');--> statement-breakpoint
CREATE TYPE "public"."time_off_kind" AS ENUM('bloqueo', 'vacaciones', 'feriado');--> statement-breakpoint
CREATE TABLE "business" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"category" "business_category" NOT NULL,
	"description" text,
	"address" text,
	"phone" text,
	"whatsapp" text,
	"instagram" text,
	"contact_email" text,
	"logo_url" text,
	"cover_url" text,
	"brand_color" char(7) DEFAULT '#0a0a0a' NOT NULL,
	"brand_foreground" char(7) DEFAULT '#ffffff' NOT NULL,
	"brand_strong" char(7) DEFAULT '#0a0a0a' NOT NULL,
	"brand_contrast" numeric(4, 2) DEFAULT '19.80' NOT NULL,
	"time_zone" text DEFAULT 'America/Argentina/Buenos_Aires' NOT NULL,
	"slot_interval_min" smallint DEFAULT 30 NOT NULL,
	"buffer_min" smallint DEFAULT 0 NOT NULL,
	"min_advance_min" integer DEFAULT 120 NOT NULL,
	"max_advance_days" smallint DEFAULT 30 NOT NULL,
	"cancel_limit_hours" smallint DEFAULT 12 NOT NULL,
	"reminder_enabled" boolean DEFAULT true NOT NULL,
	"reminder_hours_before" smallint DEFAULT 24 NOT NULL,
	"max_future_per_phone" smallint DEFAULT 3 NOT NULL,
	"show_prices" boolean DEFAULT true NOT NULL,
	"online_booking_enabled" boolean DEFAULT true NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_slug_format" CHECK ("business"."slug" ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' AND position('--' in "business"."slug") = 0),
	CONSTRAINT "business_name_len" CHECK (char_length("business"."name") BETWEEN 2 AND 80),
	CONSTRAINT "business_description_len" CHECK ("business"."description" IS NULL OR char_length("business"."description") <= 500),
	CONSTRAINT "business_address_len" CHECK ("business"."address" IS NULL OR char_length("business"."address") <= 200),
	CONSTRAINT "business_phone_e164" CHECK ("business"."phone" IS NULL OR "business"."phone" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "business_whatsapp_e164" CHECK ("business"."whatsapp" IS NULL OR "business"."whatsapp" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "business_instagram_len" CHECK ("business"."instagram" IS NULL OR char_length("business"."instagram") BETWEEN 1 AND 30),
	CONSTRAINT "business_brand_color_hex" CHECK ("business"."brand_color" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "business_brand_foreground_hex" CHECK ("business"."brand_foreground" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "business_brand_strong_hex" CHECK ("business"."brand_strong" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "business_slot_interval" CHECK ("business"."slot_interval_min" IN (10, 15, 20, 30, 60)),
	CONSTRAINT "business_buffer_range" CHECK ("business"."buffer_min" BETWEEN 0 AND 120),
	CONSTRAINT "business_min_advance_range" CHECK ("business"."min_advance_min" BETWEEN 0 AND 10080),
	CONSTRAINT "business_max_advance_range" CHECK ("business"."max_advance_days" BETWEEN 1 AND 365),
	CONSTRAINT "business_cancel_limit_range" CHECK ("business"."cancel_limit_hours" BETWEEN 0 AND 72),
	CONSTRAINT "business_reminder_hours_range" CHECK ("business"."reminder_hours_before" BETWEEN 1 AND 72),
	CONSTRAINT "business_max_future_range" CHECK ("business"."max_future_per_phone" BETWEEN 1 AND 20)
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"active_business_id" uuid,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"two_factor_enabled" boolean DEFAULT false,
	"is_super_admin" boolean DEFAULT false NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "membership_role" NOT NULL,
	"professional_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_business_user_uk" UNIQUE("business_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "professional" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"photo_url" text,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "professional_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "professional_name_len" CHECK (char_length("professional"."display_name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "service" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"duration_min" smallint NOT NULL,
	"price_cents" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "service_name_len" CHECK (char_length("service"."name") BETWEEN 1 AND 80),
	CONSTRAINT "service_description_len" CHECK ("service"."description" IS NULL OR char_length("service"."description") <= 300),
	CONSTRAINT "service_duration_range" CHECK ("service"."duration_min" BETWEEN 5 AND 480),
	CONSTRAINT "service_price_nonneg" CHECK ("service"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_professional" (
	"business_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	CONSTRAINT "service_professional_service_id_professional_id_pk" PRIMARY KEY("service_id","professional_id")
);
--> statement-breakpoint
CREATE TABLE "time_off" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"professional_id" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"kind" time_off_kind NOT NULL,
	"reason" text,
	CONSTRAINT "time_off_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "time_off_range" CHECK ("time_off"."starts_at" < "time_off"."ends_at"),
	CONSTRAINT "time_off_reason_len" CHECK ("time_off"."reason" IS NULL OR char_length("time_off"."reason") <= 120)
);
--> statement-breakpoint
CREATE TABLE "weekly_schedule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	CONSTRAINT "weekly_schedule_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "weekly_schedule_weekday_range" CHECK ("weekly_schedule"."weekday" BETWEEN 0 AND 6),
	CONSTRAINT "weekly_schedule_time_order" CHECK ("weekly_schedule"."start_time" < "weekly_schedule"."end_time")
);
--> statement-breakpoint
CREATE TABLE "appointment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"occupied_until" timestamp with time zone NOT NULL,
	"duration_min" smallint NOT NULL,
	"price_cents" integer NOT NULL,
	"status" "appointment_status" DEFAULT 'confirmado' NOT NULL,
	"payment_status" "payment_status" DEFAULT 'sin_pago' NOT NULL,
	"source" "appointment_source" NOT NULL,
	"client_comment" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "appointment_start_before_end" CHECK ("appointment"."starts_at" < "appointment"."ends_at"),
	CONSTRAINT "appointment_end_before_occupied" CHECK ("appointment"."ends_at" <= "appointment"."occupied_until"),
	CONSTRAINT "appointment_duration_range" CHECK ("appointment"."duration_min" BETWEEN 5 AND 480),
	CONSTRAINT "appointment_price_nonneg" CHECK ("appointment"."price_cents" >= 0),
	CONSTRAINT "appointment_comment_len" CHECK ("appointment"."client_comment" IS NULL OR char_length("appointment"."client_comment") <= 300),
	CONSTRAINT "appointment_cancel_reason_len" CHECK ("appointment"."cancel_reason" IS NULL OR char_length("appointment"."cancel_reason") <= 200)
);
--> statement-breakpoint
CREATE TABLE "appointment_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"appointment_id" uuid NOT NULL,
	"old_starts_at" timestamp with time zone NOT NULL,
	"new_starts_at" timestamp with time zone NOT NULL,
	"old_professional_id" uuid NOT NULL,
	"new_professional_id" uuid NOT NULL,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_change_business_id_uk" UNIQUE("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "client" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone_e164" text NOT NULL,
	"email" text,
	"internal_note" text,
	"anonymized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_business_phone_uk" UNIQUE("business_id","phone_e164"),
	CONSTRAINT "client_business_id_uk" UNIQUE("business_id","id"),
	CONSTRAINT "client_name_len" CHECK (char_length("client"."name") BETWEEN 1 AND 80),
	CONSTRAINT "client_phone_e164" CHECK ("client"."phone_e164" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "client_note_len" CHECK ("client"."internal_note" IS NULL OR char_length("client"."internal_note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "manage_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"appointment_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manage_token_hash_uk" UNIQUE("token_hash"),
	CONSTRAINT "manage_token_hash_len" CHECK (octet_length("manage_token"."token_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"appointment_id" uuid,
	"kind" "notification_kind" NOT NULL,
	"to_email" text NOT NULL,
	"status" "notification_status" DEFAULT 'pendiente' NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_error" text,
	"provider_message_id" text,
	"dedupe_key" text NOT NULL,
	CONSTRAINT "notification_dedupe_key_uk" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "admin_audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_user_id" text NOT NULL,
	"action" text NOT NULL,
	"business_id" uuid,
	"target_table" text NOT NULL,
	"target_id" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "free_extension" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"days" smallint NOT NULL,
	"reason" text NOT NULL,
	"previous_end" timestamp with time zone NOT NULL,
	"new_end" timestamp with time zone NOT NULL,
	"granted_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_extension_days_range" CHECK ("free_extension"."days" BETWEEN 1 AND 3650),
	CONSTRAINT "free_extension_reason_nonempty" CHECK (char_length(btrim("free_extension"."reason")) >= 1)
);
--> statement-breakpoint
CREATE TABLE "plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"monthly_price_cents" integer,
	"trial_days" smallint DEFAULT 30 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_price_nonneg" CHECK ("plan"."monthly_price_cents" IS NULL OR "plan"."monthly_price_cents" >= 0),
	CONSTRAINT "plan_trial_days_range" CHECK ("plan"."trial_days" BETWEEN 0 AND 365)
);
--> statement-breakpoint
CREATE TABLE "platform_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promotion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"kind" "promotion_kind" NOT NULL,
	"percent" smallint,
	"months" smallint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"note" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "promotion_months_range" CHECK ("promotion"."months" BETWEEN 1 AND 24),
	CONSTRAINT "promotion_period" CHECK ("promotion"."starts_at" < "promotion"."ends_at"),
	CONSTRAINT "promotion_percent_rule" CHECK (("promotion"."kind" = 'percent_off' AND "promotion"."percent" BETWEEN 1 AND 100) OR ("promotion"."kind" = 'free_months' AND "promotion"."percent" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" "subscription_status" DEFAULT 'prueba' NOT NULL,
	"trial_ends_at" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone,
	"suspended_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_business_id_unique" UNIQUE("business_id")
);
--> statement-breakpoint
CREATE TABLE "subscription_payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"recorded_by" text NOT NULL,
	"note" text,
	CONSTRAINT "subscription_payment_amount_nonneg" CHECK ("subscription_payment"."amount_cents" >= 0),
	CONSTRAINT "subscription_payment_method_len" CHECK (char_length("subscription_payment"."method") BETWEEN 1 AND 60),
	CONSTRAINT "subscription_payment_period" CHECK ("subscription_payment"."period_start" < "subscription_payment"."period_end")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_active_business_id_business_id_fk" FOREIGN KEY ("active_business_id") REFERENCES "public"."business"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional" ADD CONSTRAINT "professional_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_professional" ADD CONSTRAINT "service_professional_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_professional" ADD CONSTRAINT "service_professional_service_fk" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."service"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_professional" ADD CONSTRAINT "service_professional_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_schedule" ADD CONSTRAINT "weekly_schedule_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_schedule" ADD CONSTRAINT "weekly_schedule_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_client_fk" FOREIGN KEY ("business_id","client_id") REFERENCES "public"."client"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_professional_fk" FOREIGN KEY ("business_id","professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_service_fk" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."service"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_change" ADD CONSTRAINT "appointment_change_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_change" ADD CONSTRAINT "appointment_change_appointment_fk" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointment"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_change" ADD CONSTRAINT "appointment_change_old_professional_fk" FOREIGN KEY ("business_id","old_professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_change" ADD CONSTRAINT "appointment_change_new_professional_fk" FOREIGN KEY ("business_id","new_professional_id") REFERENCES "public"."professional"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manage_token" ADD CONSTRAINT "manage_token_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manage_token" ADD CONSTRAINT "manage_token_appointment_fk" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointment"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_appointment_fk" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointment"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "free_extension" ADD CONSTRAINT "free_extension_subscription_id_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "free_extension" ADD CONSTRAINT "free_extension_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_setting" ADD CONSTRAINT "platform_setting_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion" ADD CONSTRAINT "promotion_subscription_id_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion" ADD CONSTRAINT "promotion_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_plan_id_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment" ADD CONSTRAINT "subscription_payment_subscription_id_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment" ADD CONSTRAINT "subscription_payment_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_slug_lower_uidx" ON "business" USING btree (lower("slug"));--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "twoFactor_secret_idx" ON "two_factor" USING btree ("secret");--> statement-breakpoint
CREATE INDEX "twoFactor_userId_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "membership_user_idx" ON "membership" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "time_off_professional_starts_idx" ON "time_off" USING btree ("professional_id","starts_at");--> statement-breakpoint
CREATE INDEX "time_off_business_starts_idx" ON "time_off" USING btree ("business_id","starts_at");--> statement-breakpoint
CREATE INDEX "weekly_schedule_professional_idx" ON "weekly_schedule" USING btree ("professional_id","weekday");--> statement-breakpoint
CREATE INDEX "appointment_business_starts_idx" ON "appointment" USING btree ("business_id","starts_at");--> statement-breakpoint
CREATE INDEX "appointment_professional_starts_idx" ON "appointment" USING btree ("professional_id","starts_at");--> statement-breakpoint
CREATE INDEX "appointment_change_appointment_idx" ON "appointment_change" USING btree ("appointment_id");--> statement-breakpoint
CREATE INDEX "client_business_name_idx" ON "client" USING btree ("business_id",lower("name"));--> statement-breakpoint
CREATE INDEX "manage_token_appointment_idx" ON "manage_token" USING btree ("appointment_id");--> statement-breakpoint
CREATE INDEX "notification_status_scheduled_idx" ON "notification" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "admin_audit_log_business_idx" ON "admin_audit_log" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "admin_audit_log_action_idx" ON "admin_audit_log" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "free_extension_subscription_idx" ON "free_extension" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "promotion_subscription_idx" ON "promotion" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "subscription_status_idx" ON "subscription" USING btree ("status");--> statement-breakpoint
CREATE INDEX "subscription_payment_subscription_idx" ON "subscription_payment" USING btree ("subscription_id");