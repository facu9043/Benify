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
if (process.env.NODE_ENV !== "production") globalForDb.beniSql = sql;

export const db = drizzle(sql, { schema });
export { sql };
