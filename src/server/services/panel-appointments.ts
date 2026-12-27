import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type {
  ChangedAppointmentDto,
  CreatedAppointmentDto,
  CreatePanelAppointmentInput,
  MoveAppointmentInput,
} from "@/contracts/agenda";
import { admitsAttendance, appointmentVersion, OCCUPYING_STATUSES } from "@/domain/appointment-status";
import { canSeeAppointment, type PanelViewer } from "@/domain/panel-permissions";
import { overlapping, withinWorkingHours } from "@/domain/panel-slot";
import { canDeleteTimeOff } from "@/domain/time-off";
import { addDays, dayInZone, startOfDayInZone, toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import {
  appointment,
  appointmentChange,
  client,
  manageToken,
  professional,
  service,
  serviceProfessional,
  timeOff,
  weeklySchedule,
} from "../db/schema";
import {
  actionNotAllowed,
  ApiError,
  appointmentChanged,
  forbidden,
  notFound,
  outsidePanelWindow,
  outsideScheduleNeedsConfirm,
  overTimeOff,
  panelSlotTaken,
  pgError,
  validationError,
} from "../http/errors";
import { findOrCreateClientByPhone } from "../repos/clients";
import { cancelPendingNotifications, queueNotifications } from "../repos/notifications";
import type { BusinessRow } from "../repos/public";
import { tokenExpiry } from "../security/manage-token";
import { enforceRateLimit } from "../security/rate-limit";
import { cancelAppointment } from "./cancellation";
import { deliverNow } from "./notification-queue";
import { assertVisible, getAppointmentDetail, loadShop } from "./panel-agenda";
import type { PanelContext } from "./panel-viewer";
import { reminderRow } from "./reminders";

/** Escrituras del panel sobre turnos (contrato etapa 8 §4). Las rutas invalidan la página pública. */

export const MAX_DAYS_AHEAD = 365;
/** Hasta cuándo el mismo pedido de alta se toma como reintento (02.12). */
export const REPEAT_WINDOW_MINUTES = 10;
/** D-70: turnos cargados a mano por negocio y por hora. */
export const MANUAL_PER_HOUR = 60;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** El mismo candado que la reserva y la reprogramación por link: las altas pasan de a una. */
export const lockBookings = (tx: Tx, businessId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"booking:" + businessId}, 0))`);

async function findPro(tx: Tx, businessId: string, id: string) {
  const [row] = await tx
    .select()
    .from(professional)
    .where(and(eq(professional.businessId, businessId), eq(professional.id, id)));
  if (!row) throw notFound();
  if (!row.active) {
    throw validationError({ professionalId: "Ese profesional está inactivo: no admite turnos nuevos" }, undefined, 422);
  }
  return row;
}

async function assertDoes(tx: Tx, businessId: string, serviceId: string, professionalId: string) {
  const [link] = await tx
    .select({ id: serviceProfessional.serviceId })
    .from(serviceProfessional)
    .where(
      and(
        eq(serviceProfessional.businessId, businessId),
        eq(serviceProfessional.serviceId, serviceId),
        eq(serviceProfessional.professionalId, professionalId),
      ),
    );
  if (!link) throw validationError({ professionalId: "Ese profesional no hace este servicio" });
}

interface Placement {
  professional: { id: string; displayName: string };
  startsAt: Date;
  durationMin: number;
  allowOverTimeOff?: boolean;
  allowOutsideHours?: boolean;
  /** Al mover, el propio turno no ocupa lugar. */
  excludeId?: string;
}

/**
 * Reglas del horario en el panel: ventana, superposición (no se puede forzar), bloqueos y horario de
 * atención (se pueden confirmar). Devuelve el fin del turno y hasta cuándo ocupa.
 */
async function checkPlacement(tx: Tx, shop: BusinessRow, viewer: PanelViewer, place: Placement, now: Date) {
  const zone = shop.timeZone;
  const { startsAt, professional: pro } = place;
  const today = dayInZone(now, zone);
  if (startsAt < startOfDayInZone(today, zone) || startsAt >= startOfDayInZone(addDays(today, MAX_DAYS_AHEAD), zone, 1)) {
    throw outsidePanelWindow();
  }
  const endsAt = new Date(startsAt.getTime() + place.durationMin * 60_000);
  const occupiedUntil = new Date(endsAt.getTime() + shop.bufferMin * 60_000);

  const [clash] = await tx
    .select({ clientName: appointment.clientName, startsAt: appointment.startsAt, endsAt: appointment.endsAt })
    .from(appointment)
    .where(
      and(
        eq(appointment.businessId, shop.id),
        eq(appointment.professionalId, pro.id),
        inArray(appointment.status, [...OCCUPYING_STATUSES]),
        place.excludeId ? ne(appointment.id, place.excludeId) : undefined,
        lt(appointment.startsAt, occupiedUntil),
        gt(appointment.occupiedUntil, startsAt),
      ),
    )
    .orderBy(asc(appointment.startsAt))
    .limit(1);
  if (clash) {
    const hour = new Intl.DateTimeFormat("es-AR", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    throw panelSlotTaken(
      { clientName: clash.clientName, startsAt: toZonedIso(clash.startsAt, zone), endsAt: toZonedIso(clash.endsAt, zone) },
      `Ese horario se pisa con el turno de ${clash.clientName}, de ${hour.format(clash.startsAt)} a ${hour.format(clash.endsAt)}. Elegí otro.`,
    );
  }

  const blocks = overlapping(
    await tx
      .select()
      .from(timeOff)
      .where(
        and(
          eq(timeOff.businessId, shop.id),
          or(isNull(timeOff.professionalId), eq(timeOff.professionalId, pro.id)),
          lt(timeOff.startsAt, endsAt),
          gt(timeOff.endsAt, startsAt),
        ),
      ),
    startsAt,
    endsAt,
  );
  if (blocks.length > 0) {
    // PP-4: el profesional solo pasa por encima de los bloqueos que él mismo puede quitar.
    const allowed = blocks.every((block) => canDeleteTimeOff(viewer, block));
    if (!allowed || !place.allowOverTimeOff) throw overTimeOff(allowed);
  }

  if (!place.allowOutsideHours) {
    const weekly = await tx
      .select()
      .from(weeklySchedule)
      .where(and(eq(weeklySchedule.businessId, shop.id), eq(weeklySchedule.professionalId, pro.id)));
    const rows = weekly.map((row) => ({ weekday: row.weekday, start: row.startTime.slice(0, 5), end: row.endTime.slice(0, 5) }));
    if (!withinWorkingHours(rows, startsAt, endsAt, zone)) throw outsideScheduleNeedsConfirm(pro.displayName);
  }
  return { endsAt, occupiedUntil };
}

/**
 * D-70. Va dentro de la transacción del alta, con el turno ya insertado: cuenta solo las altas que se
 * guardan. Pasado el tope, el error deshace el turno y también la cuenta.
 */
async function countManual(tx: Tx, businessId: string) {
  try {
    await enforceRateLimit(`manual-appointment:${businessId}`, MANUAL_PER_HOUR, 60 * 60, tx);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    throw new ApiError(
      429,
      error.code,
      `Se llegó al máximo de ${MANUAL_PER_HOUR} turnos cargados a mano en una hora. Probá de nuevo más tarde.`,
      undefined,
      error.headers,
    );
  }
}

/** Choque que la base detecta a último momento (otra escritura sin el candado). */
function asSlotTaken(error: unknown): never {
  if (pgError(error)?.code === "23P01") throw panelSlotTaken(null);
  throw error;
}

/**
 * Cliente del turno. Un profesional solo elige por id a quienes tienen turnos con él, y el nombre y el
 * email que no escribe salen de SU último turno con esa persona, no de la ficha (02.2).
 */
async function resolveClient(tx: Tx, businessId: string, viewer: PanelViewer, input: CreatePanelAppointmentInput["client"]) {
  if (!("id" in input)) {
    const { client: file } = await findOrCreateClientByPhone(
      businessId,
      input.phone,
      { name: input.name, email: input.email },
      tx,
    );
    return { clientId: file.id, clientName: input.name, clientEmail: input.email ?? null };
  }
  const [file] = await tx
    .select()
    .from(client)
    .where(and(eq(client.businessId, businessId), eq(client.id, input.id), isNull(client.anonymizedAt)));
  if (!file) throw notFound();
  let base: { name: string; email: string | null } = file;
  if (viewer.role !== "dueno") {
    const [last] = await tx
      .select({ name: appointment.clientName, email: appointment.clientEmail })
      .from(appointment)
      .where(
        and(
          eq(appointment.businessId, businessId),
          eq(appointment.clientId, file.id),
          eq(appointment.professionalId, viewer.professionalId!),
        ),
      )
      .orderBy(desc(appointment.startsAt))
      .limit(1);
    if (!last) throw notFound();
    base = last;
  }
  return {
    clientId: file.id,
    clientName: input.name ?? base.name,
    clientEmail: input.email === undefined ? base.email : input.email,
  };
}

export async function createPanelAppointment(
  context: PanelContext,
  input: CreatePanelAppointmentInput,
  now = new Date(),
): Promise<{ dto: CreatedAppointmentDto; repeated: boolean }> {
  const { businessId, viewer } = context;
  if (viewer.role !== "dueno" && input.professionalId !== viewer.professionalId) {
    throw forbidden("Solo podés cargar turnos en tu agenda.");
  }
  const shop = await loadShop(businessId);

  const result = await db
    .transaction(async (tx) => {
      await lockBookings(tx, businessId);
      const pro = await findPro(tx, businessId, input.professionalId);
      const [offered] = await tx
        .select()
        .from(service)
        .where(and(eq(service.businessId, businessId), eq(service.id, input.serviceId)));
      if (!offered) throw notFound();
      if (!offered.active) throw validationError({ serviceId: "Ese servicio está desactivado" }, undefined, 422);
      await assertDoes(tx, businessId, offered.id, pro.id);
      const who = await resolveClient(tx, businessId, viewer, input.client);

      const [repeated] = await tx
        .select({ id: appointment.id })
        .from(appointment)
        .where(
          and(
            eq(appointment.businessId, businessId),
            eq(appointment.clientId, who.clientId),
            eq(appointment.professionalId, pro.id),
            eq(appointment.serviceId, offered.id),
            eq(appointment.startsAt, input.startsAt),
            eq(appointment.status, "confirmado"),
            eq(appointment.source, "manual"),
            eq(appointment.clientName, who.clientName),
            who.clientEmail === null ? isNull(appointment.clientEmail) : eq(appointment.clientEmail, who.clientEmail),
            gt(appointment.createdAt, sql`now() - make_interval(mins => ${REPEAT_WINDOW_MINUTES})`),
          ),
        )
        .limit(1);
      if (repeated) return { id: repeated.id, queued: [], repeated: true };

      const { endsAt, occupiedUntil } = await checkPlacement(
        tx,
        shop,
        viewer,
        {
          professional: pro,
          startsAt: input.startsAt,
          durationMin: offered.durationMin,
          allowOverTimeOff: input.allowOverTimeOff,
          allowOutsideHours: input.allowOutsideHours,
        },
        now,
      );
      const [row] = await tx
        .insert(appointment)
        .values({
          businessId,
          ...who,
          professionalId: pro.id,
          serviceId: offered.id,
          startsAt: input.startsAt,
          endsAt,
          occupiedUntil,
          durationMin: offered.durationMin,
          priceCents: offered.priceCents,
          source: "manual",
          clientComment: input.comment ?? null,
        })
        .returning();
      await countManual(tx, businessId);
      let queued: string[] = [];
      if (row!.clientEmail) {
        const rows = await queueNotifications(
          [
            {
              businessId,
              appointmentId: row!.id,
              appointmentStartsAt: row!.startsAt,
              kind: "confirmacion",
              toEmail: row!.clientEmail,
              dedupeKey: `confirmacion:${row!.id}`,
            },
          ],
          tx,
        );
        queued = rows.map((item) => item.id);
        const reminder = reminderRow(shop, row!, null, now);
        if (reminder) await queueNotifications([reminder], tx);
      }
      return { id: row!.id, queued, repeated: false };
    })
    .catch(asSlotTaken);

  const outcomes = await deliverNow(result.queued);
  const detail = await getAppointmentDetail(context, result.id, now);
  const emailSent = !detail.client.email
    ? null
    : result.repeated
      ? detail.notifications.some((row) => row.kind === "confirmacion" && row.status === "enviado")
      : outcomes.get("confirmacion") === "sent";
  return { dto: { appointment: detail, emailSent }, repeated: result.repeated };
}

async function lockTurn(tx: Tx, businessId: string, id: string) {
  const [turn] = await tx
    .select()
    .from(appointment)
    .where(and(eq(appointment.businessId, businessId), eq(appointment.id, id)))
    .for("update");
  if (!turn) throw notFound();
  return turn;
}

export async function cancelFromPanel(
  context: PanelContext,
  id: string,
  input: { version: string; reason?: string | null },
  now = new Date(),
): Promise<ChangedAppointmentDto> {
  const { businessId, viewer } = context;
  const { changed, emailSent } = await cancelAppointment(businessId, id, "negocio", input.reason ?? null, {
    now,
    expectedVersion: input.version,
    authorize: (turn) => assertVisible(viewer, turn),
  });
  return { appointment: await getAppointmentDetail(context, id, now), changed, emailSent };
}

export async function moveAppointment(
  context: PanelContext,
  id: string,
  input: MoveAppointmentInput,
  now = new Date(),
): Promise<ChangedAppointmentDto> {
  const { businessId, viewer } = context;
  if (viewer.role !== "dueno") throw forbidden();
  const shop = await loadShop(businessId);

  const queued = await db
    .transaction(async (tx) => {
      await lockBookings(tx, businessId);
      const turn = await lockTurn(tx, businessId, id);
      // 03.10 y reintentos: ya está donde se pide.
      if (turn.startsAt.getTime() === input.startsAt.getTime() && turn.professionalId === input.professionalId) {
        return null;
      }
      if (input.version !== appointmentVersion(turn)) throw appointmentChanged();
      if (turn.status.startsWith("cancelado_")) throw actionNotAllowed("cancelled");
      if (turn.status !== "confirmado" || turn.startsAt <= now) throw actionNotAllowed("started");
      const pro = await findPro(tx, businessId, input.professionalId);
      // E8-04: el servicio puede estar desactivado; alcanza con que el profesional lo haga.
      await assertDoes(tx, businessId, turn.serviceId, pro.id);
      const { endsAt, occupiedUntil } = await checkPlacement(
        tx,
        shop,
        viewer,
        {
          professional: pro,
          startsAt: input.startsAt,
          durationMin: turn.durationMin,
          allowOverTimeOff: input.allowOverTimeOff,
          allowOutsideHours: input.allowOutsideHours,
          excludeId: turn.id,
        },
        now,
      );
      await tx
        .update(appointment)
        .set({ startsAt: input.startsAt, endsAt, occupiedUntil, professionalId: pro.id, updatedAt: now })
        .where(eq(appointment.id, turn.id));
      const [change] = await tx
        .insert(appointmentChange)
        .values({
          businessId,
          appointmentId: turn.id,
          oldStartsAt: turn.startsAt,
          newStartsAt: input.startsAt,
          oldProfessionalId: turn.professionalId,
          newProfessionalId: pro.id,
          changedBy: "negocio",
        })
        .returning({ id: appointmentChange.id });
      // D-68: los links del cliente siguen sirviendo, con el vencimiento del horario nuevo.
      await tx
        .update(manageToken)
        .set({ expiresAt: tokenExpiry(endsAt) })
        .where(and(eq(manageToken.appointmentId, turn.id), isNull(manageToken.revokedAt)));
      await cancelPendingNotifications(businessId, turn.id, ["recordatorio", "reprogramacion"], tx);
      if (!turn.clientEmail) return [];
      const rows = await queueNotifications(
        [
          {
            businessId,
            appointmentId: turn.id,
            appointmentChangeId: change!.id,
            appointmentStartsAt: input.startsAt,
            kind: "reprogramacion",
            toEmail: turn.clientEmail,
            dedupeKey: `reprogramacion:${turn.id}:${change!.id}`,
          },
        ],
        tx,
      );
      const reminder = reminderRow(shop, { ...turn, startsAt: input.startsAt }, change!.id, now);
      if (reminder) await queueNotifications([reminder], tx);
      return rows.map((row) => row.id);
    })
    .catch(asSlotTaken);

  const outcomes = await deliverNow(queued ?? []);
  return {
    appointment: await getAppointmentDetail(context, id, now),
    changed: queued !== null,
    emailSent: queued && queued.length > 0 ? outcomes.get("reprogramacion") === "sent" : null,
  };
}

export async function setAttendance(
  context: PanelContext,
  id: string,
  input: { version: string; value: "asistio" | "no_vino" | null },
  now = new Date(),
): Promise<ChangedAppointmentDto> {
  const { businessId, viewer } = context;
  const target = input.value ?? "confirmado";
  const changed = await db
    .transaction(async (tx) => {
      // Quitar un "No vino" vuelve a ocupar el horario: va en fila con las reservas.
      await lockBookings(tx, businessId);
      const turn = await lockTurn(tx, businessId, id);
      if (!canSeeAppointment(viewer, turn)) throw forbidden();
      if (turn.status === target) return false;
      if (input.version !== appointmentVersion(turn)) throw appointmentChanged();
      if (!admitsAttendance(turn.status)) throw actionNotAllowed("cancelled");
      if (turn.startsAt > now) throw actionNotAllowed("not_started");
      await tx.update(appointment).set({ status: target, updatedAt: now }).where(eq(appointment.id, turn.id));
      return true;
    })
    .catch((error: unknown) => {
      if (pgError(error)?.code !== "23P01") throw error;
      throw panelSlotTaken(null, "Ese horario ya tiene otro turno: no se puede cambiar la marca de este.");
    });
  return { appointment: await getAppointmentDetail(context, id, now), changed, emailSent: null };
}
