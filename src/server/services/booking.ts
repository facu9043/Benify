import { createHmac, randomUUID } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import type { CreatePublicAppointmentInput, PublicAppointmentDto } from "@/contracts/public";
import { checkStart, rankByLoad } from "@/domain/availability";
import { isArMobile, normalizeArPhone, phoneKey } from "@/domain/phone";
import { dayInZone, startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, client, professional } from "../db/schema";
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

/** Respuesta del honeypot: parece un alta, no escribe ni envía nada. */
export async function fakeAppointment(business: BusinessRow, input: CreatePublicAppointmentInput) {
  const { service, professionals } = selectProfessionals(
    await loadCatalog(business.id),
    input.serviceId,
    input.professionalId,
  );
  const pro = professionals[0];
  if (!pro) throw outsideWorkingHours();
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
  const { timeZone } = business;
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
    if (!created && sameName(found.name, input.client.name)) {
      const [repeated] = await tx
        .select({ row: appointment, pro: { id: professional.id, displayName: professional.displayName } })
        .from(appointment)
        .innerJoin(professional, eq(professional.id, appointment.professionalId))
        .where(
          and(
            ofClient,
            eq(appointment.serviceId, service.id),
            eq(appointment.startsAt, input.startsAt),
            input.professionalId === "any" ? undefined : eq(appointment.professionalId, input.professionalId),
          ),
        )
        .limit(1);
      if (repeated) return { kind: "repeated", ...repeated };
    }

    const future = await tx
      .select({ id: appointment.id })
      .from(appointment)
      .where(and(ofClient, gt(appointment.startsAt, now)));
    if (future.length >= business.maxFuturePerPhone) throw tooManyFutureAppointments();

    const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays, tx);
    const check = checkStart({ now, timeZone, service, settings: business, professionals: agendas }, input.startsAt);
    if (!check.ok) {
      if (check.reason === "outside_window") throw outsideBookingWindow();
      if (check.reason === "outside_hours") throw outsideWorkingHours();
      throw new NoRoom();
    }

    if (!created) {
      // Nombre y email se actualizan si vienen; el teléfono de la ficha se conserva (D-39).
      await tx
        .update(client)
        .set({ name: input.client.name, ...(input.client.email && { email: input.client.email }), updatedAt: new Date() })
        .where(and(eq(client.businessId, business.id), eq(client.id, found.id)));
    }

    const day = dayInZone(input.startsAt, timeZone);
    const ranked = rankByLoad(
      agendas,
      check.professionalIds,
      startOfDayInZone(day, timeZone),
      startOfDayInZone(day, timeZone, 1),
    );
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
      const rows = notificationRows(business.id, row.id, input.client.email, recipients);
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

const sameName = (a: string, b: string) => a.toLocaleLowerCase("es-AR") === b.toLocaleLowerCase("es-AR");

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

  if (outcome.kind === "taken") {
    const agendas = await loadWindow(business, professionals, now, business.maxAdvanceDays);
    const day = dayInZone(input.startsAt, business.timeZone);
    throw slotTaken(buildAvailability(business, service.durationMin, agendas, now, day, 1));
  }
  if (outcome.kind === "repeated") {
    const sent = input.client.email ? await wasConfirmationSent(business.id, outcome.row.id) : false;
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
            clientName: input.client.name,
            clientPhone: normalizeArPhone(input.client.phone)!,
            comment: input.comment ?? null,
          });
      const sent = await deliver(item, message);
      return isClient && sent;
    }),
  );
  return toDto(business, row, service, pro, results.includes(true));
}
