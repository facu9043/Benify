import { z } from "zod";
import { businessCategories } from "./business";
import { inputText } from "./common";

export type BusinessCategory = (typeof businessCategories)[number];

/** Sin espacios y en minúsculas: así se guarda y se compara (CL-I08). */
const email = inputText()
  .toLowerCase()
  .pipe(z.email("Ingresá un email válido.").max(254));
const reason = inputText({ multiline: true }).min(5, "Escribí el motivo (5 caracteres o más).").max(1000);

export const accessRequestSchema = z.strictObject({
  name: inputText().min(2, "Escribí tu nombre y apellido.").max(80),
  email,
  businessName: inputText().min(2, "Escribí el nombre de tu negocio.").max(80),
  category: z.enum(businessCategories, "Elegí un rubro."),
  /** Trampa anti-bots: la pantalla la manda vacía. Con contenido, se responde igual y no se guarda. */
  website: z.string().max(2000).optional(),
});

/** No es estricto a propósito: un `email` de más se ignora (CA-09.3). */
export const activateInvitationSchema = z.object({
  name: inputText().min(1, "Escribí tu nombre.").max(80),
  password: z
    .string()
    .min(10, "La contraseña tiene que tener al menos 10 caracteres.")
    .max(128, "La contraseña puede tener hasta 128 caracteres."),
});

export const inviteOwnerSchema = z.strictObject({
  email,
  name: inputText().max(80).optional(),
});

export const reasonSchema = z.strictObject({ reason });

export const accessRequestStatuses = ["nuevo", "invitado", "descartado"] as const;
export type AccessRequestStatus = (typeof accessRequestStatuses)[number];

export type InvitationState = "pendiente" | "vencida" | "aceptada" | "cancelada";
export type SendStatus = "enviado" | "fallido";

export interface OwnerInvitationPreviewDto {
  email: string;
  name: string | null;
  hasAccount: boolean;
  businessName: string | null;
  category: BusinessCategory | null;
}

export interface AccessRequestDto {
  id: string;
  name: string;
  email: string;
  businessName: string;
  category: BusinessCategory;
  status: AccessRequestStatus;
  createdAt: string;
  resolvedAt: string | null;
  discardReason: string | null;
  hasAccount: boolean;
  invitation: { id: string; status: InvitationState; sendStatus: SendStatus; expiresAt: string } | null;
}

export interface AccessRequestListDto {
  counts: Record<AccessRequestStatus, number>;
  items: AccessRequestDto[];
}

export interface PendingInvitationDto {
  id: string;
  email: string;
  name: string | null;
  status: "pendiente" | "vencida";
  sendStatus: SendStatus;
  lastSentAt: string;
  expiresAt: string;
  createdAt: string;
  hasAccount: boolean;
}

export interface PendingInvitationListDto {
  items: PendingInvitationDto[];
}

/** Respuesta de invitar y reenviar: el email ya salió (si no, es 502 `EMAIL_FAILED`). */
export interface SentInvitationDto {
  id: string;
  email: string;
  hasAccount: boolean;
  expiresAt: string;
}
