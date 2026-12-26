import type { MembershipRole } from "@/contracts/business";
import { uuidSchema } from "@/contracts/common";
import { auth } from "../auth";
import { findMembership } from "../repos/membership";
import { forbidden, noActiveBusiness, notFound, unauthenticated } from "./errors";

export interface SessionContext {
  sessionId: string;
  activeBusinessId: string | null;
  user: { id: string; name: string; email: string; emailVerified: boolean };
}

export interface MembershipContext extends SessionContext {
  businessId: string;
  role: MembershipRole;
  professionalId: string | null;
}

export async function requireSession(request: Request): Promise<SessionContext> {
  const data = await auth.api.getSession({ headers: request.headers });
  if (!data) throw unauthenticated();
  const { id, name, email, emailVerified } = data.user;
  return {
    sessionId: data.session.id,
    activeBusinessId: data.session.activeBusinessId ?? null,
    user: { id, name, email, emailVerified },
  };
}

/** El negocio sale siempre de la sesión y de una membresía vigente, nunca del cliente. */
export async function requireMembership(
  request: Request,
  options: { roles?: readonly MembershipRole[] } = {},
): Promise<MembershipContext> {
  const session = await requireSession(request);
  if (!session.activeBusinessId) throw noActiveBusiness();
  const membership = await findMembership(session.activeBusinessId, session.user.id);
  if (!membership) throw noActiveBusiness();
  if (options.roles && !options.roles.includes(membership.role)) throw forbidden();
  return {
    ...session,
    businessId: session.activeBusinessId,
    role: membership.role,
    professionalId: membership.professionalId,
  };
}

export const OWNER = { roles: ["dueno"] } as const;

/** Un id mal formado se responde igual que uno inexistente. */
export async function idParam(context: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) throw notFound();
  return id;
}
