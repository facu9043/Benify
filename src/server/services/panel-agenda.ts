import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { AgendaAppointmentDto, AgendaDto, AgendaQuery, AppointmentDetailDto } from "@/contracts/agenda";
import { appointmentVersion } from "@/domain/appointment-status";
import { appointmentCan, canCreateFor, canSeeAppointment, type PanelViewer } from "@/domain/panel-permissions";
import { overlapping, withinWorkingHours } from "@/domain/panel-slot";
import { addDays, startOfDayInZone, toZonedIso, weekdayOf } from "@/domain/time";
import { db } from "../db/client";
import {
  appointment,
  appointmentChange,
  business,
  client,
  notification,
  professional,
  service,
  serviceProfessional,
  timeOff,
  weeklySchedule,
} from "../db/schema";
import { forbidden, notFound } from "../http/errors";
import type { BusinessRow } from "../repos/public";
import { CLIENT_KINDS } from "./notification-queue";
import { isResendable, notificationState } from "./panel-emails";
import type { PanelContext } from "./panel-viewer";

/** Lecturas del panel: agenda y detalle del turno (contrato etapa 8 §3). */

export async function loadShop(businessId: string): Promise<BusinessRow> {
  const [row] = await db.select().from(business).where(eq(business.id, businessId));
  if (!row) throw notFound();
  return row;
}

const cancelledStatus = (status: string) => status === "cancelado_por_cliente" || status === "cancelado_por_negocio";

