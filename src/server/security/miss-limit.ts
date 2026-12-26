/**
 * D-48: tope de respuestas 404 del Proxy por IP. En memoria y por proceso (contar en la base
 * sumaría una escritura por cada dirección inventada, que es la carga que se quiere evitar).
 * Ventana fija.
 */
export const MISS_LIMIT = { max: 60, windowMs: 60_000 };
const MAX_TRACKED_IPS = 10_000;

export function createMissLimiter({ now = Date.now, maxKeys = MAX_TRACKED_IPS } = {}) {
  const windows = new Map<string, { count: number; resetsAt: number }>();

  /**
   * Anota un pedido que puede terminar en 404. Si la IP ya llegó al tope devuelve cuántos segundos
   * esperar. Se anota antes de consultar, para que una ráfaga en paralelo no pase de largo; si la
   * dirección resulta existir, `refund` lo descuenta.
   */
  function take(key: string): { retryAfter: number } | { refund: () => void } {
    const time = now();
    let window = windows.get(key);
    if (!window || window.resetsAt <= time) {
      windows.delete(key);
      // Lleno: sale la ventana más vieja.
      if (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
      window = { count: 0, resetsAt: time + MISS_LIMIT.windowMs };
      windows.set(key, window);
    }
    if (window.count >= MISS_LIMIT.max) return { retryAfter: Math.max(1, Math.ceil((window.resetsAt - time) / 1000)) };
    window.count += 1;
    const taken = window;
    return { refund: () => void (taken.count -= 1) };
  }
  return take;
}
