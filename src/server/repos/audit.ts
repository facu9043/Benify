import { db } from "../db/client";
import { adminAuditLog } from "../db/schema";

type Executor = Pick<typeof db, "insert">;

export interface AuditEntry {
  actorUserId: string;
  action: string;
  businessId?: string;
  targetTable: string;
  targetId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
}

/** Solo inserta (D-16). Nunca recibe tokens, links ni contraseñas (CA-16.4). Devuelve el id. */
export async function writeAudit(entry: AuditEntry, executor: Executor = db): Promise<number> {
  const [row] = await executor.insert(adminAuditLog).values(entry).returning({ id: adminAuditLog.id });
  return row!.id;
}
