import { and, asc, count, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type {
  CancelFutureDto,
  CancelFutureInput,
  ClientFileDto,
  ClientListDto,
  ClientSummaryDto,
  ClientTurnDto,
  UpdateClientInput,
} from "@/contracts/clients";
import { appointmentVersion, OCCUPYING_STATUSES } from "@/domain/appointment-status";
import { clientCan } from "@/domain/panel-permissions";
import { normalizeArPhone, phoneKey } from "@/domain/phone";
import { toZonedIso } from "@/domain/time";
import { db } from "../db/client";
import { appointment, client, manageToken, notification, professional, service } from "../db/schema";
import { ApiError, forbidden, hasFutureAppointments, notFound, pgError, phoneTaken } from "../http/errors";
import { enforceRateLimit } from "../security/rate-limit";
import { cancelAppointment } from "./cancellation";
import { CLIENT_KINDS } from "./notification-queue";
import { foldedSql, loadShop } from "./panel-agenda";
import { lockBookings } from "./panel-appointments";
import type { PanelContext } from "./panel-viewer";

/** Clientes del panel (contrato etapa 8 §5). La sección es solo del dueño (lo exigen las rutas). */

export const PAGE_SIZE = 50;
export const HISTORY_SIZE = 20;
export const LOOKUP_SIZE = 20;
export const ANONYMIZED_NAME = "Cliente eliminado";
export const CANCEL_FUTURE_LIMIT = { max: 10, windowSeconds: 60 * 60 };

const likeText = (value: string) => value.replace(/[\\%_]/g, "\\$&");
/**
 * Clave de búsqueda por nombre: sin mayúsculas, tildes ni diéresis, y con la ñ como n (05.1). La misma
 * tabla se aplica a lo escrito y a la columna. Solo para buscar: el orden alfabético es `foldedSql`.
 * Sin `unaccent`: no es IMMUTABLE y pide una extensión; estas funciones son IMMUTABLE (indexables).
 */
const ACCENTED = "áàäâãåéèëêíìïîóòöôõúùüûýÿñç";
const PLAIN = "aaaaaaeeeeiiiiooooouuuuyync";
const fold = (value: string) =>
  value
    .normalize("NFC")
    .toLocaleLowerCase("es-AR")
    .replace(/./gu, (char) => PLAIN[ACCENTED.indexOf(char)] ?? char);
const searchKey = (column: unknown) => sql<string>`translate(lower(normalize(${column}, NFC)), ${ACCENTED}, ${PLAIN})`;

/** Parte del nombre, o del teléfono si el texto es un número. */
function matches(q: string, name: unknown) {
  const byName = sql`${searchKey(name)} like ${`%${likeText(fold(q))}%`}`;
  if (!/^\+?[\d\s().-]+$/.test(q)) return byName;
  const digits = q.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length < 2) return byName;
  const full = normalizeArPhone(q);
  return or(
    byName,
    full ? eq(client.phoneKey, phoneKey(q)!) : undefined,
    sql`${client.phoneE164} like ${`%${digits}%`}`,
  )!;
}

export async function listClients(businessId: string, q?: string, cursor?: string): Promise<ClientListDto> {
  const key = foldedSql(client.name);
  const rows = await db
    .select({ id: client.id, name: client.name, phone: client.phoneE164, email: client.email })
    .from(client)
    .where(
      and(
        eq(client.businessId, businessId),
        isNull(client.anonymizedAt),
        q ? matches(q, client.name) : undefined,
        // El cursor es un id: así el nombre de nadie viaja en la URL.
        cursor
          ? sql`(${key}, ${client.id}) > (select ${foldedSql(sql`c.name`)}, c.id from client c where c.id = ${cursor} and c.business_id = ${businessId})`
          : undefined,
      ),
    )
    .orderBy(asc(key), asc(client.id))
    .limit(PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE) as ClientSummaryDto[];
  return { clients: page, nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null };
}

/**
 * Buscador del turno manual. Un profesional solo encuentra a quienes tienen turnos con él, y ve el
 * nombre y email de su último turno con cada uno, nunca los de la ficha (02.2, S-3).
 */
export async function lookupClients({ businessId, viewer }: PanelContext, q: string): Promise<ClientSummaryDto[]> {
  if (viewer.role === "dueno") return (await listClients(businessId, q)).clients.slice(0, LOOKUP_SIZE);
  if (!viewer.professionalId) return [];
  const last = db
    .selectDistinctOn([appointment.clientId], {
      clientId: appointment.clientId,
      name: appointment.clientName,
      email: appointment.clientEmail,
    })
    .from(appointment)
    .where(and(eq(appointment.businessId, businessId), eq(appointment.professionalId, viewer.professionalId)))
    .orderBy(appointment.clientId, desc(appointment.startsAt))
    .as("last_turn");
  const rows = await db
    .select({ id: client.id, name: last.name, phone: client.phoneE164, email: last.email })
    .from(last)
    .innerJoin(client, and(eq(client.id, last.clientId), isNull(client.anonymizedAt)))
    .where(and(eq(client.businessId, businessId), matches(q, last.name)))
    .orderBy(asc(foldedSql(last.name)), asc(client.id))
    .limit(LOOKUP_SIZE);
  return rows as ClientSummaryDto[];
}

