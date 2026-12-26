/**
 * Piso de tiempo para respuestas que no pueden delatar por qué camino se fue (CA-02.2, CA-11.1):
 * el resultado, o el error, sale recién cuando pasaron `ms` desde que empezó.
 */
export async function withMinDuration<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const floor = new Promise<void>((resolve) => setTimeout(resolve, ms));
  try {
    return await work();
  } finally {
    await floor;
  }
}
