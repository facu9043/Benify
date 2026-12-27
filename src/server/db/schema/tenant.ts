import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { business } from "./business";
import { membershipRole, timeOffKind } from "./enums";

export const professional = pgTable(
  "professional",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    displayName: text("display_name").notNull(),
    photoUrl: text("photo_url"),
    active: boolean("active").notNull().default(true),
    sortOrder: smallint("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("professional_business_id_uk").on(t.businessId, t.id),
    check("professional_name_len", sql`char_length(${t.displayName}) BETWEEN 1 AND 60`),
  ],
);

export const membership = pgTable(
  "membership",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    userId: text("user_id").notNull().references(() => user.id),
    role: membershipRole("role").notNull(),
    professionalId: uuid("professional_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("membership_business_user_uk").on(t.businessId, t.userId),
    foreignKey({
      name: "membership_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    index("membership_user_idx").on(t.userId),
  ],
);

export const service = pgTable(
  "service",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    name: text("name").notNull(),
    description: text("description"),
    durationMin: smallint("duration_min").notNull(),
    priceCents: integer("price_cents").notNull(),
    active: boolean("active").notNull().default(true),
    sortOrder: smallint("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("service_business_id_uk").on(t.businessId, t.id),
    check("service_name_len", sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check("service_description_len", sql`${t.description} IS NULL OR char_length(${t.description}) <= 300`),
    check("service_duration_range", sql`${t.durationMin} BETWEEN 5 AND 480`),
    check("service_price_nonneg", sql`${t.priceCents} >= 0`),
  ],
);

export const serviceProfessional = pgTable(
  "service_professional",
  {
    businessId: uuid("business_id").notNull().references(() => business.id),
    serviceId: uuid("service_id").notNull(),
    professionalId: uuid("professional_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.serviceId, t.professionalId] }),
    foreignKey({
      name: "service_professional_service_fk",
      columns: [t.businessId, t.serviceId],
      foreignColumns: [service.businessId, service.id],
    }),
    foreignKey({
      name: "service_professional_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
  ],
);

export const weeklySchedule = pgTable(
  "weekly_schedule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    professionalId: uuid("professional_id").notNull(),
    weekday: smallint("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
  },
  (t) => [
    unique("weekly_schedule_business_id_uk").on(t.businessId, t.id),
    foreignKey({
      name: "weekly_schedule_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    check("weekly_schedule_weekday_range", sql`${t.weekday} BETWEEN 0 AND 6`),
    check("weekly_schedule_time_order", sql`${t.startTime} < ${t.endTime}`),
    index("weekly_schedule_professional_idx").on(t.professionalId, t.weekday),
  ],
);

export const timeOff = pgTable(
  "time_off",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    professionalId: uuid("professional_id"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    kind: timeOffKind("kind").notNull(),
    reason: text("reason"),
    // DIR-02. null: bloqueo anterior a la columna o usuario borrado; solo lo quita el dueño.
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    unique("time_off_business_id_uk").on(t.businessId, t.id),
    foreignKey({
      name: "time_off_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    check("time_off_range", sql`${t.startsAt} < ${t.endsAt}`),
    check("time_off_reason_len", sql`${t.reason} IS NULL OR char_length(${t.reason}) <= 120`),
    index("time_off_professional_starts_idx").on(t.professionalId, t.startsAt),
    index("time_off_business_starts_idx").on(t.businessId, t.startsAt),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    professionalId: uuid("professional_id").notNull(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "invitation_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    check("invitation_token_hash_sha256", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    index("invitation_professional_idx").on(t.businessId, t.professionalId),
  ],
);
