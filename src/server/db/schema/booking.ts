import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { business } from "./business";
import {
  appointmentSource,
  appointmentStatus,
  notificationKind,
  notificationStatus,
  paymentStatus,
} from "./enums";
import { professional, service } from "./tenant";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const client = pgTable(
  "client",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    name: text("name").notNull(),
    // D-67: null solo en una ficha anonimizada.
    phoneE164: text("phone_e164"),
    // D-39: identidad del cliente (área + número). La calcula la base: no puede quedar desfasada.
    phoneKey: text("phone_key")
      .generatedAlwaysAs(
        sql`CASE WHEN phone_e164 ~ '^\\+549?[0-9]{10}$' THEN right(phone_e164, 10) ELSE phone_e164 END`,
      ),
    email: text("email"),
    internalNote: text("internal_note"),
    anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
    anonymizedBy: text("anonymized_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("client_business_phone_uk").on(t.businessId, t.phoneE164),
    unique("client_business_phone_key_uk").on(t.businessId, t.phoneKey),
    unique("client_business_id_uk").on(t.businessId, t.id),
    index("client_business_name_idx").on(t.businessId, sql`lower(${t.name})`),
    check("client_phone_required", sql`${t.anonymizedAt} IS NOT NULL OR ${t.phoneE164} IS NOT NULL`),
    check("client_name_len", sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check("client_phone_e164", sql`${t.phoneE164} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check("client_note_len", sql`${t.internalNote} IS NULL OR char_length(${t.internalNote}) <= 500`),
  ],
);

export const appointment = pgTable(
  "appointment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    clientId: uuid("client_id").notNull(),
    // D-47 / CL-12: nombre y email usados en ESTE turno; la ficha no cambia con una reserva anónima.
    clientName: text("client_name").notNull(),
    clientEmail: text("client_email"),
    professionalId: uuid("professional_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    occupiedUntil: timestamp("occupied_until", { withTimezone: true }).notNull(),
    durationMin: smallint("duration_min").notNull(),
    priceCents: integer("price_cents").notNull(),
    status: appointmentStatus("status").notNull().default("confirmado"),
    paymentStatus: paymentStatus("payment_status").notNull().default("sin_pago"),
    source: appointmentSource("source").notNull(),
    clientComment: text("client_comment"),
    // D-56: el profesional lo eligió el sistema ("cualquiera"); al reprogramar se vuelve a ofrecer.
    professionalAuto: boolean("professional_auto").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("appointment_business_id_uk").on(t.businessId, t.id),
    foreignKey({
      name: "appointment_client_fk",
      columns: [t.businessId, t.clientId],
      foreignColumns: [client.businessId, client.id],
    }),
    foreignKey({
      name: "appointment_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    foreignKey({
      name: "appointment_service_fk",
      columns: [t.businessId, t.serviceId],
      foreignColumns: [service.businessId, service.id],
    }),
    check("appointment_cancelled_by_values", sql`${t.cancelledBy} IS NULL OR ${t.cancelledBy} IN ('cliente', 'negocio')`),
    check("appointment_client_name_len", sql`char_length(${t.clientName}) BETWEEN 1 AND 80`),
    check("appointment_start_before_end", sql`${t.startsAt} < ${t.endsAt}`),
    check("appointment_end_before_occupied", sql`${t.endsAt} <= ${t.occupiedUntil}`),
    check("appointment_duration_range", sql`${t.durationMin} BETWEEN 5 AND 480`),
    check("appointment_price_nonneg", sql`${t.priceCents} >= 0`),
    check("appointment_comment_len", sql`${t.clientComment} IS NULL OR char_length(${t.clientComment}) <= 300`),
    check("appointment_cancel_reason_len", sql`${t.cancelReason} IS NULL OR char_length(${t.cancelReason}) <= 200`),
    index("appointment_business_starts_idx").on(t.businessId, t.startsAt),
    index("appointment_professional_starts_idx").on(t.professionalId, t.startsAt),
  ],
);

export const appointmentChange = pgTable(
  "appointment_change",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    appointmentId: uuid("appointment_id").notNull(),
    oldStartsAt: timestamp("old_starts_at", { withTimezone: true }).notNull(),
    newStartsAt: timestamp("new_starts_at", { withTimezone: true }).notNull(),
    oldProfessionalId: uuid("old_professional_id").notNull(),
    newProfessionalId: uuid("new_professional_id").notNull(),
    changedBy: text("changed_by").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("appointment_change_business_id_uk").on(t.businessId, t.id),
    check("appointment_change_changed_by_values", sql`${t.changedBy} IN ('cliente', 'negocio')`),
    foreignKey({
      name: "appointment_change_appointment_fk",
      columns: [t.businessId, t.appointmentId],
      foreignColumns: [appointment.businessId, appointment.id],
    }),
    foreignKey({
      name: "appointment_change_old_professional_fk",
      columns: [t.businessId, t.oldProfessionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    foreignKey({
      name: "appointment_change_new_professional_fk",
      columns: [t.businessId, t.newProfessionalId],
      foreignColumns: [professional.businessId, professional.id],
    }),
    index("appointment_change_appointment_idx").on(t.appointmentId),
  ],
);

export const manageToken = pgTable(
  "manage_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    appointmentId: uuid("appointment_id").notNull(),
    tokenHash: bytea("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("manage_token_hash_uk").on(t.tokenHash),
    foreignKey({
      name: "manage_token_appointment_fk",
      columns: [t.businessId, t.appointmentId],
      foreignColumns: [appointment.businessId, appointment.id],
    }),
    check("manage_token_hash_len", sql`octet_length(${t.tokenHash}) = 32`),
    index("manage_token_appointment_idx").on(t.appointmentId),
  ],
);

export const notification = pgTable(
  "notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => business.id),
    appointmentId: uuid("appointment_id"),
    kind: notificationKind("kind").notNull(),
    toEmail: text("to_email").notNull(),
    status: notificationStatus("status").notNull().default("pendiente"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    attempts: smallint("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerMessageId: text("provider_message_id"),
    dedupeKey: text("dedupe_key").notNull(),
    /** Próximo intento (y vencimiento del arriendo de quien lo está enviando). */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    appointmentChangeId: uuid("appointment_change_id"),
    /** Inicio del turno para el que se encoló: si ya no es ese, el aviso quedó viejo. */
    appointmentStartsAt: timestamp("appointment_starts_at", { withTimezone: true }),
    /** DIR-07: la retención se cuenta desde acá. */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("notification_dedupe_key_uk").on(t.dedupeKey),
    foreignKey({
      name: "notification_appointment_fk",
      columns: [t.businessId, t.appointmentId],
      foreignColumns: [appointment.businessId, appointment.id],
    }),
    foreignKey({
      name: "notification_appointment_change_fk",
      columns: [t.businessId, t.appointmentChangeId],
      foreignColumns: [appointmentChange.businessId, appointmentChange.id],
    }),
    index("notification_status_scheduled_idx").on(t.status, t.scheduledFor),
    index("notification_pending_next_attempt_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'pendiente'`),
  ],
);

