import { and, asc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db/client";
import { appointment, appointmentChange, business, client, notification, professional, service } from "../db/schema";
import { emailSender, type EmailMessage } from "../email";
import {
  bookingConfirmationEmail,
  businessCancellationEmail,
  businessRescheduleEmail,
  cancellationEmail,
  newBookingEmail,
  reminderEmail,
  rescheduleEmail,
  type BookingEmailData,
} from "../email/templates";
import { appOrigin } from "../env";
import { describeError, redact } from "../log";
import type { NotificationKind } from "../repos/notifications";
import { noticeKey, notifyOwner } from "../repos/owner-notifications";
import { issueManageToken, managePath, revokeManageToken } from "../security/manage-token";

/**
 * Cola de emails del turno (D-53). El envío inmediato y el cron usan el mismo reclamo: una
 * transacción corta toma las filas con `SKIP LOCKED` y las arrienda; se envía afuera y después se
 * marca el resultado. Entrega "al menos una vez": una caída entre enviar y marcar repite el email.
 */

export const RETRY_DELAYS_MIN = [1, 5, 30];
export const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
export const LEASE_MINUTES = 5;
export const BATCH_SIZE = 50;
export const SEND_TIMEOUT_MS = 5000;
/** D-54: emails al cliente por dirección y negocio en 24 h. */
export const CLIENT_DAILY_CAP = 10;
/** D-57: avisos al negocio por turno en 24 h, sumando todos los destinatarios. */
export const BUSINESS_NOTICE_CAP = 10;

export const CLIENT_KINDS: NotificationKind[] = ["confirmacion", "recordatorio", "cancelacion", "reprogramacion"];
const NOTICE_KINDS: NotificationKind[] = [
  "aviso_negocio_nueva",
  "aviso_negocio_cancelacion",
  "aviso_negocio_reprogramacion",
];
const HANDLED_KINDS: NotificationKind[] = [...CLIENT_KINDS, ...NOTICE_KINDS];
/** Solo tienen sentido con el turno todavía confirmado. */
const NEEDS_CONFIRMED: NotificationKind[] = ["confirmacion", "recordatorio", "reprogramacion", "aviso_negocio_nueva"];
const WITH_LINK: NotificationKind[] = ["confirmacion", "recordatorio", "reprogramacion"];

type Row = typeof notification.$inferSelect;
export type DeliveryOutcome = "sent" | "failed" | "skipped";

async function claim(now: Date, ids?: string[]): Promise<Row[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: notification.id })
      .from(notification)
      .where(
        and(
          eq(notification.status, "pendiente"),
          lte(notification.nextAttemptAt, now),
          inArray(notification.kind, HANDLED_KINDS),
          ids ? inArray(notification.id, ids) : undefined,
        ),
      )
      .orderBy(asc(notification.nextAttemptAt))
      .limit(BATCH_SIZE)
      .for("update", { skipLocked: true });
    if (due.length === 0) return [];
    return tx
      .update(notification)
      .set({
        attempts: sql`${notification.attempts} + 1`,
        nextAttemptAt: new Date(now.getTime() + LEASE_MINUTES * 60_000),
      })
      .where(
        inArray(
          notification.id,
          due.map((row) => row.id),
        ),
      )
      .returning();
  });
}

async function loadContext(row: Row) {
  const [found] = await db
    .select({
      appointment,
      business,
      serviceName: service.name,
      professionalName: professional.displayName,
      clientPhone: client.phoneE164,
      clientAnonymizedAt: client.anonymizedAt,
    })
    .from(appointment)
    .innerJoin(business, eq(business.id, appointment.businessId))
    .innerJoin(service, eq(service.id, appointment.serviceId))
    .innerJoin(professional, eq(professional.id, appointment.professionalId))
    .innerJoin(client, eq(client.id, appointment.clientId))
    .where(and(eq(appointment.businessId, row.businessId), eq(appointment.id, row.appointmentId!)));
  if (!found) return null;
  const [change] = row.appointmentChangeId
    ? await db
        .select()
        .from(appointmentChange)
        .where(
          and(eq(appointmentChange.businessId, row.businessId), eq(appointmentChange.id, row.appointmentChangeId)),
        )
    : [];
  return { ...found, change };
}
type Context = NonNullable<Awaited<ReturnType<typeof loadContext>>>;

/** B3 e I12: antes de armar el mensaje se vuelve a mirar el turno. Devuelve el motivo para no enviarlo. */
function obsolete(row: Row, { appointment: turn, business: shop, clientAnonymizedAt }: Context, now: Date): string | null {
  if (clientAnonymizedAt) return "cliente_eliminado";
  if (NEEDS_CONFIRMED.includes(row.kind) && turn.status !== "confirmado") return "turno_cambiado";
  if (row.kind !== "recordatorio" && row.kind !== "reprogramacion") return null;
  if (row.appointmentStartsAt && row.appointmentStartsAt.getTime() !== turn.startsAt.getTime()) return "turno_cambiado";
  if (row.kind === "reprogramacion") return null;
  if (turn.startsAt <= now) return "turno_cambiado";
  return shop.reminderEnabled ? null : "recordatorio_desactivado";
}

