import { createHmac, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { CreatePublicAppointmentInput, PublicAppointmentDto } from "@/contracts/public";
import { isArMobile, phoneKey } from "@/domain/phone";
import { dayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, professional } from "../db/schema";
import { pgError, slotTaken, tooManyFutureAppointments } from "../http/errors";
import { findOrCreateClientByPhone } from "../repos/clients";
import { noticeKey, notifyOwner } from "../repos/owner-notifications";
import { businessRecipients, queueNotifications, wasClientEmailSent, type NewNotification } from "../repos/notifications";
import { loadCatalog, type BusinessRow, type Catalog } from "../repos/public";
import { issueManageToken, managePath, newToken } from "../security/manage-token";
import { enforceRateLimit } from "../security/rate-limit";
import { buildAvailability, loadWindow, selectProfessionals } from "./availability";
import { freeProfessionals } from "./free-professionals";
import { deliverNow } from "./notification-queue";
import { reminderRow } from "./reminders";

export const PHONE_LIMIT = { max: 5, windowSeconds: 10 * 60 };
/** D-47: hasta cuánto después de crear un turno el mismo pedido se toma como reintento. */
export const REPEAT_WINDOW_MINUTES = 10;

/** El contador no guarda el teléfono: con la base sola no se puede saber quién reservó. */
function enforcePhoneLimit(businessId: string, phone: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Falta BETTER_AUTH_SECRET (ver .env.example)");
  const key = createHmac("sha256", secret).update(`booking:${businessId}:${phoneKey(phone)}`).digest("hex");
  return enforceRateLimit(`booking-phone:${key}`, PHONE_LIMIT.max, PHONE_LIMIT.windowSeconds);
}

type CatalogService = Catalog["services"][number];
type Professional = { id: string; displayName: string };

function toDto(
  business: BusinessRow,
  booked: { id: string; startsAt: Date; endsAt: Date; durationMin: number; priceCents: number },
  service: CatalogService,
  pro: Professional,
  emailSent: boolean,
  manageUrl: string | null,
): PublicAppointmentDto {
  return {
    appointmentId: booked.id,
    startsAt: toZonedIso(booked.startsAt, business.timeZone),
    endsAt: toZonedIso(booked.endsAt, business.timeZone),
    service: {
      id: service.id,
      name: service.name,
      durationMin: booked.durationMin,
      priceCents: business.showPrices ? booked.priceCents : null,
    },
    professional: { id: pro.id, displayName: pro.displayName },
    business: {
      name: business.name,
      address: business.address,
      phone: business.phone,
      whatsapp: business.whatsapp && isArMobile(business.whatsapp) ? business.whatsapp : null,
    },
    emailSent,
    manageUrl,
  };
}

/** 409 con la disponibilidad vigente de ese día. */
async function takenError(
  business: BusinessRow,
  service: CatalogService,
  professionals: Catalog["professionals"],
  startsAt: Date,
  now: Date,
) {
  const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays);
  const day = dayInZone(startsAt, business.timeZone);
  return slotTaken(buildAvailability(business, service.durationMin, agendas, now, day, 1));
}

/**
 * Respuesta del honeypot: parece un alta, no crea turno ni ficha ni envía nada. Pasa por los mismos
 * controles de teléfono, horario y disponibilidad que una reserva real, para no distinguirse.
 */
export async function fakeAppointment(
  business: BusinessRow,
  input: CreatePublicAppointmentInput,
  now = new Date(),
) {
  await enforcePhoneLimit(business.id, input.client.phone);
  const { service, professionals } = selectProfessionals(
    await loadCatalog(business.id),
    input.serviceId,
    input.professionalId,
  );
  const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays);
  const [freeId] = freeProfessionals(business, service, agendas, input.startsAt, now);
  const pro = agendas.find((candidate) => candidate.id === freeId);
  if (!pro) throw await takenError(business, service, professionals, input.startsAt, now);
  const endsAt = new Date(input.startsAt.getTime() + service.durationMin * 60_000);
  const { durationMin, priceCents } = service;
  const booked = { id: randomUUID(), startsAt: input.startsAt, endsAt, durationMin, priceCents };
  // Un link con la misma forma que uno real: no lleva a ningún turno.
  return toDto(business, booked, service, pro, Boolean(input.client.email), managePath(newToken()));
}

type Appointment = typeof appointment.$inferSelect;

type Outcome =
  | { kind: "taken" }
  | { kind: "repeated"; row: Appointment; pro: Professional }
  | { kind: "created"; row: Appointment; pro: Professional; token: string; queued: string[] };

/** Deshace la transacción entera (incluida la ficha nueva) cuando no queda lugar. */
class NoRoom extends Error {}

/**
 * HU-DIS-06: las reservas online de un negocio pasan de a una (candado de la transacción), así la
 * disponibilidad que se recalcula adentro es la vigente. `appointment_no_overlap` sigue siendo la
 * garantía contra cualquier otra escritura.
 */
