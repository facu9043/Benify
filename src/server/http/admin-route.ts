import { uuidSchema } from "@/contracts/common";
import { businessNotFound } from "./errors";
import { privateRoute } from "./route";

/** `route` para `/api/v1/admin/*`: toda respuesta, incluidos los errores, es privada (etapa 9 §0). */
export const adminRoute = privateRoute;

/** Un id mal formado se responde igual que un negocio inexistente. Va después del guard. */
export async function businessIdParam(context: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) throw businessNotFound();
  return id;
}
