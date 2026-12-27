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

/**
 * Red de una IP ya validada por `clientIp`: /24 en IPv4 y /64 en IPv6 (D-64). Una IPv4 escrita como
 * IPv6 (`::ffff:a.b.c.d`) es esa IPv4: si no, todas compartirían el mismo /64.
 */
export function clientNetwork(ip: string): string {
  const version = isIP(ip);
  if (version === 4) return `${ip.split(".").slice(0, 3).join(".")}.0/24`;
  if (version !== 6) return ip;
  // La URL deja la forma canónica: minúsculas, sin ceros de más y con la IPv4 final en hexadecimal.
  const canonical = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") {
    const high = parseInt(groups[6]!, 16);
    const low = parseInt(groups[7]!, 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.0/24`;
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
