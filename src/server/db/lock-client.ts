import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Conexiones aparte para transacciones que retienen un candado mientras Better Auth escribe por el
 * pool principal: compartiéndolo, varios pedidos esperando el candado podrían dejar sin conexión al
 * que lo tiene y trabarse entre sí.
 */
const globalForLock = globalThis as unknown as { beniLockSql?: postgres.Sql };
const sql = (globalForLock.beniLockSql ??= postgres(process.env.DATABASE_URL!, { max: 3, idle_timeout: 20 }));

export const lockDb = drizzle(sql, { schema });
