import { createBusinessSchema, updateBusinessSchema } from "@/contracts/business";
import { parseSlug } from "@/domain/slug";
import {
  forbidden,
  ownerInvitationRequired,
  ownerSuspended,
  parseInput,
  pgError,
  slugTaken,
  validationError,
} from "@/server/http/errors";
import { OWNER, requireMembership, requireSession } from "@/server/http/guards";
import { readJson, route } from "@/server/http/route";
import { invalidatePublicPage } from "@/server/public-cache";
import { createBusiness, getBusinessDto, getBusinessRow, updateBusiness } from "@/server/repos/business";
import { createBlockedReason } from "@/server/repos/membership";

export const POST = route(async (request) => {
  const session = await requireSession(request);
  if (!session.user.emailVerified) throw forbidden("Confirmá tu email antes de crear el negocio.");
  const blocked = await createBlockedReason(session.user.id);
  if (blocked) throw blocked === "suspended" ? ownerSuspended() : ownerInvitationRequired();
  const input = parseInput(createBusinessSchema, await readJson(request));
  const slug = parseSlug(input.slug);
  if (!slug.ok) {
    if (slug.reason === "reserved") throw slugTaken();
    throw validationError({ slug: "Usá de 3 a 40 letras minúsculas, números o guiones" });
  }
  let businessId: string;
  try {
    businessId = await createBusiness(
      { userId: session.user.id, userName: session.user.name, sessionId: session.sessionId },
      { ...input, slug: slug.slug },
    );
  } catch (error) {
    if (pgError(error)?.constraint_name === "business_slug_lower_uidx") throw slugTaken();
    throw error;
  }
  return Response.json(await getBusinessDto(businessId, "dueno"), { status: 201 });
});

export const GET = route(async (request) => {
  const { businessId, role } = await requireMembership(request, OWNER);
  return Response.json(await getBusinessDto(businessId, role));
});

export const PATCH = route(async (request) => {
  const { businessId, role } = await requireMembership(request, OWNER);
  const patch = parseInput(updateBusinessSchema, await readJson(request));
  if (patch.phone !== undefined || patch.whatsapp !== undefined) {
    const { business } = await getBusinessRow(businessId);
    const phone = patch.phone === undefined ? business.phone : patch.phone;
    const whatsapp = patch.whatsapp === undefined ? business.whatsapp : patch.whatsapp;
    if (!phone && !whatsapp) throw validationError({ phone: "Cargá un teléfono o WhatsApp de contacto" });
  }
  await updateBusiness(businessId, patch);
  invalidatePublicPage(businessId);
  return Response.json(await getBusinessDto(businessId, role));
});