async function findFile(businessId: string, id: string) {
  const [row] = await db
    .select()
    .from(client)
    .where(and(eq(client.businessId, businessId), eq(client.id, id)));
  if (!row) throw notFound();
  return row;
}

export async function getClientFile(
  { businessId, viewer }: PanelContext,
  id: string,
  historyCursor?: string,
  now = new Date(),
): Promise<ClientFileDto> {
  const file = await findFile(businessId, id);
  const shop = await loadShop(businessId);
  const zoned = (date: Date) => toZonedIso(date, shop.timeZone);
  const summary = {
    id: file.id,
    name: file.name,
    phone: file.phoneE164,
    email: file.email,
    internalNote: file.internalNote,
    createdAt: zoned(file.createdAt),
    anonymizedAt: file.anonymizedAt ? zoned(file.anonymizedAt) : null,
  };
  if (file.anonymizedAt) {
    const can = clientCan(viewer, { anonymized: true, cancellableTurns: 0, openTurns: 0 });
    return { client: summary, counts: null, upcoming: [], history: [], nextHistoryCursor: null, can };
  }

  const ofClient = and(eq(appointment.businessId, businessId), eq(appointment.clientId, file.id));
  const byStatus = await db
    .select({ status: appointment.status, total: count() })
    .from(appointment)
    .where(ofClient)
    .groupBy(appointment.status);
  const of = (status: string) => byStatus.find((row) => row.status === status)?.total ?? 0;

  const turns = () =>
    db
      .select({ turn: appointment, serviceName: service.name, professionalName: professional.displayName })
      .from(appointment)
      .innerJoin(service, eq(service.id, appointment.serviceId))
      .innerJoin(professional, eq(professional.id, appointment.professionalId));
  const toDto = ({ turn, serviceName, professionalName }: Awaited<ReturnType<typeof turns>>[number]): ClientTurnDto => ({
    id: turn.id,
    version: appointmentVersion(turn),
    startsAt: zoned(turn.startsAt),
    endsAt: zoned(turn.endsAt),
    status: turn.status,
    serviceName,
    professionalName,
    clientName: turn.clientName,
    clientEmail: turn.clientEmail,
    cancellable: turn.status === "confirmado" && turn.startsAt > now,
  });

  const isUpcoming = and(eq(appointment.status, "confirmado"), gt(appointment.endsAt, now))!;
  const upcoming = (await turns().where(and(ofClient, isUpcoming)).orderBy(asc(appointment.startsAt))).map(toDto);
  const past = await turns()
    .where(
      and(
        ofClient,
        sql`not (${isUpcoming})`,
        historyCursor
          ? sql`(${appointment.startsAt}, ${appointment.id}) < (select a.starts_at, a.id from appointment a where a.id = ${historyCursor} and a.business_id = ${businessId})`
          : undefined,
      ),
    )
    .orderBy(desc(appointment.startsAt), desc(appointment.id))
    .limit(HISTORY_SIZE + 1);
  const history = past.slice(0, HISTORY_SIZE).map(toDto);

  return {
    client: summary,
    counts: {
      total: byStatus.reduce((sum, row) => sum + row.total, 0),
      attended: of("asistio"),
      noShow: of("no_vino"),
      cancelledByClient: of("cancelado_por_cliente"),
      cancelledByBusiness: of("cancelado_por_negocio"),
    },
    upcoming,
    history,
    nextHistoryCursor: past.length > HISTORY_SIZE ? history.at(-1)!.id : null,
    can: clientCan(viewer, {
      anonymized: false,
      cancellableTurns: upcoming.filter((turn) => turn.cancellable).length,
      openTurns: upcoming.length,
    }),
  };
}

export async function updateClient(context: PanelContext, id: string, input: UpdateClientInput, now = new Date()) {
  const { businessId } = context;
  const file = await findFile(businessId, id);
  if (file.anonymizedAt) throw new ApiError(409, "ACTION_NOT_ALLOWED", "Los datos de este cliente ya se borraron.");
  const phoneE164 = input.phone === undefined ? undefined : normalizeArPhone(input.phone)!;
  const other = async () => {
    const [row] = await db
      .select({ id: client.id })
      .from(client)
      .where(and(eq(client.businessId, businessId), eq(client.phoneKey, phoneKey(input.phone!)!)));
    return row && row.id !== id ? row : undefined;
  };
  if (input.phone !== undefined) {
    const found = await other();
    if (found) throw phoneTaken(found.id);
  }
  try {
    await db
      .update(client)
      .set({ name: input.name, phoneE164, email: input.email, internalNote: input.internalNote, updatedAt: now })
      .where(and(eq(client.id, file.id), isNull(client.anonymizedAt)));
  } catch (error) {
    if (pgError(error)?.code !== "23505") throw error;
    const found = await other();
    if (!found) throw error;
    throw phoneTaken(found.id);
  }
  return getClientFile(context, id, undefined, now);
}

