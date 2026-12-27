import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Nombre visible del remitente (la dirección la pone el proveedor). */
  fromName?: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Bandeja de salida local (D-27): un JSON por mensaje. */
export class OutboxEmailSender implements EmailSender {
  async send(message: EmailMessage): Promise<void> {
    const dir = path.join(process.cwd(), ".data", "outbox");
    await mkdir(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.json`;
    await writeFile(path.join(dir, name), JSON.stringify(message, null, 2), "utf8");
  }
}

export class MemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
}

const globalForEmail = globalThis as unknown as { beniEmail?: EmailSender };

export function setEmailSender(sender: EmailSender): void {
  globalForEmail.beniEmail = sender;
}

export function emailSender(): EmailSender {
  if (globalForEmail.beniEmail) return globalForEmail.beniEmail;
  const driver = process.env.EMAIL_DRIVER ?? "outbox";
  if (driver !== "outbox") throw new Error(`EMAIL_DRIVER desconocido: ${driver}`);
  globalForEmail.beniEmail = process.env.NODE_ENV === "test" ? new MemoryEmailSender() : new OutboxEmailSender();
  return globalForEmail.beniEmail;
}
