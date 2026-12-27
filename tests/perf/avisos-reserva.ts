/**
 * D-79: cuánto le suma el aviso a una reserva. Necesita una base propia, migrada y vacía:
 *   DATABASE_URL=<URL de beni_app> BETTER_AUTH_SECRET=<cualquiera> npx tsx tests/perf/avisos-reserva.ts
 * Mide por separado lo que se agrega (SAVEPOINT, INSERT y RELEASE dentro de la transacción) y la
 * reserva completa, sin emails reales y sin la capa HTTP.
 */
const RUNS = 300;

async function main() {
  const { db, sql } = await import("../../src/server/db/client");
  const s = await import("../../src/server/db/schema");
  const { addDays, dayInZone } = await import("../../src/domain/time");
  const { setEmailSender, MemoryEmailSender } = await import("../../src/server/email");
  const { createPublicAppointment } = await import("../../src/server/services/booking");
  const { notifyOwner } = await import("../../src/server/repos/owner-notifications");
  const { findBusinessBySlug } = await import("../../src/server/repos/public");
  setEmailSender(new MemoryEmailSender());

  const [plan] = await db.insert(s.plan).values({ name: "BENi", trialDays: 30, active: true }).returning();
  const slug = `perf-${Date.now().toString(36)}`;
  const [shop] = await db
    .insert(s.business)
    .values({ slug, name: "Perf", category: "barberia", publishedAt: new Date(), slotIntervalMin: 30, bufferMin: 0 })
    .returning();
  const businessId = shop!.id;
  await db.insert(s.subscription).values({
    businessId,
    planId: plan!.id,
    status: "prueba",
    trialEndsAt: new Date(Date.now() + 90 * 86_400_000),
  });
  const [pro] = await db.insert(s.professional).values({ businessId, displayName: "Ana" }).returning();
  const [service] = await db
    .insert(s.service)
    .values({ businessId, name: "Corte", durationMin: 30, priceCents: 1000 })
    .returning();
  await db.insert(s.serviceProfessional).values({ businessId, serviceId: service!.id, professionalId: pro!.id });
  await db.insert(s.weeklySchedule).values(
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      businessId,
      professionalId: pro!.id,
      weekday,
      startTime: "09:00",
      endTime: "19:00",
    })),
  );
  const business = (await findBusinessBySlug(slug))!.business;

  const today = dayInZone(new Date(), "America/Argentina/Buenos_Aires");
  const whole: number[] = [];
  let appointmentId = "";
  for (let i = 0; i < RUNS; i += 1) {
    const day = addDays(today, 2 + Math.floor(i / 20));
    const minutes = 9 * 60 + (i % 20) * 30;
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const start = performance.now();
    const booked = await createPublicAppointment(business, {
      serviceId: service!.id,
      professionalId: pro!.id,
      startsAt: new Date(`${day}T${time}:00-03:00`),
      client: { name: "Cliente Perf", phone: `+54911${String(20_000_000 + i)}`, email: null },
      acceptPrivacy: true,
    });
    whole.push(performance.now() - start);
    appointmentId = booked.appointmentId!;
  }

  const extra: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    await db.transaction(async (tx) => {
      const start = performance.now();
      await notifyOwner(tx, {
        businessId,
        kind: "turno_reservado",
        data: {},
        sourceKey: `perf:${i}`,
        appointmentId,
      });
      extra.push(performance.now() - start);
    });
  }

  const stats = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))]!.toFixed(2);
    return `mediana ${at(0.5)} ms | p95 ${at(0.95)} ms | máximo ${at(1)} ms`;
  };
  const [{ notices }] = await sql<{ notices: number }[]>`
    select count(*)::int as notices from owner_notification where business_id = ${businessId}`;
  console.log(`corridas: ${RUNS} | avisos creados: ${notices} (esperados ${RUNS * 2})`);
  console.log(`aviso dentro de la transacción: ${stats(extra)}`);
  console.log(`reserva completa (con el aviso): ${stats(whole)}`);
  await sql.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
