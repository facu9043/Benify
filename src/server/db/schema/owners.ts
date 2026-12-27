import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { accessRequestStatus, businessCategory, ownerInvitationStatus, sendStatus } from "./enums";

/** Invitación de dueño (la de profesional es `invitation`). "Vencida" = pendiente con `expires_at` pasado. */
export const ownerInvitation = pgTable(
  "owner_invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name"),
    businessName: text("business_name"),
    category: businessCategory("category"),
    // SHA-256 del token; el token solo viaja en el email.
    tokenHash: text("token_hash").notNull().unique(),
    status: ownerInvitationStatus("status").notNull().default("pendiente"),
    sendStatus: sendStatus("send_status").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedUserId: text("accepted_user_id").references(() => user.id, { onDelete: "set null" }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    uniqueIndex("owner_invitation_pending_email_uidx").on(t.email).where(sql`${t.status} = 'pendiente'`),
    index("owner_invitation_accepted_user_idx").on(t.acceptedUserId),
  ],
);

/** Pedido de acceso: datos de un interesado. No es una cuenta. */
export const accessRequest = pgTable(
  "access_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    businessName: text("business_name").notNull(),
    category: businessCategory("category").notNull(),
    status: accessRequestStatus("status").notNull().default("nuevo"),
    discardReason: text("discard_reason"),
    resolvedBy: text("resolved_by").references(() => user.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ownerInvitationId: uuid("owner_invitation_id").references(() => ownerInvitation.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("access_request_new_email_uidx").on(t.email).where(sql`${t.status} = 'nuevo'`),
    index("access_request_status_idx").on(t.status, t.createdAt),
    index("access_request_created_idx").on(t.createdAt),
  ],
);
