import { createHmac, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { CreatePublicAppointmentInput, PublicAppointmentDto } from "@/contracts/public";
import { checkStart, rankByLoad } from "@/domain/availability";
import { isArMobile, normalizeArPhone, phoneKey } from "@/domain/phone";
import { dayInZone, startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, professional } from "../db/schema";
import { emailSender, type EmailMessage } from "../email";
import { bookingConfirmationEmail, newBookingEmail, type BookingEmailData } from "../email/templates";
import { outsideBookingWindow, outsideWorkingHours, pgError, slotTaken, tooManyFutureAppointments } from "../http/errors";
import { describeError } from "../log";
import { findOrCreateClientByPhone } from "../repos/clients";
import {
  businessRecipients,
  markNotification,
  queueNotifications,
  wasConfirmationSent,
  type NewNotification,
} from "../repos/notifications";
import { loadCatalog, type BusinessRow, type Catalog } from "../repos/public";
import { enforceRateLimit } from "../security/rate-limit";
import { buildAvailability, loadWindow, selectProfessionals } from "./availability";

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
  };
}

type Agendas = Awaited<ReturnType<typeof loadWindow>>;

/**
 * Anticipación y horario del inicio pedido (422). Devuelve los profesionales libres, ordenados por
 * menor carga del día; la lista vacía significa que el hueco está tomado.
 */
function freeProfessionals(
  business: BusinessRow,
  service: CatalogService,
  agendas: Agendas,
  startsAt: Date,
  now: Date,
): string[] {
  const { timeZone } = business;
  const check = checkStart({ now, timeZone, service, settings: business, professionals: agendas }, startsAt);
  if (!check.ok) {
    if (check.reason === "outside_window") throw outsideBookingWindow();
    if (check.reason === "outside_hours") throw outsideWorkingHours();
    return [];
  }
  const day = dayInZone(startsAt, timeZone);
  return rankByLoad(
    agendas,
    check.professionalIds,
    startOfDayInZone(day, timeZone),
    startOfDayInZone(day, timeZone, 1),
  );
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
  return toDto(business, booked, service, pro, Boolean(input.client.email));
}

type Appointment = typeof appointment.$inferSelect;

type Outcome =
  | { kind: "taken" }
  | { kind: "repeated"; row: Appointment; pro: Professional }
  | { kind: "created"; row: Appointment; pro: Professional; queued: Queued[] };

interface Queued extends NewNotification {
  id: string;
}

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
      const rows = notificationRows(business.id, row.id, row.clientEmail, recipients);
      const ids = await queueNotifications(rows, tx);
      const queued = rows.map((r) => ({ ...r, id: ids.find((i) => i.dedupeKey === r.dedupeKey)!.id }));
      return { kind: "created", row, pro: { id: professionalId, displayName }, queued };
    }
    throw new NoRoom();
  }).catch((error) => {
    if (error instanceof NoRoom) return { kind: "taken" } as const;
    throw error;
  });
}

function notificationRows(
  businessId: string,
  appointmentId: string,
  clientEmail: string | null,
  recipients: string[],
): NewNotification[] {
  const base = { businessId, appointmentId };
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

const formatWhen = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("es-AR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);

/** El turno ya está guardado: un email que falla queda como `fallido` y no rompe la reserva. */
async function deliver(queued: Queued, message: EmailMessage): Promise<boolean> {
  try {
    let failure: string | null = null;
    try {
      await emailSender().send(message);
    } catch (error) {
      failure = describeError(error).slice(0, 500);
      console.error(`[reserva] no se pudo enviar un email (${queued.kind}) | ${failure}`);
    }
    await markNotification(queued.id, failure);
    return failure === null;
  } catch (error) {
    console.error(`[reserva] no se pudo registrar un envío | ${describeError(error)}`);
    return false;
  }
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
    const sent = outcome.row.clientEmail ? await wasConfirmationSent(business.id, outcome.row.id) : false;
    return toDto(business, outcome.row, service, outcome.pro, sent);
  }

  const { row, pro, queued } = outcome;
  const data: BookingEmailData = {
    businessName: business.name,
    serviceName: service.name,
    professionalName: pro.displayName,
    when: formatWhen(row.startsAt, business.timeZone),
    durationMin: row.durationMin,
    priceCents: business.showPrices ? row.priceCents : null,
    address: business.address,
    phone: business.phone ?? business.whatsapp,
    cancelLimitHours: business.cancelLimitHours,
  };
  const results = await Promise.all(
    queued.map(async (item) => {
      const isClient = item.kind === "confirmacion";
      const message = isClient
        ? bookingConfirmationEmail(item.toEmail, data, business.contactEmail ?? undefined)
        : newBookingEmail(item.toEmail, {
            ...data,
            clientName: row.clientName,
            clientPhone: normalizeArPhone(input.client.phone)!,
            comment: input.comment ?? null,
          });
      const sent = await deliver(item, message);
      return isClient && sent;
    }),
  );
  return toDto(business, row, service, pro, results.includes(true));
}