async function reserve(
  business: BusinessRow,
  input: CreatePublicAppointmentInput,
  service: CatalogService,
  professionals: Catalog["professionals"],
  now: Date,
): Promise<Outcome> {
  return db.transaction(async (tx): Promise<Outcome> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"booking:" + business.id}, 0))`);

    const { client: found, created } = await findOrCreateClientByPhone(
      business.id,
      input.client.phone,
      { name: input.client.name, email: input.client.email },
      tx,
    );
    const ofClient = and(
      eq(appointment.businessId, business.id),
      eq(appointment.clientId, found.id),
      eq(appointment.status, "confirmado"),
    );

    // HU-RES-03 y CL-18: el mismo pedido otra vez (doble toque, red caída) devuelve el turno ya creado.
    // D-47: se compara contra lo guardado en ESE turno, no contra la ficha, y solo si es reciente.
    if (!created) {
      const [repeated] = await tx
        .select({ row: appointment, pro: { id: professional.id, displayName: professional.displayName } })
        .from(appointment)
        .innerJoin(professional, eq(professional.id, appointment.professionalId))
        .where(
          and(
            ofClient,
            eq(appointment.source, "online"),
            eq(appointment.serviceId, service.id),
            eq(appointment.startsAt, input.startsAt),
            eq(appointment.clientName, input.client.name),
            input.client.email === null
              ? isNull(appointment.clientEmail)
              : eq(appointment.clientEmail, input.client.email),
            gt(appointment.createdAt, sql`now() - make_interval(mins => ${REPEAT_WINDOW_MINUTES})`),
            input.professionalId === "any" ? undefined : eq(appointment.professionalId, input.professionalId),
          ),
        )
        .limit(1);
      if (repeated) return { kind: "repeated", ...repeated };
    }

    const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays, tx);
    const ranked = freeProfessionals(business, service, agendas, input.startsAt, now);
    if (ranked.length === 0) throw new NoRoom();

    // D-48: recién con un horario válido y libre se cuenta, así una hora imposible no revela nada.
    const future = await tx
      .select({ id: appointment.id })
      .from(appointment)
      .where(and(ofClient, gt(appointment.startsAt, now)));
    if (future.length >= business.maxFuturePerPhone) throw tooManyFutureAppointments();

    const endsAt = new Date(input.startsAt.getTime() + service.durationMin * 60_000);

    for (const professionalId of ranked) {
      let row: Appointment;
      try {
        // Punto de retorno: un choque de horario no tira abajo toda la transacción.
        row = await tx.transaction(async (savepoint) => {
          const [inserted] = await savepoint
            .insert(appointment)
            .values({
              businessId: business.id,
              clientId: found.id,
              clientName: input.client.name,
              clientEmail: input.client.email,
              professionalId,
              professionalAuto: input.professionalId === "any",
              serviceId: service.id,
              startsAt: input.startsAt,
              endsAt,
              occupiedUntil: new Date(endsAt.getTime() + business.bufferMin * 60_000),
              durationMin: service.durationMin,
              priceCents: service.priceCents,
              source: "online",
              clientComment: input.comment ?? null,
            })
            .returning();
          return inserted!;
        });
      } catch (error) {
        if (pgError(error)?.code === "23P01") continue;
        throw error;
      }
      const { displayName } = agendas.find((candidate) => candidate.id === professionalId)!;
      const recipients = await businessRecipients(business.id, business.contactEmail, professionalId, tx);
      const rows = notificationRows(business.id, row, recipients);
      const queued = (await queueNotifications(rows, tx)).map((item) => item.id);
      const reminder = reminderRow(business, row, null, now);
      if (reminder) await queueNotifications([reminder], tx);
      const { token } = await issueManageToken(row, tx);
      await notifyOwner(tx, {
        businessId: business.id,
        kind: "turno_reservado",
        data: {},
        sourceKey: noticeKey.booked(row.id),
        appointmentId: row.id,
      });
      return { kind: "created", row, pro: { id: professionalId, displayName }, token, queued };
    }
    throw new NoRoom();
  }).catch((error) => {
    if (error instanceof NoRoom) return { kind: "taken" } as const;
    throw error;
  });
}

function notificationRows(
  businessId: string,
  { id: appointmentId, clientEmail, startsAt }: Appointment,
  recipients: string[],
): NewNotification[] {
  const base = { businessId, appointmentId, appointmentStartsAt: startsAt };
  const rows: NewNotification[] = recipients.map((toEmail, index) => ({
    ...base,
    kind: "aviso_negocio_nueva",
    toEmail,
    dedupeKey: `aviso_negocio_nueva:${appointmentId}:${index}`,
  }));
  if (clientEmail) {
    rows.push({ ...base, kind: "confirmacion", toEmail: clientEmail, dedupeKey: `confirmacion:${appointmentId}` });
  }
  return rows;
}

/** Alta pública de un turno. El negocio ya está resuelto y acepta reservas. */
export async function createPublicAppointment(
  business: BusinessRow,
  input: CreatePublicAppointmentInput,
  now = new Date(),
): Promise<PublicAppointmentDto> {
  await enforcePhoneLimit(business.id, input.client.phone);
  const { service, professionals } = selectProfessionals(
    await loadCatalog(business.id),
    input.serviceId,
    input.professionalId,
  );

  const outcome = await reserve(business, input, service, professionals, now);

  if (outcome.kind === "taken") throw await takenError(business, service, professionals, input.startsAt, now);
  if (outcome.kind === "repeated") {
    const sent = outcome.row.clientEmail ? await wasClientEmailSent(business.id, outcome.row.id) : false;
    // D-52: el reintento no entrega un link.
    return toDto(business, outcome.row, service, outcome.pro, sent, null);
  }

  const { row, pro, token, queued } = outcome;
  const outcomes = await deliverNow(queued);
  return toDto(business, row, service, pro, outcomes.get("confirmacion") === "sent", managePath(token));
}
