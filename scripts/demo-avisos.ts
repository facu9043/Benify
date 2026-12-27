import { randomBytes, randomUUID } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local" });

/**
 * Negocio de demo con un aviso de cada tipo en la campanita, para probar la pantalla y sacar capturas.
 * Usa los mismos servicios que la app. Cada corrida crea un negocio nuevo y no borra nada.
 * Solo contra una base local; los emails van a `.data/outbox`.
 *   npm run demo:avisos
 */
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "postgres://sin-configurar");
  if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("demo:avisos solo corre contra una base local (revisá DATABASE_URL)");
  }
  process.env.EMAIL_DRIVER = "outbox";

  const { hashPassword } = await import("better-auth/crypto");
  const { eq, and, sql: raw } = await import("drizzle-orm");
  const { db, sql } = await import("../src/server/db/client");
  const s = await import("../src/server/db/schema");
  const { addDays, dayInZone } = await import("../src/domain/time");
  const { emailSender, setEmailSender } = await import("../src/server/email");
  const { createPublicAppointment } = await import("../src/server/services/booking");
  const { resolveManageLink, cancelByLink, rescheduleByLink } = await import("../src/server/services/manage");
  const { deliverNow, MAX_ATTEMPTS } = await import("../src/server/services/notification-queue");
  const { createInvitation, acceptInvitation } = await import("../src/server/repos/invitations");
  const { markOwnerNotificationsRead, listOwnerNotifications } = await import("../src/server/repos/owner-notifications");
  const { findBusinessBySlug } = await import("../src/server/repos/public");
  const admin = await import("../src/server/services/admin-subscription");

  const ZONE = "America/Argentina/Buenos_Aires";
  const password = `demo-${randomBytes(9).toString("base64url")}`;
  const tag = randomBytes(3).toString("hex");

  async function account(name: string, email: string) {
    const id = randomUUID();
    await db.insert(s.user).values({ id, name, email, emailVerified: true, canOwnBusiness: true });
    await db.insert(s.account).values({
      id: randomUUID(),
      accountId: id,
      providerId: "credential",
      userId: id,
      password: await hashPassword(password),
      updatedAt: new Date(),
    });
    return id;
  }

  try {
    const ownerEmail = `demo-avisos-${tag}@example.com`;
    const ownerId = await account("Dueña Demo", ownerEmail);
    const staffEmail = `demo-equipo-${tag}@example.com`;
    const staffId = await account("Sofía Demo", staffEmail);
    const supportId = await account("Soporte Demo", `demo-soporte-${tag}@example.com`);

    let [plan] = await db.select().from(s.plan).where(eq(s.plan.active, true)).limit(1);
    plan ??= (await db.insert(s.plan).values({ name: "BENi", trialDays: 30, active: true }).returning())[0]!;

    const slug = `demo-avisos-${tag}`;
    const [shop] = await db
      .insert(s.business)
      .values({
        slug,
        name: "Avisos Demo",
        category: "barberia",
        phone: "+5491100000009",
        contactEmail: `${slug}@example.com`,
        publishedAt: new Date(),
      })
      .returning();
    const businessId = shop!.id;
    await db.insert(s.subscription).values({
      businessId,
      planId: plan.id,
      status: "prueba",
      trialEndsAt: new Date(Date.now() + 30 * 86_400_000),
    });
    await db.insert(s.membership).values({ businessId, userId: ownerId, role: "dueno" });
    const [pro] = await db.insert(s.professional).values({ businessId, displayName: "Sofía" }).returning();
    const [service] = await db
      .insert(s.service)
      .values({ businessId, name: "Corte y barba", durationMin: 60, priceCents: 1_300_000 })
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

    // Profesional que acepta su invitación.
    const { token: invitation } = await createInvitation(businessId, {
      professionalId: pro!.id,
      email: staffEmail,
      createdBy: ownerId,
    });
    await acceptInvitation(invitation, {
      userId: staffId,
      email: staffEmail,
      emailVerified: true,
      sessionId: "sin-sesion",
    });

    const day = addDays(dayInZone(new Date(), ZONE), 3);
    const at = (time: string) => new Date(`${day}T${time}:00-03:00`);
    const book = async (time: string, name: string, phone: string, email: string | null) => {
      const business = (await findBusinessBySlug(slug))!.business;
      const booked = await createPublicAppointment(business, {
        serviceId: service!.id,
        professionalId: pro!.id,
        startsAt: at(time),
        client: { name, phone, email },
        acceptPrivacy: true,
      });
      return { id: booked.appointmentId!, token: booked.manageUrl!.split("/").at(-1)! };
    };

    await book("10:00", "Lucía Gómez", "+5491100000011", "lucia.demo@example.com");
    const toCancel = await book("12:00", "Martín Pérez", "+5491100000012", null);
    const toMove = await book("14:00", "Carla Ríos", "+5491100000013", null);
    await cancelByLink(await resolveManageLink(toCancel.token), "No llego");
    await rescheduleByLink(await resolveManageLink(toMove.token), toMove.token, {
      startsAt: at("16:00"),
      expectedStartsAt: at("14:00"),
      professionalId: pro!.id,
    });

    // Un email que no sale: se deja en el último intento y el proveedor falla.
    const working = emailSender();
    setEmailSender({
      send: async () => {
        throw new Error("proveedor de demo caído");
      },
    });
    const failed = await book("17:00", "Pablo Díaz", "+5491100000014", "pablo.demo@example.com");
    const [confirmation] = await db
      .select({ id: s.notification.id })
      .from(s.notification)
      .where(and(eq(s.notification.appointmentId, failed.id), eq(s.notification.kind, "confirmacion")));
    await db
      .update(s.notification)
      .set({ attempts: MAX_ATTEMPTS - 1, nextAttemptAt: raw`now() - interval '1 second'` })
      .where(eq(s.notification.id, confirmation!.id));
    await deliverNow([confirmation!.id]);
    setEmailSender(working);

    // Acciones del super-admin; termina activo para poder usar el panel.
    const actor = { userId: supportId };
    const [subscription] = await db.select().from(s.subscription).where(eq(s.subscription.businessId, businessId));
    const currentEnd = dayInZone(subscription!.trialEndsAt, ZONE);
    await admin.extendSubscription(
      businessId,
      { mode: "days", value: 7, reason: "Demo de avisos", expectedCurrentEnd: currentEnd, expectedNewEnd: addDays(currentEnd, 7) },
      actor,
    );
    await admin.suspendBusiness(businessId, "Demo de avisos", actor);
    await admin.reactivateBusiness(businessId, "", actor);

    // Uno leído, para ver la diferencia en pantalla.
    const list = await listOwnerNotifications(businessId);
    await markOwnerNotificationsRead(businessId, { ids: [list.items.at(-1)!.id] });

    const { items, unread } = await listOwnerNotifications(businessId);
    console.log(`\n${items.length} avisos (${unread} sin leer):`);
    for (const item of [...items].reverse()) console.log(`  ${item.kind}${item.readAt ? " (leído)" : ""}`);
    console.log(`\nNegocio: ${slug}\nDueño:   ${ownerEmail}\nClave:   ${password}  (solo para esta base local)`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
