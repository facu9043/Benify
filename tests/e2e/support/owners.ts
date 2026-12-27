/**
 * Cuentas creadas por el servidor (directo en la base) para las pruebas. El registro está cerrado
 * (D-61) y no existe ninguna vía HTTP para saltearlo: esto solo funciona con acceso a la base.
 * Lo usan las E2E y las pruebas de integración.
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import type { Sql as PostgresSql } from "postgres";
import type { Actor } from "./actor";

export const E2E_PASSWORD = "contrasena-de-prueba-91";

export interface AccountOptions {
  email: string;
  name?: string;
  password?: string;
  /** true (por defecto): puede dar de alta negocios, como un dueño que aceptó su invitación. */
  canOwnBusiness?: boolean;
  emailVerified?: boolean;
  isSuperAdmin?: boolean;
}

/** Usuario con contraseña, listo para ingresar. Devuelve su id. */
export async function createAccount(sql: PostgresSql, options: AccountOptions): Promise<string> {
  const {
    email,
    name = "Persona de Prueba",
    password = E2E_PASSWORD,
    canOwnBusiness = true,
    emailVerified = true,
    isSuperAdmin = false,
  } = options;
  const id = randomUUID();
  const hash = await hashPassword(password);
  await sql`insert into "user" (id, name, email, email_verified, can_own_business, is_super_admin)
    values (${id}, ${name}, ${email.toLowerCase()}, ${emailVerified}, ${canOwnBusiness}, ${isSuperAdmin})`;
  await sql`insert into account (id, account_id, provider_id, user_id, password, updated_at)
    values (${randomUUID()}, ${id}, 'credential', ${id}, ${hash}, now())`;
  return id;
}

/** Reemplaza a `registerVerified`: deja al actor con una cuenta de dueño habilitada y sesión iniciada. */
export async function registerOwner(
  sql: PostgresSql,
  actor: Actor,
  tracker: { userIds: string[] },
  name = "Persona QA",
  options: Partial<AccountOptions> = {},
): Promise<void> {
  actor.userId = await createAccount(sql, { ...options, email: actor.email, name });
  tracker.userIds.push(actor.userId);
  const signIn = await actor.signIn(options.password);
  expect(signIn.status, JSON.stringify(signIn.json)).toBe(200);
}

/**
 * Invitación de profesional mínima (negocio propio de prueba) para ejercitar el registro por
 * `/api/auth/sign-up/email`, que exige el email invitado y el token del enlace (campo
 * `invitationToken`). Devuelve ese token, y el id del negocio y el del usuario que lo creó para
 * limpiarlos (`Tracker.businessIds` y `userIds`).
 */
export async function allowSignUp(sql: PostgresSql, email: string, creatorId?: string) {
  const createdBy =
    creatorId ?? (await createAccount(sql, { email: `qa-invita-${randomUUID().slice(0, 8)}@example.com` }));
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const slug = `qa-inv-${randomBytes(6).toString("hex")}`;
  const [business] = await sql<{ id: string }[]>`
    insert into business (slug, name, category) values (${slug}, ${slug}, 'barberia') returning id`;
  const [professional] = await sql<{ id: string }[]>`
    insert into professional (business_id, display_name) values (${business!.id}, 'Invitado') returning id`;
  await sql`insert into invitation (business_id, professional_id, email, token_hash, expires_at, created_by)
    values (${business!.id}, ${professional!.id}, ${email.toLowerCase()},
      ${tokenHash}, now() + interval '7 days', ${createdBy})`;
  return { token, businessId: business!.id, creatorId: createdBy };
}

/** Código TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s) a partir del `totpURI` que devuelve el alta de 2FA. */
export function totpFromUri(totpURI: string, atMs = Date.now()): string {
  const secret = new URL(totpURI).searchParams.get("secret")!;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest.at(-1)! & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export interface SuperAdmin {
  userId: string;
  totpURI: string;
  backupCodes: string[];
}

/**
 * Super-admin de prueba con el 2FA ya configurado por la API real (así el secreto queda cifrado con
 * el `BETTER_AUTH_SECRET` del servidor) y con la sesión del actor lista para `/api/v1/admin`.
 */
export async function createSuperAdmin(sql: PostgresSql, actor: Actor, tracker: { userIds: string[] }): Promise<SuperAdmin> {
  actor.userId = await createAccount(sql, { email: actor.email, canOwnBusiness: false, isSuperAdmin: true });
  tracker.userIds.push(actor.userId);
  expect((await actor.signIn()).status).toBe(200);
  const enabled = await actor.api("POST", "/api/auth/two-factor/enable", { body: { password: E2E_PASSWORD } });
  expect(enabled.status, JSON.stringify(enabled.json)).toBe(200);
  const { totpURI, backupCodes } = enabled.json as { totpURI: string; backupCodes: string[] };
  const verified = await actor.api("POST", "/api/auth/two-factor/verify-totp", { body: { code: totpFromUri(totpURI) } });
  expect(verified.status, JSON.stringify(verified.json)).toBe(200);
  return { userId: actor.userId, totpURI, backupCodes };
}
