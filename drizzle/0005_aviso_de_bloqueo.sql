ALTER TABLE "login_attempt" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
-- La clave pasa de SHA-256 a HMAC: las filas viejas (transitorias) no sirven mas.
DELETE FROM "login_attempt";
