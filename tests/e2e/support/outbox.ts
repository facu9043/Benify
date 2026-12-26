import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const DIR = path.join(process.cwd(), ".data", "outbox");

export interface OutboxMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  file: string;
}

export async function messagesTo(email: string): Promise<OutboxMessage[]> {
  let names: string[] = [];
  try {
    names = (await readdir(DIR)).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const found: OutboxMessage[] = [];
  for (const name of names) {
    const file = path.join(DIR, name);
    const message = JSON.parse(await readFile(file, "utf8")) as Omit<OutboxMessage, "file">;
    if (message.to.toLowerCase() === email.toLowerCase()) found.push({ ...message, file });
  }
  return found;
}

export async function waitForMessage(email: string, subjectPart: string, timeoutMs = 10_000): Promise<OutboxMessage> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const hit = (await messagesTo(email)).filter((m) => m.subject.includes(subjectPart)).at(-1);
    if (hit) return hit;
    if (Date.now() > deadline) throw new Error(`No llegó a la bandeja un email para ${email} con "${subjectPart}"`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

export function linkIn(message: OutboxMessage): string {
  const match = /(https?:\/\/[^\s"<>]+)/.exec(message.text);
  if (!match) throw new Error("El email no trae un enlace");
  return match[1]!;
}
