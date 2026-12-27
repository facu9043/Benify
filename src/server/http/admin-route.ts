import { uuidSchema } from "@/contracts/common";
import { businessNotFound } from "./errors";
import { route, type RouteOptions } from "./route";

/** `route` para `/api/v1/admin/*`: toda respuesta, incluidos los errores, es privada (etapa 9 §0). */
export function adminRoute<Context = unknown>(
  handler: (request: Request, context: Context) => Promise<Response>,
  options: RouteOptions = {},
) {
  const wrapped = route(handler, options);
  return async (request: Request, context: Context): Promise<Response> => {
    const response = await wrapped(request, context);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}

/** Un id mal formado se responde igual que un negocio inexistente. Va después del guard. */
export async function businessIdParam(context: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) throw businessNotFound();
  return id;
}
