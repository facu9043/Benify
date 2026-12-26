import { z } from "zod";
import { parseSlug } from "../domain/slug";

export const slugSchema = z
  .string()
  .transform((raw, ctx) => {
    const result = parseSlug(raw);
    if (!result.ok) {
      ctx.addIssue({
        code: "custom",
        message: result.reason === "reserved" ? "SLUG_RESERVED" : "SLUG_FORMAT",
      });
      return z.NEVER;
    }
    return result.slug;
  });

export type Slug = z.infer<typeof slugSchema>;
