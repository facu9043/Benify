import { bigint, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Tabla que usa Better Auth con rateLimit.storage = "database". La clave lleva la IP:
// runMaintenance() borra las filas viejas.
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// Bloqueo por cuenta. La clave es el HMAC del email, exista o no la cuenta.
export const loginAttempt = pgTable("login_attempt", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
});

export const appRateLimit = pgTable("app_rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});
