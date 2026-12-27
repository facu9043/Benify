/**
 * Etapa 9: recorrido del servidor real y línea base de rendimiento de `/api/v1/admin`.
 *
 * Necesita una base propia, migrada y vacía, y la app de producción apuntando a ella:
 *   PERF_SQL=<URL con permisos de escritura> PERF_BASE=http://127.0.0.1:3101 npx tsx tests/perf/etapa-9.ts
 * Carga datos ficticios (50 negocios, 1.000 turnos por día, 5.000 turnos en uno, 10.000 registros).
 */
import postgres from "postgres";
import { createAccount, totpFromUri, E2E_PASSWORD } from "../e2e/support/owners";

const BASE = process.env.PERF_BASE ?? "http://127.0.0.1:3101";
const sql = postgres(process.env.PERF_SQL!, { max: 2, onnotice: () => {} });
const RUNS = 60;

let cookie = "";

async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const jar = new Map(cookie.split("; ").filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c]));
  for (const set of response.headers.getSetCookie()) {
    const pair = set.split(";")[0]!;
    const name = pair.slice(0, pair.indexOf("="));
    if (/Max-Age=0/i.test(set)) jar.delete(name);
    else jar.set(name, pair);
  }
  cookie = [...jar.values()].join("; ");
  const text = await response.text();
  return { status: response.status, text, cache: response.headers.get("cache-control") };
}

async function signInAsSuperAdmin() {
  const email = "director-perf@example.com";
  await createAccount(sql, { email, name: "Director de Prueba", isSuperAdmin: true, canOwnBusiness: false });
  const signIn = await api("POST", "/api/auth/sign-in/email", { email, password: E2E_PASSWORD });
  const enabled = await api("POST", "/api/auth/two-factor/enable", { password: E2E_PASSWORD });
  const { totpURI } = JSON.parse(enabled.text);
  const verified = await api("POST", "/api/auth/two-factor/verify-totp", { code: totpFromUri(totpURI) });
  if ([signIn, enabled, verified].some((r) => r.status !== 200)) throw new Error("No se pudo ingresar");
}

async function seed() {
  await sql`insert into plan (name) select 'BENi' where not exists (select 1 from plan)`;
  await sql`
    insert into business (slug, name, category, created_at, published_at)
    select 'perf-' || n, 'Negocio Perf ' || lpad(n::text, 2, '0'), 'barberia', now() - make_interval(days => 300 - n), now()
    from generate_series(1, 50) n`;
  await sql`
    insert into subscription (business_id, plan_id, status, trial_ends_at)
    select b.id, (select id from plan limit 1),
      (case when b.slug in ('perf-7', 'perf-8') then 'suspendida' else 'prueba' end)::subscription_status,
      now() + make_interval(days => (split_part(b.slug, '-', 2))::int - 6)
    from business b`;
  for (let n = 1; n <= 50; n += 1) {
    await createAccount(sql, { email: `dueno-perf-${n}@example.com`, name: `Dueño Perf ${n}` }).then(
      (id) => sql`insert into membership (business_id, user_id, role) select id, ${id}, 'dueno' from business where slug = ${`perf-${n}`}`,
    );
  }
  await sql`insert into professional (business_id, display_name) select id, 'Profesional' from business`;
  await sql`insert into service (business_id, name, duration_min, price_cents) select id, 'Corte', 30, 800000 from business`;
  await sql`
    insert into client (business_id, name, phone_e164)
    select id, 'Cliente Ficticio', '+5491100000000' from business`;
  // 20 turnos por día y negocio en los últimos 30 días (1.000 por día en total); perf-1 llega a 5.000.
  await sql`
    insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at,
      occupied_until, duration_min, price_cents, source)
    select b.id, c.id, 'Cliente Ficticio', p.id, s.id, slot.at, slot.at + interval '30 minutes',
      slot.at + interval '30 minutes', 30, 800000, 'online'
    from business b
    join client c on c.business_id = b.id
    join professional p on p.business_id = b.id
    join service s on s.business_id = b.id
    cross join lateral (
      select (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires')
        - make_interval(days => d) + interval '8 hours' + make_interval(mins => 30 * k))
        at time zone 'America/Argentina/Buenos_Aires' as at
      from generate_series(0, case when b.slug = 'perf-1' then 249 else 29 end) d, generate_series(0, 19) k
    ) slot`;
  await sql`
    insert into admin_audit_log (actor_user_id, action, business_id, target_table, target_id, before, after, created_at)
    select (select id from "user" where is_super_admin limit 1),
      (array['business.extend', 'business.suspend', 'business.reactivate', 'owner_invitation.create'])[1 + n % 4],
      case when n % 4 = 3 then null else b.id end, 'subscription', 'x',
      '{"state":"prueba","currentEnd":"2026-12-01","email":"invitado@example.com","status":"pendiente"}'::jsonb,
      '{"state":"prueba","currentEnd":"2027-01-01","reason":"motivo de prueba","email":"invitado@example.com","status":"pendiente"}'::jsonb,
      now() - make_interval(mins => n * 5)
    from generate_series(1, 10000) n
    join business b on b.slug = 'perf-' || (1 + n % 50)`;
  await sql.unsafe("analyze");
}

