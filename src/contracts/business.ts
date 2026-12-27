import { z } from "zod";
import { inputText, nullablePhone, nullableText, nullableWhatsapp, uuidSchema } from "./common";

export const businessCategories = ["barberia", "unas", "pestanas_cejas", "estetica", "peluqueria", "otro"] as const;

const name = inputText().min(2).max(80);
const category = z.enum(businessCategories);
const instagram = inputText()
  .transform((value) => value.replace(/^@/, ""))
  .pipe(z.string().max(30).regex(/^[A-Za-z0-9._]*$/, "Usuario de Instagram inválido"))
  .nullable()
  .transform((value) => (value === "" ? null : value));
const contactEmail = z
  .union([z.literal(""), z.email().max(254)])
  .nullable()
  .transform((value) => (value === "" ? null : value));

const profileFields = {
  description: nullableText(500, { multiline: true }),
  address: nullableText(200),
  phone: nullablePhone,
  whatsapp: nullableWhatsapp,
  instagram,
  contactEmail,
};

export const createBusinessSchema = z
  .strictObject({
    name,
    slug: inputText().max(100),
    category,
    description: profileFields.description.optional(),
    address: profileFields.address.optional(),
    phone: profileFields.phone.optional(),
    whatsapp: profileFields.whatsapp.optional(),
    instagram: profileFields.instagram.optional(),
    contactEmail: profileFields.contactEmail.optional(),
  })
  .refine((value) => Boolean(value.phone || value.whatsapp), {
    path: ["phone"],
    message: "Cargá un teléfono o WhatsApp de contacto",
  });

export const updateBusinessSchema = z
  .strictObject({
    name,
    category,
    ...profileFields,
    slotIntervalMin: z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30), z.literal(60)]),
    bufferMin: z.number().int().min(0).max(120),
    minAdvanceMin: z.number().int().min(0).max(10080),
    maxAdvanceDays: z.number().int().min(1).max(365),
    cancelLimitHours: z.number().int().min(0).max(72),
    reminderEnabled: z.boolean(),
    reminderHoursBefore: z.number().int().min(1).max(72),
    maxFuturePerPhone: z.number().int().min(1).max(20),
    showPrices: z.boolean(),
    onlineBookingEnabled: z.boolean(),
  })
  .partial();

export const brandColorSchema = z.strictObject({
  // Sin `inputText`: no se recorta, y el patrón anclado ya rechaza cualquier otro carácter.
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Usá un color con el formato #RRGGBB")
    .transform((value) => value.toLowerCase()),
});

export const activeBusinessSchema = z.strictObject({ businessId: uuidSchema });

export const slugCheckSchema = z.strictObject({ slug: inputText().max(100) });

export type CreateBusinessInput = z.output<typeof createBusinessSchema>;
export type UpdateBusinessInput = z.output<typeof updateBusinessSchema>;
export type MembershipRole = "dueno" | "profesional";

export interface BusinessDto {
  id: string;
  slug: string;
  name: string;
  category: (typeof businessCategories)[number];
  description: string | null;
  address: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  contactEmail: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  brand: { brandColor: string; brandForeground: string; brandStrong: string; brandContrast: number };
  settings: {
    slotIntervalMin: number;
    bufferMin: number;
    minAdvanceMin: number;
    maxAdvanceDays: number;
    cancelLimitHours: number;
    reminderEnabled: boolean;
    reminderHoursBefore: number;
    maxFuturePerPhone: number;
    showPrices: boolean;
    onlineBookingEnabled: boolean;
  };
  publishedAt: string | null;
  trialEndsAt: string;
  /** Negocio suspendido: el panel queda en solo lectura (D-42). */
  suspended: boolean;
  role: MembershipRole;
}

export interface MeDto {
  /** DIR-08: destino de los textos "Escribinos". */
  supportEmail: string;
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    /** Tras ingresar, quien lo es va a `/admin`. */
    isSuperAdmin: boolean;
    twoFactorEnabled: boolean;
  };
  memberships: { businessId: string; businessName: string; slug: string; role: MembershipRole; suspended: boolean }[];
  activeBusinessId: string | null;
  /** false si el alta de negocio respondería 403 (ver `createBlockedReason`). */
  canCreateBusiness: boolean;
  /** `suspended` → 403 `OWNER_SUSPENDED` (DIR-01); `invitation_required` → 403 `OWNER_INVITATION_REQUIRED`. */
  createBlockedReason: "suspended" | "invitation_required" | null;
  /** Nombre y rubro del pedido de acceso para precargar el alta; null si no hay o si ya tiene negocio. */
  ownerInvitationPrefill: { businessName: string | null; category: (typeof businessCategories)[number] | null } | null;
}

export interface SlugCheckDto {
  slug: string;
  available: boolean;
  reason: "taken" | "reserved" | "invalid" | null;
}
