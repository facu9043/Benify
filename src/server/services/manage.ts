import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import {
  MANAGE_TOKEN_PATTERN,
  type ManageAvailabilityQuery,
  type ManageReason,
  type ManageRescheduledDto,
  type ManageRescheduleInput,
  type ManageStatus,
  type ManageViewDto,
} from "@/contracts/manage";
import { isArMobile } from "@/domain/phone";
import { dayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, appointmentChange, business, client, manageToken, professional, service, subscription } from "../db/schema";
import { actionNotAllowed, appointmentChanged, invalidLink, pgError, slotTaken, tooManyFutureAppointments, validationError } from "../http/errors";
import {
  businessRecipients,
  cancelPendingNotifications,
  queueNotifications,
  wasClientEmailSent,
  type NewNotification,
} from "../repos/notifications";
import { noticeKey, notifyOwner } from "../repos/owner-notifications";
import { loadCatalog, type Catalog, type Executor } from "../repos/public";
import { hashToken, issueManageToken, managePath, tokenExpiry } from "../security/manage-token";
import { buildAvailability, loadWindow } from "./availability";
import { cancelAppointment } from "./cancellation";
import { freeProfessionals } from "./free-professionals";
import { deliverNow } from "./notification-queue";
import { closedReasonOf } from "./public-business";
import { reminderRow } from "./reminders";

/** API de gestión por link (contrato §3 y §9). Todo sale del turno al que apunta el token. */

export interface ManageLink {
  tokenId: string;
  businessId: string;
  appointmentId: string;
}

/**
 * Inexistente, revocado, vencido o mal escrito dan la misma respuesta, siempre después de la misma
 * búsqueda por hash.
 */
export async function resolveManageLink(token: string, now = new Date()): Promise<ManageLink> {
  const [row] = await db
    .update(manageToken)
    .set({ lastUsedAt: now })
    .where(
      and(eq(manageToken.tokenHash, hashToken(token)), isNull(manageToken.revokedAt), gt(manageToken.expiresAt, now)),
    )
    .returning({
      tokenId: manageToken.id,
      businessId: manageToken.businessId,
      appointmentId: manageToken.appointmentId,
    });
  if (!row || !MANAGE_TOKEN_PATTERN.test(token)) throw invalidLink();
  return row;
}

async function loadTurn(link: ManageLink, executor: Executor = db) {
  const [found] = await executor
    .select({
      turn: appointment,
      business,
      subscriptionStatus: subscription.status,
      serviceName: service.name,
      professionalName: professional.displayName,
    })
    .from(appointment)
    .innerJoin(business, eq(business.id, appointment.businessId))
    .innerJoin(client, and(eq(client.id, appointment.clientId), isNull(client.anonymizedAt)))
    .leftJoin(subscription, eq(subscription.businessId, appointment.businessId))
    .innerJoin(service, eq(service.id, appointment.serviceId))
    .innerJoin(professional, eq(professional.id, appointment.professionalId))
    .where(and(eq(appointment.businessId, link.businessId), eq(appointment.id, link.appointmentId)));
  if (!found) throw invalidLink();
  return { ...found, catalog: await loadCatalog(link.businessId, executor) };
}
type Loaded = Awaited<ReturnType<typeof loadTurn>>;

/** Con "cualquiera", todos los que hoy hacen el servicio; si no, el del turno si todavía lo hace (I7). */
function candidates(turn: Loaded["turn"], catalog: Catalog): Catalog["professionals"] {
  const ids = catalog.services.find((row) => row.id === turn.serviceId)?.professionalIds ?? [];
  return catalog.professionals.filter(
    (pro) => ids.includes(pro.id) && (turn.professionalAuto || pro.id === turn.professionalId),
  );
}

function evaluate({ turn, business: shop, subscriptionStatus, catalog }: Loaded, now: Date) {
  const cancelDeadline = new Date(turn.startsAt.getTime() - shop.cancelLimitHours * 60 * 60_000);
  const cancelled = turn.status === "cancelado_por_cliente" || turn.status === "cancelado_por_negocio";
  const finished = !cancelled && (turn.status !== "confirmado" || now >= turn.endsAt);
  const bookingOpen = closedReasonOf(shop, subscriptionStatus) === null;
  const cancel = !cancelled && !finished && now < cancelDeadline;
  const reschedule = cancel && bookingOpen && candidates(turn, catalog).length > 0;
  const reason: ManageReason | null = cancelled
    ? "cancelled"
    : finished
      ? "finished"
      : !cancel
        ? "deadline_passed"
        : reschedule
          ? null
          : "unavailable";
  return { actions: { cancel, reschedule }, reason, cancelDeadline, bookingOpen };
}

