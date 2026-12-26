import { z } from "zod";
import { inputText, nullableText, sortOrderSchema, uuidSchema } from "./common";

const professionalIds = z
  .array(uuidSchema)
  .max(100)
  .transform((ids) => [...new Set(ids)]);

const fields = {
  name: inputText().min(2).max(80),
  description: nullableText(300, { multiline: true }),
  durationMin: z.number().int().min(5).max(480).multipleOf(5, "La duración va de 5 en 5 minutos"),
  priceCents: z.number().int().min(0).max(2_147_483_647),
  active: z.boolean(),
  sortOrder: sortOrderSchema,
  professionalIds,
};

export const createServiceSchema = z.strictObject({
  name: fields.name,
  description: fields.description.optional(),
  durationMin: fields.durationMin,
  priceCents: fields.priceCents,
  active: fields.active.optional(),
  sortOrder: fields.sortOrder.optional(),
  professionalIds: fields.professionalIds.optional(),
});

export const updateServiceSchema = z.strictObject(fields).partial();

export const serviceProfessionalsSchema = z.strictObject({ professionalIds });

export type CreateServiceInput = z.output<typeof createServiceSchema>;
export type UpdateServiceInput = z.output<typeof updateServiceSchema>;

export interface ServiceDto {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceCents: number;
  active: boolean;
  sortOrder: number;
  professionalIds: string[];
}
