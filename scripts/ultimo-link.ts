/** Imprime los links del email más reciente de `.data/outbox`. Uso: npm run ultimo-link -- [destinatario] */
import path from "node:path";
import { latestOutboxLinks } from "../src/server/email/outbox-links";

async function main() {
  const to = process.argv[2];
  const email = await latestOutboxLinks(path.join(process.cwd(), ".data", "outbox"), to);
  if (!email) {
    console.error(to ? `No hay emails para ${to} en .data/outbox.` : "No hay emails en .data/outbox.");
    process.exitCode = 1;
  } else if (email.links.length === 0) {
    console.error(`El último email (para ${email.to}, "${email.subject}") no tiene links.`);
    process.exitCode = 1;
  } else {
    console.error(`Email para ${email.to}: ${email.subject}`);
    console.log(email.links.join("\n"));
  }
}

void main();
