/**
 * D-36: sin una IP confiable, el límite por IP es un solo contador para toda la plataforma y una
 * persona puede bloquear el login y el registro de todos.
 */
export function assertProductionConfig(env: Record<string, string | undefined> = process.env): void {
  if (env.NODE_ENV === "production" && !env.TRUSTED_IP_HEADER?.trim()) {
    throw new Error(
      "Falta TRUSTED_IP_HEADER: en producción la app no arranca sin el encabezado con la IP real del cliente " +
        "que garantiza el proveedor (ver .env.example).",
    );
  }
}

/**
 * Corta el proceso: si register() solo lanza, `next start` queda escuchando y responde 500 a todo,
 * que parece un arranque correcto para quien lo vigila.
 */
export function enforceProductionConfig(): void {
  try {
    assertProductionConfig();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
