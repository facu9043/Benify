import postgres from "postgres";

export function openSql(max = 1) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Falta TEST_DATABASE_URL");
  return postgres(url, { max, onnotice: () => {} });
}

export type Sql = ReturnType<typeof openSql>;

let counter = 0;

export async function createBusiness(sql: Sql, name = "Negocio de prueba") {
  counter += 1;
  const slug = `neg-${Date.now().toString(36)}-${counter}`;
  const [row] = await sql<{ id: string }[]>`
    insert into business (slug, name, category) values (${slug}, ${name}, 'barberia') returning id`;
  return row!.id;
}

export async function createProfessional(sql: Sql, businessId: string, displayName = "Profesional") {
  const [row] = await sql<{ id: string }[]>`
    insert into professional (business_id, display_name) values (${businessId}, ${displayName}) returning id`;
  return row!.id;
}

export async function createService(sql: Sql, businessId: string) {
  const [row] = await sql<{ id: string }[]>`
    insert into service (business_id, name, duration_min, price_cents) values (${businessId}, 'Corte', 30, 800000) returning id`;
  return row!.id;
}

export async function createClient(sql: Sql, businessId: string, phone = "+5491100000000") {
  const [row] = await sql<{ id: string }[]>`
    insert into client (business_id, name, phone_e164) values (${businessId}, 'Cliente Demo', ${phone}) returning id`;
  return row!.id;
}

export interface AppointmentInput {
  businessId: string;
  clientId: string;
  professionalId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  occupiedUntil?: string;
  status?: string;
}

export async function insertAppointment(sql: Sql, a: AppointmentInput) {
  const occupied = a.occupiedUntil ?? a.endsAt;
  const status = a.status ?? "confirmado";
  await sql`
    insert into appointment (business_id, client_id, client_name, professional_id, service_id, starts_at, ends_at, occupied_until, duration_min, price_cents, status, source)
    values (${a.businessId}, ${a.clientId}, 'Cliente', ${a.professionalId}, ${a.serviceId}, ${a.startsAt}, ${a.endsAt}, ${occupied}, 30, 800000, ${status}::appointment_status, 'online')`;
}

export function sqlState(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

export async function failureCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return sqlState(error);
  }
}