export async function cancelFutureTurns(
  { businessId, viewer }: PanelContext,
  clientId: string,
  input: CancelFutureInput,
  now = new Date(),
): Promise<CancelFutureDto> {
  await findFile(businessId, clientId);
  const wanted = new Map(input.appointments.map((item) => [item.id, item.version]));
  const own = await db
    .select({ id: appointment.id })
    .from(appointment)
    .where(
      and(
        eq(appointment.businessId, businessId),
        eq(appointment.clientId, clientId),
        inArray(appointment.id, [...wanted.keys()]),
      ),
    )
    .orderBy(asc(appointment.startsAt));
  // Un turno de otra ficha (o de otro negocio) no se toca: se rechaza el pedido entero.
  if (own.length !== wanted.size) throw notFound();
  await enforceRateLimit(`cancel-future:${viewer.userId}`, CANCEL_FUTURE_LIMIT.max, CANCEL_FUTURE_LIMIT.windowSeconds);

  const result: CancelFutureDto = { requested: wanted.size, cancelled: 0, skipped: [] };
  // De a uno: cada turno se cancela en su transacción y el tope de emails (D-54) se cuenta bien.
  for (const { id } of own) {
    try {
      const { changed } = await cancelAppointment(businessId, id, "negocio", input.reason ?? null, {
        now,
        expectedVersion: wanted.get(id),
        onlyNotStarted: true,
        authorize: () => {
          if (viewer.role !== "dueno") throw forbidden();
        },
      });
      if (changed) result.cancelled += 1;
      else result.skipped.push({ id, reason: "cancelled" });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      const reason = (error.extra?.reason as "cancelled" | "started" | "finished" | undefined) ?? "changed";
      result.skipped.push({ id, reason });
    }
  }
  return result;
}

/**
 * D-67 (HU-PAN-08): borra los datos personales del cliente en una sola transacción y conserva fecha,
 * servicio, profesional, precio y estado. No se deshace.
 */
export async function anonymizeClient({ businessId, viewer }: PanelContext, id: string, now = new Date()) {
  const shop = await loadShop(businessId);
  const anonymizedAt = await db.transaction(async (tx) => {
    // Mientras tanto no entra ninguna reserva ni reprogramación de este negocio.
    await lockBookings(tx, businessId);
    const [file] = await tx
      .select()
      .from(client)
      .where(and(eq(client.businessId, businessId), eq(client.id, id)))
      .for("update");
    if (!file) throw notFound();
    if (file.anonymizedAt) return file.anonymizedAt;
    const ofClient = and(eq(appointment.businessId, businessId), eq(appointment.clientId, id));
    const turns = await tx.select().from(appointment).where(ofClient).for("update");
    const open = turns.some(
      (turn) => (OCCUPYING_STATUSES as readonly string[]).includes(turn.status) && turn.endsAt > now,
    );
    if (open) throw hasFutureAppointments();

    await tx
      .update(client)
      .set({
        name: ANONYMIZED_NAME,
        phoneE164: null,
        email: null,
        internalNote: null,
        anonymizedAt: now,
        anonymizedBy: viewer.userId,
        updatedAt: now,
      })
      .where(eq(client.id, id));
    if (turns.length === 0) return now;
    const ids = turns.map((turn) => turn.id);
    await tx
      .update(appointment)
      .set({ clientName: ANONYMIZED_NAME, clientEmail: null, clientComment: null, cancelReason: null, updatedAt: now })
      .where(ofClient);
    const ofTurns = and(eq(notification.businessId, businessId), inArray(notification.appointmentId, ids));
    await tx
      .update(notification)
      .set({ status: "cancelado", cancelReason: "cliente_eliminado", nextAttemptAt: null })
      .where(and(ofTurns, eq(notification.status, "pendiente")));
    await tx
      .update(notification)
      .set({ toEmail: "", lastError: null, providerMessageId: null })
      .where(and(ofTurns, inArray(notification.kind, CLIENT_KINDS)));
    await tx.delete(manageToken).where(and(eq(manageToken.businessId, businessId), inArray(manageToken.appointmentId, ids)));
    return now;
  });
  return { anonymizedAt: toZonedIso(anonymizedAt, shop.timeZone) };
}
