import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { urlAs } from "./roles-url";

config({ path: ".env.local" });

export default async function setup() {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) throw new Error("Falta TEST_DATABASE_URL (ver .env.example)");
  const url = new URL(raw);
  const dbName = url.pathname.slice(1);
  if (!/^[a-z0-9_]*test[a-z0-9_]*$/.test(dbName)) {
    throw new Error(`Por seguridad la base de pruebas debe llevar "test" en el nombre (recibido: ${dbName})`);
  }

  const adminUrl = new URL(raw);
  adminUrl.pathname = "/postgres";
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE "${dbName}" OWNER beni_owner`);
  } finally {
    await admin.end();
  }

  const sql = postgres(urlAs(raw, "beni_owner"), { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
  } finally {
    await sql.end();
  }
}