function toView(loaded: Loaded, now: Date): ManageViewDto {
  const { turn, business: shop } = loaded;
  const { actions, reason, cancelDeadline, bookingOpen } = evaluate(loaded, now);
  const zoned = (date: Date) => toZonedIso(date, shop.timeZone);
  // F8: al cliente no se le dice si el negocio lo marcó como ausente.
  const status: ManageStatus = turn.status === "asistio" || turn.status === "no_vino" ? "realizado" : turn.status;
  return {
    business: {
      slug: shop.slug,
      name: shop.name,
      category: shop.category,
      address: shop.address,
      phone: shop.phone,
      whatsapp: shop.whatsapp && isArMobile(shop.whatsapp) ? shop.whatsapp : null,
      brand: {
        brandColor: shop.brandColor,
        brandForeground: shop.brandForeground,
        brandStrong: shop.brandStrong,
      },
      logoUrl: shop.logoUrl,
      bookingOpen,
    },
    appointment: {
      status,
      clientFirstName: turn.clientName.trim().split(/\s+/)[0] ?? "",
      hasEmail: Boolean(turn.clientEmail),
      service: {
        id: turn.serviceId,
        name: loaded.serviceName,
        durationMin: turn.durationMin,
        priceCents: shop.showPrices ? turn.priceCents : null,
      },
      professional: { id: turn.professionalId, displayName: loaded.professionalName },
      professionalAuto: turn.professionalAuto,
      startsAt: zoned(turn.startsAt),
      endsAt: zoned(turn.endsAt),
      cancelDeadline: zoned(cancelDeadline),
    },
    actions,
    reason,
  };
}

export async function getManageView(link: ManageLink, now = new Date()): Promise<ManageViewDto> {
  return toView(await loadTurn(link), now);
}

export async function getManageAvailability(link: ManageLink, query: ManageAvailabilityQuery, now = new Date()) {
  const loaded = await loadTurn(link);
  const { actions, reason } = evaluate(loaded, now);
  if (!actions.reschedule) throw actionNotAllowed(reason!);
  const { turn, business: shop, catalog } = loaded;
  const agendas = await loadWindow(shop, candidates(turn, catalog), now, shop.maxAdvanceDays, db, turn.id);
  return buildAvailability(shop, turn.durationMin, agendas, now, query.from, query.days);
}

export async function cancelByLink(link: ManageLink, reason: string | null, now = new Date()) {
  await cancelAppointment(link.businessId, link.appointmentId, "cliente", reason, { now, tokenId: link.tokenId });
  return getManageView(link, now);
}

class NoRoom extends Error {}

/**
 * HU-GES-03: un solo UPDATE dentro de la transacción, con el mismo candado que la reserva. Si el
 * hueco no está libre, el turno original queda como estaba.
 */
