import { sql } from "drizzle-orm";
import { check, foreignKey, index, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appointment } from "./booking";
import { business } from "./business";
import { professional } from "./tenant";

/** Avisos del panel del dueño (D-77). No confundir con `notification`, que son los emails. */
export const ownerNotification = pgTable(
  "owner_notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    data: jsonb("data").notNull().default({}),
    sourceKey: text("source_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
    // D-79: el aviso apunta al hecho; los nombres se leen al mostrarlo, no se copian.
    appointmentId: uuid("appointment_id"),
    professionalId: uuid("professional_id"),
  },
  (t) => [
    check(
      "owner_notification_kind_values",
      sql`${t.kind} IN ('negocio_suspendido', 'negocio_reactivado', 'prueba_extendida', 'turno_reservado', 'turno_cancelado_cliente', 'turno_reprogramado_cliente', 'email_no_enviado', 'profesional_se_unio')`,
    ),
    // Si el turno o el profesional se borran, el aviso queda (la migración anula solo esa columna).
    foreignKey({
      name: "owner_notification_appointment_fk",
      columns: [t.businessId, t.appointmentId],
      foreignColumns: [appointment.businessId, appointment.id],
    }).onDelete("set null"),
    foreignKey({
      name: "owner_notification_professional_fk",
      columns: [t.businessId, t.professionalId],
      foreignColumns: [professional.businessId, professional.id],
    }).onDelete("set null"),
    index("owner_notification_appointment_idx").on(t.appointmentId).where(sql`${t.appointmentId} IS NOT NULL`),
    unique("owner_notification_source_uk").on(t.businessId, t.sourceKey),
    index("owner_notification_business_idx").on(t.businessId, t.createdAt.desc()),
    index("owner_notification_unread_idx").on(t.businessId).where(sql`${t.readAt} IS NULL`),
  ],
);
