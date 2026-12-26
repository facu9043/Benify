import { z } from "zod";
import { findIntervalProblem } from "../domain/schedule";
import { hhmmSchema, inputText, sortOrderSchema, uuidSchema } from "./common";

const fields = {
  displayName: inputText().min(1).max(60),
  active: z.boolean(),
  sortOrder: sortOrderSchema,
};

export const createProfessionalSchema = z.strictObject({
  displayName: fields.displayName,
  active: fields.active.optional(),
  sortOrder: fields.sortOrder.optional(),
});

export const updateProfessionalSchema = z.strictObject(fields).partial();

export const weeklyScheduleSchema = z
  .strictObject({
    weekly: z
      .array(z.strictObject({ weekday: z.number().int().min(0).max(6), start: hhmmSchema, end: hhmmSchema }))
      .max(100),
  })
  .superRefine(({ weekly }, ctx) => {
    const problem = findIntervalProblem(weekly);
    if (!problem) return;
    ctx.addIssue({
      code: "custom",
      path: ["weekly", problem.index],
      message:
        problem.reason === "order"
          ? "El inicio tiene que ser anterior al fin"
          : "Este tramo se superpone con otro del mismo día",
    });
  });

export const professionalServicesSchema = z.strictObject({
  serviceIds: z
    .array(uuidSchema)
    .max(500)
    .transform((ids) => [...new Set(ids)]),
});

export const inviteSchema = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
});

export type CreateProfessionalInput = z.output<typeof createProfessionalSchema>;
export type UpdateProfessionalInput = z.output<typeof updateProfessionalSchema>;
export type WeeklyScheduleInput = z.output<typeof weeklyScheduleSchema>;

export interface ProfessionalDto {
  id: string;
  displayName: string;
  photoUrl: string | null;
  active: boolean;
  sortOrder: number;
  serviceIds: string[];
  hasLogin: boolean;
}

/** `GET /api/v1/invitations/{token}`. */
export interface InvitationPreviewDto {
  businessName: string;
  role: "profesional";
  professionalName: string;
  expiresAt: string;
  /** Email invitado enmascarado, p. ej. `a***@example.com`. */
  emailHint: string;
}