async function measure(label: string, path: string) {
  const times: number[] = [];
  let bytes = 0;
  for (let i = -5; i < RUNS; i += 1) {
    const start = performance.now();
    const response = await api("GET", path);
    const elapsed = performance.now() - start;
    if (response.status !== 200) throw new Error(`${path}: ${response.status} ${response.text}`);
    bytes = Buffer.byteLength(response.text);
    if (i >= 0) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const at = (p: number) => times[Math.ceil(p * times.length) - 1]!.toFixed(1);
  console.log(`${label.padEnd(44)} mediana ${at(0.5).padStart(7)} ms | p95 ${at(0.95).padStart(7)} ms | ${bytes} bytes`);
}

const show = (title: string, response: { status: number; text: string; cache: string | null }) =>
  console.log(`\n### ${title}\n${response.status} · Cache-Control: ${response.cache}\n${response.text}`);

async function main() {
  await signInAsSuperAdmin();
  await seed();
  const [count] = await sql`select
    (select count(*) from business)::int as negocios,
    (select count(*) from appointment)::int as turnos,
    (select count(*) from appointment a join business b on b.id = a.business_id where b.slug = 'perf-1')::int as turnos_del_mayor,
    (select count(*) from admin_audit_log)::int as registros`;
  console.log("Datos:", JSON.stringify(count));
  const ids = new Map((await sql<{ slug: string; id: string }[]>`select slug, id from business`).map((r) => [r.slug, r.id]));
  const big = ids.get("perf-1")!;
  const admin = "/api/v1/admin";

  console.log(`\n## Línea base (${RUNS} pedidos en serie por fila, 5 de calentamiento)`);
  await measure("listado, página 1", `${admin}/businesses`);
  await measure("listado, página 2", `${admin}/businesses?page=2`);
  await measure("listado, búsqueda + filtro + orden", `${admin}/businesses?q=perf&state=prueba&sort=nombre`);
  await measure("detalle, negocio con 5.000 turnos", `${admin}/businesses/${big}`);
  await measure("vista previa de extensión", `${admin}/businesses/${big}/extension-preview?mode=months&value=1`);
  await measure("auditoría, página 1 (10.000 registros)", `${admin}/audit`);
  await measure("auditoría, página 200", `${admin}/audit?page=200`);
  await measure("auditoría, negocio + tipo + fechas", `${admin}/audit?businessId=${big}&type=negocios&from=2026-01-01&to=2027-12-31`);

  console.log("\n## Ejemplos reales (datos ficticios)");
  const id = ids.get("perf-10")!;
  show("GET businesses?q=perf-10", await api("GET", `${admin}/businesses?q=perf-10`));
  show("GET extension-preview?mode=months&value=1", await api("GET", `${admin}/businesses/${id}/extension-preview?mode=months&value=1`));
  const seen = JSON.parse((await api("GET", `${admin}/businesses/${id}/extension-preview?mode=days&value=15`)).text);
  const body = { mode: "days", value: 15, reason: "Le regalo quince días", expectedCurrentEnd: seen.currentEnd, expectedNewEnd: seen.newEnd };
  console.log(`\nCuerpo de extend: ${JSON.stringify(body)}`);
  show("POST extend", await api("POST", `${admin}/businesses/${id}/extend`, body));
  show("POST extend repetido", await api("POST", `${admin}/businesses/${id}/extend`, body));
  show("POST extend con fechas viejas", await api("POST", `${admin}/businesses/${id}/extend`, { ...body, value: 20, expectedNewEnd: "2030-01-01" }));
  show("POST extend inválido", await api("POST", `${admin}/businesses/${id}/extend`, { mode: "days", value: 0, reason: "no" }));
  show("GET extension-preview con fecha pasada", await api("GET", `${admin}/businesses/${id}/extension-preview?mode=date&date=2020-01-01`));

  const page = async () => {
    const html = (await api("GET", "/perf-10")).text;
    return `cerrada=${html.includes("Los turnos online no están disponibles")} motivo_visible=${html.includes("Motivo de la suspensión de prueba")}`;
  };
  console.log(`\n## Página pública real /perf-10 (next start, con su caché)`);
  console.log(`antes: ${await page()} | ${await page()}`);
  show("POST suspend", await api("POST", `${admin}/businesses/${id}/suspend`, { reason: "Motivo de la suspensión de prueba" }));
  console.log(`\nsuspendido, siguiente carga: ${await page()}`);
  show("POST suspend repetido", await api("POST", `${admin}/businesses/${id}/suspend`, { reason: "Motivo de la suspensión de prueba" }));
  show("POST reactivate", await api("POST", `${admin}/businesses/${id}/reactivate`, {}));
  console.log(`\nreactivado, siguiente carga: ${await page()}`);
  show("POST reactivate repetido", await api("POST", `${admin}/businesses/${id}/reactivate`, {}));
  show("GET detalle", await api("GET", `${admin}/businesses/${id}`));
  const audit = JSON.parse((await api("GET", `${admin}/audit?businessId=${id}&type=negocios`)).text);
  console.log(`\n### GET audit?businessId=…&type=negocios (recortado)\n${JSON.stringify({ ...audit, items: audit.items.slice(0, 2), businesses: audit.businesses.slice(0, 2) })}`);

  console.log("\n## Rechazos en el servidor real");
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    const response = await api(method, `${admin}/audit`, {});
    console.log(`${method} /audit -> ${response.status}`);
  }
  const origin = await api("POST", `${admin}/businesses/${id}/suspend`, { reason: "motivo de prueba" }, { origin: "https://otro.example" });
  console.log(`POST suspend con Origin ajeno -> ${origin.status} ${origin.text}`);
  show("GET detalle inexistente", await api("GET", `${admin}/businesses/no-existe`));
  cookie = "";
  show("GET businesses sin sesión", await api("GET", `${admin}/businesses`));
  await sql.end();
}

void main().catch(async (error) => {
  console.error(error);
  await sql.end();
  process.exit(1);
});
