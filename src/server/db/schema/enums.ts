import { pgEnum } from "drizzle-orm/pg-core";

export const businessCategory = pgEnum("business_category", [
  "barberia",
  "unas",
  "pestanas_cejas",
  "estetica",
  "peluqueria",
  "otro",
]);

export const membershipRole = pgEnum("membership_role", ["dueno", "profesional"]);

export const timeOffKind = pgEnum("time_off_kind", ["bloqueo", "vacaciones", "feriado"]);

export const appointmentStatus = pgEnum("appointment_status", [
  "confirmado",
  "cancelado_por_cliente",
  "cancelado_por_negocio",
  "asistio",
  "no_vino",
]);

export const paymentStatus = pgEnum("payment_status", [
  "sin_pago",
  "pendiente",
  "senado",
  "pagado",
  "reintegrado",
]);

export const appointmentSource = pgEnum("appointment_source", ["online", "manual"]);

export const notificationKind = pgEnum("notification_kind", [
  "confirmacion",
  "recordatorio",
  "cancelacion",
  "reprogramacion",
  "aviso_negocio_nueva",
  "aviso_negocio_cancelacion",
  "aviso_vencimiento_7d",
  "aviso_vencimiento_1d",
  "aviso_negocio_reprogramacion",
]);

export const notificationStatus = pgEnum("notification_status", [
  "pendiente",
  "enviado",
  "fallido",
  "cancelado",
]);

export const subscriptionStatus = pgEnum("subscription_status", [
  "prueba",
  "activa",
  "vencida",
  "suspendida",
  "cancelada",
]);

export const promotionKind = pgEnum("promotion_kind", ["free_months", "percent_off"]);

export const accessRequestStatus = pgEnum("access_request_status", ["nuevo", "invitado", "descartado"]);

export const ownerInvitationStatus = pgEnum("owner_invitation_status", ["pendiente", "aceptada", "cancelada"]);

export const sendStatus = pgEnum("send_status", ["enviado", "fallido"]);