export async function getAgenda(context: PanelContext, query: AgendaQuery, now = new Date()): Promise<AgendaDto> {
  const { businessId, viewer } = context;
  const own = viewer.role === "dueno" ? null : viewer.professionalId;
  if (viewer.role !== "dueno") {
    if (query.professionalId && query.professionalId !== own) throw forbidden();
  }
  const only = viewer.role === "dueno" ? (query.professionalId ?? null) : own;
  const nobody = viewer.role !== "dueno" && own === null;

  const shop = await loadShop(businessId);
  const zone = shop.timeZone;
  const dates = Array.from({ length: query.days }, (_, offset) => addDays(query.from, offset));
  const from = startOfDayInZone(query.from, zone);
  const to = startOfDayInZone(query.from, zone, query.days);
  const zoned = (date: Date) => toZonedIso(date, zone);

  const staff = await db
    .select()
    .from(professional)
    .where(eq(professional.businessId, businessId))
    .orderBy(asc(professional.sortOrder), asc(professional.displayName), asc(professional.id));
  if (viewer.role === "dueno" && query.professionalId && !staff.some((pro) => pro.id === query.professionalId)) {
    throw notFound();
  }

  const turns = nobody
    ? []
    : await db
        .select({ turn: appointment, serviceName: service.name })
        .from(appointment)
        .innerJoin(service, eq(service.id, appointment.serviceId))
        .where(
          and(
            eq(appointment.businessId, businessId),
            only ? eq(appointment.professionalId, only) : undefined,
            lt(appointment.startsAt, to),
            gt(appointment.endsAt, from),
          ),
        )
        .orderBy(asc(appointment.startsAt), asc(appointment.id));

  const listed = nobody
    ? []
    : staff.filter(
        (pro) =>
          (only === null || pro.id === only) &&
          (pro.active || turns.some(({ turn }) => turn.professionalId === pro.id && !cancelledStatus(turn.status))),
      );
  const ids = listed.map((pro) => pro.id);

  const weekly = ids.length
    ? await db
        .select()
        .from(weeklySchedule)
        .where(and(eq(weeklySchedule.businessId, businessId), inArray(weeklySchedule.professionalId, staff.map((p) => p.id))))
        .orderBy(asc(weeklySchedule.startTime))
    : [];
  const weeklyOf = (professionalId: string) =>
    weekly
      .filter((row) => row.professionalId === professionalId)
      .map((row) => ({ weekday: row.weekday, start: row.startTime.slice(0, 5), end: row.endTime.slice(0, 5) }));

  // Los turnos que cruzan la medianoche asoman fuera del rango: los bloqueos se buscan con margen.
  const blocks = await db
    .select()
    .from(timeOff)
    .where(
      and(
        eq(timeOff.businessId, businessId),
        lt(timeOff.startsAt, startOfDayInZone(query.from, zone, query.days + 1)),
        gt(timeOff.endsAt, startOfDayInZone(query.from, zone, -1)),
        viewer.role === "dueno"
          ? undefined
          : own
            ? or(isNull(timeOff.professionalId), eq(timeOff.professionalId, own))
            : isNull(timeOff.professionalId),
      ),
    )
    .orderBy(asc(timeOff.startsAt), asc(timeOff.id));

  const issues = new Set(
    turns.length === 0
      ? []
      : (
          await db
            .select({ appointmentId: notification.appointmentId })
            .from(notification)
            .where(
              and(
                eq(notification.businessId, businessId),
                inArray(
                  notification.appointmentId,
                  turns.map(({ turn }) => turn.id),
                ),
                inArray(notification.kind, CLIENT_KINDS),
                or(
                  eq(notification.status, "fallido"),
                  and(eq(notification.status, "cancelado"), eq(notification.cancelReason, "tope_destinatario")),
                ),
              ),
            )
        ).map((row) => row.appointmentId),
  );

  const toDto = ({ turn, serviceName }: (typeof turns)[number]): AgendaAppointmentDto => {
    const confirmed = turn.status === "confirmado";
    const { cancel, move, attendance } = appointmentCan(viewer, turn, now);
    return {
      id: turn.id,
      version: appointmentVersion(turn),
      startsAt: zoned(turn.startsAt),
      endsAt: zoned(turn.endsAt),
      status: turn.status,
      source: turn.source,
      clientName: turn.clientName,
      service: { id: turn.serviceId, name: serviceName, durationMin: turn.durationMin },
      professionalId: turn.professionalId,
      emailIssue: issues.has(turn.id),
      outsideHours: confirmed && !withinWorkingHours(weeklyOf(turn.professionalId), turn.startsAt, turn.endsAt, zone),
      overTimeOff:
        confirmed &&
        overlapping(
          blocks.filter((row) => row.professionalId === null || row.professionalId === turn.professionalId),
          turn.startsAt,
          turn.endsAt,
        ).length > 0,
      can: { cancel, move, attendance },
    };
  };

  const links = await db
    .select({ professionalId: serviceProfessional.professionalId })
    .from(serviceProfessional)
    .innerJoin(service, and(eq(service.id, serviceProfessional.serviceId), eq(service.active, true)))
    .where(eq(serviceProfessional.businessId, businessId));
  const professionals = listed.map((pro) => ({
    id: pro.id,
    displayName: pro.displayName,
    active: pro.active,
    canCreate: canCreateFor(viewer, pro),
  }));

  return {
    timeZone: zone,
    from: query.from,
    days: query.days,
    canCreate: professionals.some((pro) => pro.canCreate),
    hasBookableService: links.some((link) =>
      staff.some((pro) => pro.id === link.professionalId && pro.active && (viewer.role === "dueno" || pro.id === own)),
    ),
    professionals,
    appointments: turns.filter(({ turn }) => !cancelledStatus(turn.status)).map(toDto),
    cancelled: turns.filter(({ turn }) => cancelledStatus(turn.status)).map(toDto),
    timeOff: blocks
      .filter((row) => row.startsAt < to && row.endsAt > from)
      .map((row) => ({
        id: row.id,
        professionalId: row.professionalId,
        startsAt: zoned(row.startsAt),
        endsAt: zoned(row.endsAt),
        kind: row.kind,
      })),
    workingHours: listed.flatMap((pro) =>
      dates.flatMap((date) =>
        weeklyOf(pro.id)
          .filter((row) => row.weekday === weekdayOf(date))
          .map(({ start, end }) => ({ professionalId: pro.id, date, start, end })),
      ),
    ),
  };
}

/** El turno del negocio activo, o 404; si es de otro profesional, 403 (HU-PRF-02). */
export function assertVisible(viewer: PanelViewer, turn: { professionalId: string }) {
  if (!canSeeAppointment(viewer, turn)) throw forbidden();
}

