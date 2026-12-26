import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as accept from "@/app/api/v1/invitations/[token]/accept/route";
import * as preview from "@/app/api/v1/invitations/[token]/route";
import * as professionals from "@/app/api/v1/panel/professionals/route";
import { hashToken, maskEmail } from "@/server/repos/invitations";
import { openSql, type Sql } from "../db/helpers";
import { createPopulated, invite } from "./fixtures";
import { call, createSessionUser, ensurePlan, resetLimits, type CallOptions } from "./helpers";

let sql: Sql;
let a: Awaited<ReturnType<typeof createPopulated>>;

beforeAll(async () => {
  sql = openSql(5);
  await ensurePlan(sql);
  a = await createPopulated(sql);
});
afterAll(async () => {
  await sql.end();
});
beforeEach(() => resetLimits(sql));

const look = (token: string, extra: Partial<CallOptions> = {}) =>
  call(preview.GET, { params: { token }, origin: null, ...extra });

async function newInvitation(displayName = "Invitada") {
  await resetLimits(sql);
  const pro = await call(professionals.POST, { method: "POST", cookie: a.cookie, body: { displayName } });
  const invitee = await createSessionUser(sql);
  return { invitee, token: await invite(a, pro.json.id, invitee.email) };
}

describe("GET invitations/{token}", () => {
  it("sin sesión o con sesión dice a qué negocio invitan, sin el email completo ni ids", async () => {
    const { token, invitee } = await newInvitation("Lucía");
    for (const cookie of [undefined, invitee.cookie, a.cookie]) {
      const response = await look(token, { cookie });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.json).toEqual({
        businessName: `Negocio ${a.slug}`,
        role: "profesional",
        professionalName: "Lucía",
        expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        emailHint: `${invitee.email[0]}***@example.com`,
      });
      const body = JSON.stringify(response.json);
      for (const secret of [invitee.email, invitee.email.split("@")[0]!, a.businessId]) {
        expect(body).not.toContain(secret);
      }
    }
  });

  it.each([
    ["ana@example.com", "a***@example.com"],
    ["ab@example.com", "a***@example.com"],
    ["a@example.com", "***@example.com"],
  ])("enmascara %s como %s", (email, hint) => {
    expect(maskEmail(email)).toBe(hint);
  });

  it.each(["x", "1 or 1", "a".repeat(44), randomBytes(32).toString("base64url")])(
    "token inválido o desconocido (%s): 404, igual que accept",
    async (token) => {
      const { cookie } = await createSessionUser(sql);
      const seen = await look(token);
      const accepted = await call(accept.POST, { method: "POST", cookie, params: { token } });
      expect([seen.status, seen.json]).toEqual([404, accepted.json]);
      expect(seen.json.error.code).toBe("NOT_FOUND");
    },
  );

  it.each(["vencida", "usada"])("una invitación %s da 410, igual que accept", async (state) => {
    const { token, invitee } = await newInvitation();
    const post = () => call(accept.POST, { method: "POST", cookie: invitee.cookie, params: { token } });
    if (state === "usada") expect((await post()).status).toBe(200);
    else await sql`update invitation set expires_at = now() - interval '1 second' where token_hash = ${hashToken(token)}`;
    const seen = await look(token);
    expect([seen.status, seen.json.error.code]).toEqual([410, "TOKEN_EXPIRED"]);
    expect(seen.json).toEqual((await post()).json);
  });

  it("limita a 30 pedidos cada 15 minutos por IP, aunque cambie el token", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    try {
      const from = (ip: string) => look(randomBytes(32).toString("base64url"), { headers: { "x-real-ip": ip } });
      for (let i = 0; i < 30; i += 1) expect((await from("203.0.113.7")).status).toBe(404);
      const blocked = await from("203.0.113.7");
      expect([blocked.status, blocked.json.error.code]).toEqual([429, "RATE_LIMITED"]);
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await from("203.0.113.8")).status).toBe(404);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ni el token ni el email salen en los logs, tampoco ante un error de base", async () => {
    const { token, invitee } = await newInvitation();
    const lines: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.map(String).join(" "))),
    );
    await sql`alter table invitation rename column expires_at to be_oculta`;
    try {
      expect((await look(token)).status).toBe(500);
    } finally {
      await sql`alter table invitation rename column be_oculta to expires_at`;
      spies.forEach((spy) => spy.mockRestore());
    }
    expect(lines.join("\n")).toContain("error no previsto");
    for (const secret of [token, hashToken(token), invitee.email]) expect(lines.join("\n")).not.toContain(secret);
  });
});