async function overClientCap(row: Row, now: Date): Promise<boolean> {
  if (!CLIENT_KINDS.includes(row.kind)) return false;
  const [result] = await db
    .select({ sent: sql<number>`count(*)::int` })
    .from(notification)
    .where(
      and(
        eq(notification.businessId, row.businessId),
        sql`lower(${notification.toEmail}) = ${row.toEmail.toLowerCase()}`,
        inArray(notification.kind, CLIENT_KINDS),
        eq(notification.status, "enviado"),
        gt(notification.sentAt, new Date(now.getTime() - 24 * 60 * 60_000)),
      ),
    );
  return result!.sent >= CLIENT_DAILY_CAP;
}

/** Avisos que una tanda ya dejó salir (o está enviando), por turno. */
type NoticeSlots = Map<string, Set<string>>;

/**
 * Toma un lugar en el tope del turno. Los avisos a varios destinatarios se envían a la vez: los de
 * la tanda se cuentan en memoria y se excluyen de la consulta, así ninguno cuenta dos veces.
 */
async function takeNoticeSlot(row: Row, now: Date, slots: NoticeSlots): Promise<boolean> {
  if (!NOTICE_KINDS.includes(row.kind)) return true;
  const appointmentId = row.appointmentId!;
  const taken = slots.get(appointmentId) ?? new Set<string>();
  slots.set(appointmentId, taken);
  const sent = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.businessId, row.businessId),
        eq(notification.appointmentId, appointmentId),
        inArray(notification.kind, NOTICE_KINDS),
        eq(notification.status, "enviado"),
        gt(notification.sentAt, new Date(now.getTime() - 24 * 60 * 60_000)),
      ),
    );
  // Sin `await` entre contar y anotar: dos envíos de la tanda no pueden tomar el mismo lugar.
  if (sent.filter(({ id }) => !taken.has(id)).length + taken.size >= BUSINESS_NOTICE_CAP) return false;
  taken.add(row.id);
  return true;
}

export function formatWhen(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function buildMessage(row: Row, context: Context, token: string | null): EmailMessage {
  const { appointment: turn, business: shop, change } = context;
  const origin = appOrigin();
  // Un aviso de reprogramación cuenta SU cambio, aunque después haya habido otro (B8).
  const startsAt = change && row.kind === "aviso_negocio_reprogramacion" ? change.newStartsAt : turn.startsAt;
  const data: BookingEmailData = {
    businessName: shop.name,
    serviceName: context.serviceName,
    professionalName: context.professionalName,
    when: formatWhen(startsAt, shop.timeZone),
    durationMin: turn.durationMin,
    priceCents: shop.showPrices ? turn.priceCents : null,
    address: shop.address,
    phone: shop.phone ?? shop.whatsapp,
    cancelLimitHours: shop.cancelLimitHours,
    brand: {
      brandColor: shop.brandColor,
      brandForeground: shop.brandForeground,
      brandStrong: shop.brandStrong,
    },
    logoUrl: shop.logoUrl ? new URL(shop.logoUrl, origin).href : null,
  };
  const staff = { ...data, clientName: turn.clientName, clientPhone: context.clientPhone ?? "" };
  const previousWhen = change ? formatWhen(change.oldStartsAt, shop.timeZone) : data.when;
  const manageUrl = token ? `${origin}${managePath(token)}` : "";
  const replyTo = shop.contactEmail ?? undefined;
  const to = row.toEmail;

  const builders: Partial<Record<NotificationKind, () => EmailMessage>> = {
    confirmacion: () => bookingConfirmationEmail(to, data, replyTo, manageUrl),
    recordatorio: () => reminderEmail(to, data, manageUrl, replyTo),
    cancelacion: () =>
      cancellationEmail(
        to,
        { ...data, cancelledBy: turn.status === "cancelado_por_negocio" ? "negocio" : "cliente" },
        `${origin}/${shop.slug}`,
        replyTo,
      ),
    reprogramacion: () => rescheduleEmail(to, { ...data, previousWhen }, manageUrl, replyTo),
    aviso_negocio_nueva: () => newBookingEmail(to, { ...staff, comment: turn.clientComment }),
    aviso_negocio_cancelacion: () => businessCancellationEmail(to, { ...staff, reason: turn.cancelReason }),
    aviso_negocio_reprogramacion: () => businessRescheduleEmail(to, { ...staff, previousWhen }),
  };
  return { ...builders[row.kind]!(), fromName: `${shop.name} por BENi` };
}

class SendTimeout extends Error {
  override name = "SendTimeout";
}

async function sendWithTimeout(message: EmailMessage) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      emailSender().send(message),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SendTimeout("el proveedor no respondió a tiempo")), SEND_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** `last_error` y logs: sin destinatarios ni links (tampoco el stack, que puede traer el mensaje). */
const sendError = (error: unknown) =>
  (error instanceof Error ? redact(`${error.name}: ${error.message}`) : describeError(error)).slice(0, 500);

