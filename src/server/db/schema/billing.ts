import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { business } from "./business";
import { promotionKind, subscriptionStatus } from "./enums";

export const plan = pgTable(
  "plan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    monthlyPriceCents: integer("monthly_price_cents"),
    trialDays: smallint("trial_days").notNull().default(30),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("plan_price_nonneg", sql`${t.monthlyPriceCents} IS NULL OR ${t.monthlyPriceCents} >= 0`),
    check("plan_trial_days_range", sql`${t.trialDays} BETWEEN 0 AND 365`),
  ],
);

export const subscription = pgTable(
  "subscription",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().unique().references(() => business.id),
    planId: uuid("plan_id").notNull().references(() => plan.id),
    status: subscriptionStatus("status").notNull().default("prueba"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    suspendedReason: text("suspended_reason"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("subscription_status_idx").on(t.status)],
);

export const subscriptionPayment = pgTable(
  "subscription_payment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subscriptionId: uuid("subscription_id").notNull().references(() => subscription.id),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    method: text("method").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    recordedBy: text("recorded_by").notNull().references(() => user.id),
    note: text("note"),
  },
  (t) => [
    check("subscription_payment_amount_nonneg", sql`${t.amountCents} >= 0`),
    check("subscription_payment_method_len", sql`char_length(${t.method}) BETWEEN 1 AND 60`),
    check("subscription_payment_period", sql`${t.periodStart} < ${t.periodEnd}`),
    index("subscription_payment_subscription_idx").on(t.subscriptionId),
  ],
);

export const freeExtension = pgTable(
  "free_extension",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subscriptionId: uuid("subscription_id").notNull().references(() => subscription.id),
    days: smallint("days").notNull(),
    reason: text("reason").notNull(),
    previousEnd: timestamp("previous_end", { withTimezone: true }).notNull(),
    newEnd: timestamp("new_end", { withTimezone: true }).notNull(),
    grantedBy: text("granted_by").notNull().references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("free_extension_days_range", sql`${t.days} BETWEEN 1 AND 3650`),
    check("free_extension_reason_nonempty", sql`char_length(btrim(${t.reason})) >= 1`),
    index("free_extension_subscription_idx").on(t.subscriptionId),
  ],
);

export const promotion = pgTable(
  "promotion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subscriptionId: uuid("subscription_id").notNull().references(() => subscription.id),
    kind: promotionKind("kind").notNull(),
    percent: smallint("percent"),
    months: smallint("months").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    note: text("note").notNull(),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    check("promotion_months_range", sql`${t.months} BETWEEN 1 AND 24`),
    check("promotion_period", sql`${t.startsAt} < ${t.endsAt}`),
    check(
      "promotion_percent_rule",
      sql`(${t.kind} = 'percent_off' AND ${t.percent} IS NOT NULL AND ${t.percent} BETWEEN 1 AND 100) OR (${t.kind} = 'free_months' AND ${t.percent} IS NULL)`,
    ),
    index("promotion_subscription_idx").on(t.subscriptionId),
  ],
);

export const platformSetting = pgTable("platform_setting", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").references(() => user.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    action: text("action").notNull(),
    businessId: uuid("business_id"),
    targetTable: text("target_table").notNull(),
    targetId: text("target_id").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("admin_audit_log_business_idx").on(t.businessId, t.createdAt),
    index("admin_audit_log_action_idx").on(t.action, t.createdAt),
  ],
);
