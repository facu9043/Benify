/** Lectura de la bandeja local (D-27) para `npm run ultimo-link`. Solo lee. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface OutboxLinks {
  to: string;
  subject: string;
  links: string[];
}

/** Se usa el cuerpo de texto: el HTML trae `&amp;` y comillas. */
export function linksInText(text: string): string[] {
  return [...new Set(text.match(/https?:\/\/[^\s"'<>]+/g) ?? [])];
}

/** El email más nuevo (opcionalmente, de un destinatario). Los nombres empiezan con la fecha ISO. */
export async function latestOutboxLinks(dir: string, to?: string): Promise<OutboxLinks | null> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const wanted = to?.trim().toLowerCase();
  for (const name of names.filter((n) => n.endsWith(".json")).sort().reverse()) {
    const message = JSON.parse(await readFile(path.join(dir, name), "utf8")) as { to: string; subject: string; text: string };
    if (wanted && message.to.toLowerCase() !== wanted) continue;
    return { to: message.to, subject: message.subject, links: linksInText(message.text) };
  }
  return null;
}
