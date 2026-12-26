import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Actor, newActor, registerVerified } from "./support/actor";
import { openSql, Tracker, type Sql } from "./support/db";

const tracker = new Tracker();
const CRON_SECRET = "qa-cron-secret-solo-para-pruebas-locales";
let sql: Sql;
let user: Actor;

test.describe("RNF-SEG-13: retencion de IP y user-agent y endpoint de mantenimiento", () => {
  test.skip(({ isMobile }) => isMobile, "flujo de API: una sola vez, en escritorio");

  test.beforeAll(async ({ browser, baseURL }) => {
    sql = openSql();
    user = await newActor(browser, "retencion", baseURL!);
    await registerVerified(user, tracker, "Persona Retención");
  });

  test.afterAll(async () => {
    await user?.context.close();
    const left = await tracker.cleanup(sql);
    expect(left).toEqual({ users: 0, businesses: 0 });
    await sql.end();
  });

  test("sin Bearer correcto da 401 y no ejecuta nada; GET no esta permitido", async ({ baseURL }) => {
    const [vieja] = await sql<{ id: string }[]>`
      insert into session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id)
      values (${randomUUID()}, now() + interval '5 days', ${randomUUID()}, now() - interval '40 days', now() - interval '40 days', '203.0.113.9', 'UA-QA-viejo', ${user.userId}) returning id`;
    const url = `${baseURL}/api/cron/maintenance`;
    for (const headers of [{} as Record<string, string>, { authorization: "Bearer incorrecto" }, { authorization: CRON_SECRET }, { authorization: `bearer ${CRON_SECRET}x` }]) {
      const r = await user.context.request.post(url, { headers });
      expect(r.status(), JSON.stringify(headers)).toBe(401);
    }
    const get = await user.context.request.get(url, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect([404, 405]).toContain(get.status());
    const [{ ip }] = await sql<{ ip: string | null }[]>`select ip_address as ip from session where id = ${vieja!.id}`;
    expect(ip).toBe("203.0.113.9");
  });

  test("con el Bearer correcto: borra sesiones vencidas y anula IP y user-agent de las de mas de 30 dias; las recientes se conservan", async ({ baseURL }) => {
    const vencida = randomUUID();
    const reciente = randomUUID();
    await sql`
      insert into session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id)
      values (${vencida}, now() - interval '1 day', ${randomUUID()}, now() - interval '50 days', now() - interval '50 days', '198.51.100.7', 'UA-QA-vencida', ${user.userId}),
             (${reciente}, now() + interval '20 days', ${randomUUID()}, now() - interval '10 days', now() - interval '10 days', '198.51.100.8', 'UA-QA-reciente', ${user.userId})`;
    const viejas = await sql<{ id: string }[]>`select id from session where user_id = ${user.userId} and created_at < now() - interval '30 days' and expires_at > now()`;
    expect(viejas.length).toBeGreaterThanOrEqual(1);

    const actual = await sql<{ id: string; ip: string | null }[]>`select id, ip_address as ip from session where user_id = ${user.userId} and created_at > now() - interval '1 hour'`;
    expect(actual.length, "la sesion real recien creada tiene IP (la IP confiable llega)").toBeGreaterThanOrEqual(1);
    expect(actual.some((s) => s.ip !== null)).toBe(true);

    const r = await user.context.request.post(`${baseURL}/api/cron/maintenance`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect(r.status()).toBe(200);
    const json = await r.json();
    expect(Object.keys(json).sort()).toEqual(["sessionsCleared", "sessionsDeleted"]);
    expect(json.sessionsDeleted).toBeGreaterThanOrEqual(1);
    expect(json.sessionsCleared).toBeGreaterThanOrEqual(1);

    const [v] = await sql<{ n: number }[]>`select count(*)::int as n from session where id = ${vencida}`;
    expect(v!.n).toBe(0);
    for (const s of viejas) {
      const [row] = await sql<{ ip: string | null; ua: string | null; vigente: boolean }[]>`select ip_address as ip, user_agent as ua, expires_at > now() as vigente from session where id = ${s.id}`;
      expect(row, `sesion vieja ${s.id}`).toEqual({ ip: null, ua: null, vigente: true });
    }
    const [rec] = await sql<{ ip: string | null; ua: string | null }[]>`select ip_address as ip, user_agent as ua from session where id = ${reciente}`;
    expect(rec).toEqual({ ip: "198.51.100.8", ua: "UA-QA-reciente" });
    const [{ vivas }] = await sql<{ vivas: number }[]>`select count(*)::int as vivas from session where user_id = ${user.userId} and ip_address is not null`;
    expect(vivas).toBeGreaterThanOrEqual(2);
    expect((await user.get("/api/v1/panel/me")).status, "la sesion del usuario sigue valida").toBe(200);

    const otra = await user.context.request.post(`${baseURL}/api/cron/maintenance`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect((await otra.json()).sessionsDeleted).toBe(0);
  });
});
