import type { MembershipRole } from "@/contracts/business";
import { uuidSchema } from "@/contracts/common";
import { auth } from "../auth";
import { describeError } from "../log";
import { writeAudit } from "../repos/audit";
import { findMembership } from "../repos/membership";
import { clientIp } from "../security/client-ip";
import { enforceRateLimit } from "../security/rate-limit";
import { ApiError, forbidden, noActiveBusiness, notFound, readOnly, twoFactorRequired, unauthenticated } from "./errors";

export interface SessionContext {
  sessionId: string;
  activeBusinessId: string | null;
  user: { id: string; name: string; email: string; emailVerified: boolean };
  isSuperAdmin: boolean;
  twoFactorEnabled: boolean;
}

export interface MembershipContext extends SessionContext {
  businessId: string;
  role: MembershipRole;
  professionalId: string | null;
  suspended: boolean;
}

export async function requireSession(request: Request): Promise<SessionContext> {
  const data = await auth.api.getSession({ headers: request.headers });
  if (!data) throw unauthenticated();
  const { id, name, email, emailVerified } = data.user;
  return {
    sessionId: data.session.id,
    activeBusinessId: data.session.activeBusinessId ?? null,
    user: { id, name, email, emailVerified },
    isSuperAdmin: data.user.isSuperAdmin,
    twoFactorEnabled: Boolean(data.user.twoFactorEnabled),
  };
}

export interface AdminContext {
  userId: string;
  ip: string;
}

/** Tope de registros de rechazos: la auditoría no se puede purgar y los puede provocar cualquiera. */
const DENIED_PER_HOUR = 20;
/** Entre todas las IP (D-64). Pasado este tope se sigue rechazando, pero no se anota el detalle. */
const DENIED_TOTAL_PER_HOUR = 200;
/** La sesión se renueva sola: para administrar vale 12 h desde que se ingresó (D-64). */
const ADMIN_SESSION_MAX_MS = 12 * 60 * 60 * 1000;

async function recordDeniedAdmin(request: Request, userId: string | null) {
  try {
    const ip = clientIp(request);
    await enforceRateLimit(`admin-denied:${ip}`, DENIED_PER_HOUR, 60 * 60);
    // Va después: lo que una IP ya tiene frenado no gasta el tope de todos.
    await enforceRateLimit("admin-denied-global", DENIED_TOTAL_PER_HOUR, 60 * 60);
    await writeAudit({
      actorUserId: userId ?? "anonimo",
      action: "admin.access_denied",
      targetTable: "admin_api",
      targetId: `${request.method} ${new URL(request.url).pathname}`.slice(0, 200),
      ip,
    });
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(`[admin] no se pudo registrar un rechazo | ${describeError(error)}`);
  }
}

/**
 * Super-admin con 2FA (contrato de invitaciones §5). Para cualquier otro, la API no existe (404,
 * CA-03.4). La sesión tiene que haber nacido al verificar el segundo factor: una anterior, creada
 * solo con contraseña, no sirve (CA-03.5). Con más de 12 h hay que volver a ingresar.
 */
export async function requireSuperAdmin(request: Request): Promise<AdminContext> {
  const data = await auth.api.getSession({ headers: request.headers });
  if (!data?.user.isSuperAdmin) {
    await recordDeniedAdmin(request, data?.user.id ?? null);
    throw notFound();
  }
  if (!data.user.twoFactorEnabled) throw twoFactorRequired();
  const expired = Date.now() - data.session.createdAt.getTime() >= ADMIN_SESSION_MAX_MS;
  if (!data.session.twoFactorVerified || expired) throw unauthenticated();
  return { userId: data.user.id, ip: clientIp(request) };
}

/**
 * El negocio sale siempre de la sesión y de una membresía vigente, nunca del cliente.
 *
 * Un negocio suspendido queda en solo lectura: todo pedido que no sea GET/HEAD se rechaza acá.
 * `writes: false` es para un POST que solo calcula y no guarda nada. El fin de la prueba no bloquea.
 * `allowSuspended` es la única excepción (N-7, D-77): leer y marcar los avisos del dueño, que es como
 * se entera de la suspensión. No usar en otra ruta.
 */
export async function requireMembership(
  request: Request,
  options: { roles?: readonly MembershipRole[]; writes?: boolean; allowSuspended?: boolean } = {},
): Promise<MembershipContext> {
  const writes = options.writes ?? !["GET", "HEAD"].includes(request.method);
  const session = await requireSession(request);
  if (!session.activeBusinessId) throw noActiveBusiness();
  const membership = await findMembership(session.activeBusinessId, session.user.id);
  if (!membership) throw noActiveBusiness();
  if (options.roles && !options.roles.includes(membership.role)) throw forbidden();
  const suspended = membership.subscriptionStatus === "suspendida";
  if (writes && suspended && !options.allowSuspended) throw readOnly();
  return {
    ...session,
    businessId: session.activeBusinessId,
    role: membership.role,
    professionalId: membership.professionalId,
    suspended,
  };
}

export const OWNER = { roles: ["dueno"] } as const;

/** Un id mal formado se responde igual que uno inexistente. */
export async function idParam(context: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) throw notFound();
  return id;
}
