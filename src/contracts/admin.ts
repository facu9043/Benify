import { z } from "zod";
import type { ExtensionInput, SubscriptionState } from "../domain/subscription-state";
import type { BusinessCategory } from "./owners";
import { daySchema, inputText, uuidSchema } from "./common";

/** Contratos del panel de super-admin (docs/api/etapa-9.md). */

export const ADMIN_PAGE_SIZE = 25;
export const AUDIT_PAGE_SIZE = 50;
export const HISTORY_LIMIT = 100;

const REASON_TOO_SHORT = "Escribí el motivo (5 caracteres o más).";
const REASON_TOO_LONG = "El motivo puede tener hasta 200 caracteres.";
/** Como los demás motivos, admite saltos de línea; cualquier otro carácter de control se rechaza (D-43). */
const reasonText = inputText({ multiline: true }).max(200, REASON_TOO_LONG);
const reason = reasonText.min(5, REASON_TOO_SHORT).prefault("");

const page = z
  .string()
  .regex(/^[1-9]\d{0,8}$/, "Página inválida.")
  .transform(Number)
  .default(1);

export const businessStateFilters = ["todos", "prueba", "activa", "vencida", "suspendida"] as const;
export type BusinessStateFilter = (typeof businessStateFilters)[number];
export const businessSorts = ["vence", "nuevos", "nombre"] as const;
export type BusinessSort = (typeof businessSorts)[number];

export const businessListQuery = z.strictObject({
  q: inputText().max(100).default(""),
  state: z.enum(businessStateFilters).default("todos"),
  sort: z.enum(businessSorts).default("vence"),
  page,
});
export type BusinessListQuery = z.output<typeof businessListQuery>;

const DAYS_MESSAGE = "Ingresá un número entero de 1 a 365.";
const MONTHS_MESSAGE = "Ingresá un número entero de 1 a 24.";
const DATE_MESSAGE = "Elegí una fecha.";

const amount = (max: number, message: string) => z.int(message).min(1, message).max(max, message);
const amountParam = (max: number, message: string) =>
  z.string(message).regex(/^\d{1,4}$/, message).transform(Number).pipe(amount(max, message));
const date = z.iso.date(DATE_MESSAGE);

export const extensionPreviewQuery = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("days"), value: amountParam(365, DAYS_MESSAGE) }),
  z.strictObject({ mode: z.literal("months"), value: amountParam(24, MONTHS_MESSAGE) }),
  z.strictObject({ mode: z.literal("date"), date }),
]);

const confirmation = { reason, expectedCurrentEnd: daySchema, expectedNewEnd: daySchema };

export const extendSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("days"), value: amount(365, DAYS_MESSAGE), ...confirmation }),
  z.strictObject({ mode: z.literal("months"), value: amount(24, MONTHS_MESSAGE), ...confirmation }),
  z.strictObject({ mode: z.literal("date"), date, ...confirmation }),
]);
export type ExtendInput = ExtensionInput & { reason: string; expectedCurrentEnd: string; expectedNewEnd: string };

export const suspendSchema = z.strictObject({ reason });

export const reactivateSchema = z.strictObject({
  reason: reasonText.refine((value) => value === "" || value.length >= 5, REASON_TOO_SHORT).default(""),
});

export const auditTypes = ["todos", "negocios", "invitaciones", "denegados", "super_admin"] as const;
export type AuditType = (typeof auditTypes)[number];

/** Fuera de este rango las fechas no tienen sentido y algunas no entran en la base. */
const auditDay = daySchema.refine((value) => value >= "2000-01-01" && value <= "2999-12-31", "Revisá las fechas.");

export const auditQuery = z.strictObject({
  businessId: uuidSchema.optional(),
  type: z.enum(auditTypes).default("todos"),
  from: auditDay.optional(),
  to: auditDay.optional(),
  page,
});
export type AuditQuery = z.output<typeof auditQuery>;

export interface AdminPersonDto {
  name: string;
  email: string;
}

export interface AdminBusinessItemDto {
  id: string;
  name: string;
  slug: string;
  category: BusinessCategory;
  owner: AdminPersonDto;
  createdAt: string;
  plan: string;
  state: SubscriptionState;
  currentEnd: string;
  daysLeft: number;
  appointmentsLast30Days: number;
}

export interface AdminBusinessListDto {
  items: AdminBusinessItemDto[];
  counts: Record<BusinessStateFilter, number>;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface AuditSnapshotDto {
  state?: string;
  currentEnd?: string;
  email?: string;
  status?: string;
  method?: string;
  path?: string;
}

export interface AuditChangeDto {
  id: number;
  action: string;
  at: string;
  actor: AdminPersonDto | null;
  before: AuditSnapshotDto | null;
  after: AuditSnapshotDto | null;
  reason: string | null;
  /** Los datos de la persona se borraron por antigüedad (DIR-14). Solo viene cuando es así. */
  redacted?: true;
}

export interface AuditItemDto extends AuditChangeDto {
  business: { id: string; name: string } | null;
  target: string | null;
}

export interface AuditListDto {
  items: AuditItemDto[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  businesses: { id: string; name: string }[];
}

export interface AdminBusinessDetailDto {
  business: {
    id: string;
    name: string;
    slug: string;
    publicUrl: string;
    category: BusinessCategory;
    address: string | null;
    phone: string | null;
    whatsapp: string | null;
    instagram: string | null;
    createdAt: string;
  };
  owner: AdminPersonDto;
  subscription: {
    plan: string;
    state: SubscriptionState;
    startedAt: string;
    trialEndsOn: string;
    periodEndsOn: string | null;
    currentEnd: string;
    daysLeft: number;
  };
  activity: {
    activeProfessionals: number;
    appointmentsLast30Days: number;
    lastAppointmentCreatedAt: string | null;
    upcomingConfirmed: number;
  };
  history: AuditChangeDto[];
}

export interface ExtensionPreviewDto {
  currentEnd: string;
  base: string;
  newEnd: string;
  newDaysLeft: number;
  state: SubscriptionState;
  suspended: boolean;
}

export interface SubscriptionChangeDto {
  changed: boolean;
  state: SubscriptionState;
  currentEnd: string;
  daysLeft: number;
}

export type SuspendResultDto =
  | { changed: true; state: "suspendida" }
  | { changed: false; state: "suspendida"; message: string };

export type ReactivateResultDto = (SubscriptionChangeDto & { changed: true }) | { changed: false; message: string };