async function update(id: string, set: Partial<typeof notification.$inferInsert>, onlyPending = true) {
  await db
    .update(notification)
    .set(set)
    .where(and(eq(notification.id, id), onlyPending ? eq(notification.status, "pendiente") : undefined));
}

/** Ya no se reintenta. Si era un email al cliente, el dueño se entera para reenviarlo (D-79). */
async function giveUp(row: Row, lastError: string) {
  await db.transaction(async (tx) => {
    const failed = await tx
      .update(notification)
      .set({ status: "fallido", lastError, nextAttemptAt: null })
      .where(and(eq(notification.id, row.id), eq(notification.status, "pendiente")))
      .returning({ id: notification.id });
    if (failed.length === 0 || !row.appointmentId || !CLIENT_KINDS.includes(row.kind)) return;
    await notifyOwner(tx, {
      businessId: row.businessId,
      kind: "email_no_enviado",
      data: {},
      sourceKey: noticeKey.emailFailed(row.id),
      appointmentId: row.appointmentId,
    });
  });
}

const skip = (row: Row, cancelReason: string) =>
  update(row.id, { status: "cancelado", cancelReason, nextAttemptAt: null });

async function processRow(row: Row, now: Date, slots: NoticeSlots): Promise<DeliveryOutcome> {
  // Quien la tenía arrendada se cayó después del último intento.
  if (row.attempts > MAX_ATTEMPTS) {
    await giveUp(row, "reintentos agotados");
    return "failed";
  }
  const context = row.appointmentId ? await loadContext(row) : null;
  const reason = context ? obsolete(row, context, now) : "turno_cambiado";
  if (reason || !context) {
    await skip(row, reason ?? "turno_cambiado");
    return "skipped";
  }
  if (await overClientCap(row, now)) {
    await skip(row, "tope_destinatario");
    return "skipped";
  }
  if (!(await takeNoticeSlot(row, now, slots))) {
    await skip(row, "tope_turno");
    return "skipped";
  }
  // B2: cada intento lleva su propio link; si falla, se revoca solo ese.
  const issued = WITH_LINK.includes(row.kind) ? await issueManageToken(context.appointment) : null;
  try {
    await sendWithTimeout(buildMessage(row, context, issued?.token ?? null));
  } catch (error) {
    // Un envío fallido libera su lugar en el tope.
    if (row.appointmentId) slots.get(row.appointmentId)?.delete(row.id);
    const lastError = sendError(error);
    console.error(`[email] no se pudo enviar (${row.kind}, intento ${row.attempts}) | ${lastError}`);
    // Sin respuesta no se sabe si salió: el link queda vivo para no mandar uno muerto.
    if (issued && !(error instanceof SendTimeout)) await revokeManageToken(issued.id);
    const delay = RETRY_DELAYS_MIN[row.attempts - 1];
    if (delay === undefined) await giveUp(row, lastError);
    else await update(row.id, { lastError, nextAttemptAt: new Date(now.getTime() + delay * 60_000) });
    return "failed";
  }
  await update(row.id, { status: "enviado", sentAt: now, lastError: null, nextAttemptAt: null }, false);
  return "sent";
}

/** Nunca lanza: si no se puede registrar, la fila queda arrendada y la retoma el cron. */
async function safeProcess(row: Row, now: Date, slots: NoticeSlots): Promise<DeliveryOutcome> {
  try {
    return await processRow(row, now, slots);
  } catch (error) {
    console.error(`[email] no se pudo procesar (${row.kind}) | ${describeError(error)}`);
    return "failed";
  }
}

/** Envío inmediato, después de confirmar la transacción. La operación nunca falla por un email. */
export async function deliverNow(ids: string[]): Promise<Map<NotificationKind, DeliveryOutcome>> {
  const outcomes = new Map<NotificationKind, DeliveryOutcome>();
  if (ids.length === 0) return outcomes;
  try {
    const now = new Date();
    const rows = await claim(now, ids);
    const slots: NoticeSlots = new Map();
    await Promise.all(
      rows.map(async (row) => {
        outcomes.set(row.kind, await safeProcess(row, now, slots));
      }),
    );
  } catch (error) {
    console.error(`[email] no se pudo tomar la cola | ${describeError(error)}`);
  }
  return outcomes;
}

/** Una corrida del cron: hasta `BATCH_SIZE` filas vencidas, de a una (el tope se cuenta bien). */
export async function processDueNotifications(now = new Date()) {
  const rows = await claim(now);
  const result = { processed: rows.length, sent: 0, failed: 0, skipped: 0 };
  const slots: NoticeSlots = new Map();
  for (const row of rows) result[await safeProcess(row, now, slots)] += 1;
  return result;
}
