import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { beniSql?: postgres.Sql };

function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta DATABASE_URL (ver .env.example)");
  return url;
}

const sql = globalForDb.beniSql ?? postgres(connectionString(), { max: 10 });
// También en producción: el Proxy se empaqueta aparte y no debe abrir un segundo pool en el mismo proceso.
globalForDb.beniSql = sql;

export const db = drizzle(sql, { schema });
export { sql };
