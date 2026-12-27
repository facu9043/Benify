/** En local hace de programador de tareas: llama al cron de emails cada 60 s. */
import { config } from "dotenv";

config({ path: ".env.local" });

const base = process.env.BETTER_AUTH_URL;
const secret = process.env.CRON_SECRET;
if (!base || !secret) throw new Error("Faltan BETTER_AUTH_URL o CRON_SECRET (ver .env.example)");
const url = new URL("/api/cron/notifications", base);

async function tick() {
  const time = new Date().toLocaleTimeString("es-AR");
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(300_000),
    });
    console.log(`${time} cron de emails: ${response.status} ${await response.text()}`);
  } catch {
    console.log(`${time} cron de emails: la app no responde en ${url.origin}`);
  }
}

console.log(`Llamando a ${url.href} cada 60 s. Ctrl+C para cortar.`);
void tick();
setInterval(tick, 60_000);
