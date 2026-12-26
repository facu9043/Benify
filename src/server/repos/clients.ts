import { and, eq } from "drizzle-orm";
import { normalizeArPhone, PHONE_MESSAGE, phoneKey } from "@/domain/phone";
import { db } from "../db/client";
import { client } from "../db/schema";
import { validationError } from "../http/errors";

export type ClientRow = typeof client.$inferSelect;

type Executor = Pick<typeof db, "select" | "insert">;

/**
 * D-39: busca la ficha por `phone_key` (mismo número con o sin 9) y, si no existe, la crea.
 * Una ficha existente no se modifica: si era `+549…` se conserva así.
 * `data` solo se usa al crear; quien llama valida esos textos con los esquemas de `src/contracts`.
 * Dentro de una transacción hay que pasarle `executor`: con otra conexión no vería lo suyo.
 */
export async function findOrCreateClientByPhone(
  businessId: string,
  phone: string,
  data: { name: string; email?: string | null },
  executor: Executor = db,
): Promise<{ client: ClientRow; created: boolean }> {
  const phoneE164 = normalizeArPhone(phone);
  const key = phoneKey(phone);
  if (!phoneE164 || !key) throw validationError({ phone: PHONE_MESSAGE });

  const find = async () => {
    const [row] = await executor
      .select()
      .from(client)
      .where(and(eq(client.businessId, businessId), eq(client.phoneKey, key)));
    return row;
  };
  const existing = await find();
  if (existing) return { client: existing, created: false };

  const [created] = await executor
    .insert(client)
    .values({ businessId, phoneE164, name: data.name, email: data.email ?? null })
    // Dos reservas simultáneas del mismo número: gana una y la otra lee la ficha ya creada.
    .onConflictDoNothing()
    .returning();
  if (created) return { client: created, created: true };
  return { client: (await find())!, created: false };
}
