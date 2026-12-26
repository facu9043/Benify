import { isIP } from "node:net";

/**
 * IP del cliente para los límites (D-36): solo del encabezado que garantiza el proveedor. Si trae
 * una lista, vale la última entrada (la que agregó el proxy; las anteriores las puede inventar el
 * cliente). Sin encabezado, todos comparten un mismo contador.
 */
export function clientIp(request: Request): string {
  const header = process.env.TRUSTED_IP_HEADER?.trim();
  const value = header ? request.headers.get(header)?.split(",").at(-1)?.trim() : undefined;
  return value && isIP(value) ? value : "desconocida";
}