export async function getAppointmentDetail(
  context: PanelContext,
  appointmentId: string,
  now = new Date(),
): Promise<AppointmentDetailDto> {
  const { businessId, viewer } = context;
  const [found] = await db
    .select({ turn: appointment, business, client, service, professional })
    .from(appointment)
    .innerJoin(business, eq(business.id, appointment.businessId))
    .innerJoin(client, eq(client.id, appointment.clientId))
    .innerJoin(service, eq(service.id, appointment.serviceId))
    .innerJoin(professional, eq(professional.id, appointment.professionalId))
    .where(and(eq(appointment.businessId, businessId), eq(appointment.id, appointmentId)));
  if (!found) throw notFound();
  const { turn, business: shop, client: file } = found;
  assertVisible(viewer, turn);
  const zoned = (date: Date) => toZonedIso(date, shop.timeZone);

  const changes = await db
    .select()
    .from(appointmentChange)
    .where(and(eq(appointmentChange.businessId, businessId), eq(appointmentChange.appointmentId, turn.id)))
    .orderBy(asc(appointmentChange.changedAt), asc(appointmentChange.id));
  const names = new Map(
    changes.length === 0
      ? []
      : (
          await db
            .select({ id: professional.id, name: professional.displayName })
            .from(professional)
            .where(eq(professional.businessId, businessId))
        ).map((row) => [row.id, row.name]),
  );

  // Lo anulado porque el turno cambió no se lista (06.5).
  const emails = await db
    .select()
    .from(notification)
    .where(
      and(
        eq(notification.businessId, businessId),
        eq(notification.appointmentId, turn.id),
        inArray(notification.kind, CLIENT_KINDS),
      ),
    )
    .orderBy(asc(notification.scheduledFor), asc(notification.createdAt), asc(notification.id));
  const can = appointmentCan(viewer, turn, now);

  const history =
    viewer.role === "dueno"
      ? null
      : await db
          .select({
            id: appointment.id,
            startsAt: appointment.startsAt,
            status: appointment.status,
            serviceName: service.name,
          })
          .from(appointment)
          .innerJoin(service, eq(service.id, appointment.serviceId))
          .where(
            and(
              eq(appointment.businessId, businessId),
              eq(appointment.clientId, turn.clientId),
              eq(appointment.professionalId, turn.professionalId),
            ),
          )
          .orderBy(desc(appointment.startsAt), desc(appointment.id))
          .limit(20);

  return {
    id: turn.id,
    version: appointmentVersion(turn),
    status: turn.status,
    source: turn.source,
    startsAt: zoned(turn.startsAt),
    endsAt: zoned(turn.endsAt),
    createdAt: zoned(turn.createdAt),
    durationMin: turn.durationMin,
    priceCents: turn.priceCents,
    service: { id: found.service.id, name: found.service.name },
    professional: {
      id: found.professional.id,
      displayName: found.professional.displayName,
      active: found.professional.active,
    },
    client: {
      id: file.id,
      name: turn.clientName,
      phone: file.phoneE164,
      email: turn.clientEmail,
      comment: turn.clientComment,
      anonymizedAt: file.anonymizedAt ? zoned(file.anonymizedAt) : null,
      fileName: viewer.role === "dueno" && file.name !== turn.clientName ? file.name : null,
    },
    cancelledBy: turn.cancelledBy as "cliente" | "negocio" | null,
    cancelledAt: turn.cancelledAt ? zoned(turn.cancelledAt) : null,
    cancelReason: turn.cancelReason,
    changes: changes.map((change) => ({
      changedAt: zoned(change.changedAt),
      changedBy: change.changedBy as "cliente" | "negocio",
      oldStartsAt: zoned(change.oldStartsAt),
      newStartsAt: zoned(change.newStartsAt),
      oldProfessional: names.get(change.oldProfessionalId)!,
      newProfessional: names.get(change.newProfessionalId)!,
    })),
    notifications: emails.flatMap((row) => {
      const status = notificationState(row);
      if (!status) return [];
      return [
        {
          id: row.id,
          kind: row.kind as "confirmacion" | "recordatorio" | "cancelacion" | "reprogramacion",
          status,
          at: zoned(row.sentAt ?? row.scheduledFor),
          canResend: can.resend && status === "no_enviado" && isResendable(row, turn, shop, now),
        },
      ];
    }),
    clientHistory: history?.map((row) => ({ ...row, startsAt: zoned(row.startsAt) })) ?? null,
    can: { cancel: can.cancel, move: can.move, attendance: can.attendance },
  };
}

/** Orden alfabético sin mayúsculas ni tildes (05.1); la ñ sigue siendo otra letra. La búsqueda tiene su clave en panel-clients. */
export const foldedSql = (column: unknown) => sql<string>`translate(lower(${column}), 'áàäâãéèëêíìïîóòöôõúùüû', 'aaaaaeeeeiiiiooooouuuu')`;