async function move(link: ManageLink, input: ManageRescheduleInput, now: Date) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"booking:" + link.businessId}, 0))`);
    await tx
      .select({ id: appointment.id })
      .from(appointment)
      .where(and(eq(appointment.businessId, link.businessId), eq(appointment.id, link.appointmentId)))
      .for("update");
    const [alive] = await tx
      .select({ id: manageToken.id })
      .from(manageToken)
      .where(and(eq(manageToken.id, link.tokenId), isNull(manageToken.revokedAt)));
    if (!alive) throw invalidLink();

    const loaded = await loadTurn(link, tx);
    const { turn, business: shop, catalog } = loaded;
    const { actions, reason } = evaluate(loaded, now);
    if (!actions.reschedule) throw actionNotAllowed(reason!);

    const { professionalId: choice, startsAt, expectedStartsAt } = input;
    // BE-2: no se pisa un cambio hecho después de abrir el link. Si el turno ya está en el horario
    // pedido es un reintento (B9), aunque `expectedStartsAt` sea el de antes.
    const current = turn.startsAt.getTime();
    if (current !== startsAt.getTime() && current !== expectedStartsAt.getTime()) throw appointmentChanged();
    if (choice === "any" ? !turn.professionalAuto : choice !== turn.professionalId) {
      throw validationError({ professionalId: "No se puede cambiar de profesional desde el link" }, undefined, 422);
    }
    // B9: repetir el pedido (red caída, doble toque) no genera cambios ni emails.
    if (startsAt.getTime() === turn.startsAt.getTime()) return null;

    const professionals = candidates(turn, catalog).filter((pro) => choice === "any" || pro.id === choice);
    const agendas = await loadWindow(shop, professionals, now, shop.maxAdvanceDays, tx, turn.id);
    const target = { durationMin: turn.durationMin };
    const ranked = freeProfessionals(shop, target, agendas, startsAt, now);
    if (ranked.length === 0) throw new NoRoom();

    const others = await tx
      .select({ id: appointment.id })
      .from(appointment)
      .where(
        and(
          eq(appointment.businessId, shop.id),
          eq(appointment.clientId, turn.clientId),
          eq(appointment.status, "confirmado"),
          gt(appointment.startsAt, now),
          ne(appointment.id, turn.id),
        ),
      );
    if (others.length >= shop.maxFuturePerPhone) throw tooManyFutureAppointments();

    const endsAt = new Date(startsAt.getTime() + turn.durationMin * 60_000);
    let professionalId: string | null = null;
    for (const candidate of ranked) {
      try {
        await tx.transaction(async (savepoint) => {
          const moved = await savepoint
            .update(appointment)
            .set({
              startsAt,
              endsAt,
              occupiedUntil: new Date(endsAt.getTime() + shop.bufferMin * 60_000),
              professionalId: candidate,
              updatedAt: now,
            })
            .where(
              and(
                eq(appointment.id, turn.id),
                eq(appointment.status, "confirmado"),
                eq(appointment.startsAt, turn.startsAt),
              ),
            )
            .returning({ id: appointment.id });
          if (moved.length === 0) throw actionNotAllowed("cancelled");
        });
        professionalId = candidate;
        break;
      } catch (error) {
        if (pgError(error)?.code !== "23P01") throw error;
      }
    }
    if (!professionalId) throw new NoRoom();

    const [change] = await tx
      .insert(appointmentChange)
      .values({
        businessId: shop.id,
        appointmentId: turn.id,
        oldStartsAt: turn.startsAt,
        newStartsAt: startsAt,
        oldProfessionalId: turn.professionalId,
        newProfessionalId: professionalId,
        changedBy: "cliente",
      })
      .returning({ id: appointmentChange.id });
    const changeId = change!.id;

    // F10: el link usado sigue valiendo (hasta el turno nuevo + 7 días); los demás se revocan.
    await tx
      .update(manageToken)
      .set({ revokedAt: now })
      .where(
        and(eq(manageToken.appointmentId, turn.id), ne(manageToken.id, link.tokenId), isNull(manageToken.revokedAt)),
      );
    await tx
      .update(manageToken)
      .set({ expiresAt: tokenExpiry(endsAt) })
      .where(eq(manageToken.id, link.tokenId));
    const issued = await issueManageToken({ id: turn.id, businessId: shop.id, endsAt }, tx);

    await cancelPendingNotifications(shop.id, turn.id, ["recordatorio", "reprogramacion"], tx);

    const base = {
      businessId: shop.id,
      appointmentId: turn.id,
      appointmentChangeId: changeId,
      appointmentStartsAt: startsAt,
    };
    // I11: si cambió el profesional, se enteran el anterior y el nuevo.
    const recipients = await businessRecipients(
      shop.id,
      shop.contactEmail,
      [turn.professionalId, professionalId],
      tx,
    );
    const rows: NewNotification[] = recipients.map((toEmail, index) => ({
      ...base,
      kind: "aviso_negocio_reprogramacion",
      toEmail,
      dedupeKey: `aviso_negocio_reprogramacion:${changeId}:${index}`,
    }));
    if (turn.clientEmail) {
      rows.push({
        ...base,
        kind: "reprogramacion",
        toEmail: turn.clientEmail,
        dedupeKey: `reprogramacion:${turn.id}:${changeId}`,
      });
    }
    const queued = await queueNotifications(rows, tx);
    const reminder = reminderRow(shop, { ...turn, startsAt }, changeId, now);
    if (reminder) await queueNotifications([reminder], tx);

    await notifyOwner(tx, {
      businessId: shop.id,
      kind: "turno_reprogramado_cliente",
      data: {},
      sourceKey: noticeKey.rescheduled(turn.id, changeId),
      appointmentId: turn.id,
    });

    return { token: issued.token, queued };
  });
}

export async function rescheduleByLink(
  link: ManageLink,
  token: string,
  input: ManageRescheduleInput,
  now = new Date(),
): Promise<ManageRescheduledDto> {
  let moved: Awaited<ReturnType<typeof move>>;
  try {
    moved = await move(link, input, now);
  } catch (error) {
    if (!(error instanceof NoRoom)) throw error;
    const { turn, business: shop, catalog } = await loadTurn(link);
    const agendas = await loadWindow(shop, candidates(turn, catalog), now, shop.maxAdvanceDays, db, turn.id);
    const day = dayInZone(input.startsAt, shop.timeZone);
    throw slotTaken(buildAvailability(shop, turn.durationMin, agendas, now, day, 1));
  }

  if (!moved) {
    const loaded = await loadTurn(link);
    const emailSent = await wasClientEmailSent(link.businessId, link.appointmentId, loaded.turn.startsAt);
    return { ...toView(loaded, now), manageUrl: managePath(token), emailSent };
  }

  const outcomes = await deliverNow(moved.queued.map((row) => row.id));
  return {
    ...(await getManageView(link, now)),
    manageUrl: managePath(moved.token),
    emailSent: outcomes.get("reprogramacion") === "sent",
  };
}
