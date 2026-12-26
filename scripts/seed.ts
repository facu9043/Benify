import { config } from "dotenv";

config({ path: ".env.local" });

const DAY = 24 * 60 * 60 * 1000;

interface DemoBusiness {
  slug: string;
  name: string;
  category: "barberia" | "unas";
  description: string;
  brandColor: string;
  professionals: string[];
  services: { name: string; durationMin: number; priceCents: number }[];
}

const DEMOS: DemoBusiness[] = [
  {
    slug: "demo-barberia",
    name: "Barberia Demo",
    category: "barberia",
    description: "Negocio ficticio de demostracion.",
    brandColor: "#1d4ed8",
    professionals: ["Profesional Demo Uno", "Profesional Demo Dos"],
    services: [
      { name: "Corte", durationMin: 30, priceCents: 800000 },
      { name: "Corte y barba", durationMin: 60, priceCents: 1300000 },
      { name: "Perfilado de barba", durationMin: 20, priceCents: 500000 },
    ],
  },
  {
    slug: "demo-unas",
    name: "Unas Demo",
    category: "unas",
    description: "Negocio ficticio de demostracion.",
    brandColor: "#be185d",
    professionals: ["Profesional Demo Tres"],
    services: [
      { name: "Esmaltado semipermanente", durationMin: 60, priceCents: 1000000 },
      { name: "Unas esculpidas", durationMin: 120, priceCents: 2200000 },
    ],
  },
];

async function main() {
  const { eq } = await import("drizzle-orm");
  const { db, sql } = await import("../src/server/db/client");
  const s = await import("../src/server/db/schema");
  const { computeBrandColors } = await import("../src/domain/brand-color");

  try {
    const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD;
    const [existingAdmin] = adminEmail
      ? await db.select({ isSuperAdmin: s.user.isSuperAdmin }).from(s.user).where(eq(s.user.email, adminEmail))
      : [];
    // SEG-E2-05: alguien pudo registrar ese email antes; nunca se le dan permisos a una cuenta existente.
    if (existingAdmin && !existingAdmin.isSuperAdmin) {
      throw new Error("SEED_ADMIN_EMAIL ya existe y no es super-admin: no se modifica. Usá otro email.");
    }

    let [plan] = await db.select().from(s.plan).where(eq(s.plan.name, "BENi")).limit(1);
    if (!plan) {
      [plan] = await db
        .insert(s.plan)
        .values({ name: "BENi", monthlyPriceCents: null, trialDays: 30, active: true })
        .returning();
      console.log("plan BENi creado");
    }

    for (const key of ["payment_instructions", "support_whatsapp"]) {
      await db.insert(s.platformSetting).values({ key, value: "" }).onConflictDoNothing();
    }

    for (const demo of DEMOS) {
      const [existing] = await db
        .select({ id: s.business.id })
        .from(s.business)
        .where(eq(s.business.slug, demo.slug))
        .limit(1);
      if (existing) {
        console.log(`${demo.slug}: ya existe, se omite`);
        continue;
      }
      const now = new Date();
      const colors = computeBrandColors(demo.brandColor);
      const [biz] = await db
        .insert(s.business)
        .values({
          slug: demo.slug,
          name: demo.name,
          category: demo.category,
          description: demo.description,
          brandColor: colors.brandColor,
          brandForeground: colors.brandForeground,
          brandStrong: colors.brandStrong,
          brandContrast: colors.contrast.foregroundOnBrand.toFixed(2),
          publishedAt: now,
        })
        .returning();
      const businessId = biz!.id;

      await db.insert(s.subscription).values({
        businessId,
        planId: plan!.id,
        status: "prueba",
        trialEndsAt: new Date(now.getTime() + plan!.trialDays * DAY),
      });

      const pros = await db
        .insert(s.professional)
        .values(demo.professionals.map((displayName, i) => ({ businessId, displayName, sortOrder: i })))
        .returning();
      const services = await db
        .insert(s.service)
        .values(demo.services.map((svc, i) => ({ businessId, ...svc, sortOrder: i })))
        .returning();

      await db.insert(s.serviceProfessional).values(
        services.flatMap((svc) =>
          pros.map((p) => ({ businessId, serviceId: svc.id, professionalId: p.id })),
        ),
      );

      const tramos = [
        ["09:00", "13:00"],
        ["14:00", "19:00"],
      ] as const;
      await db.insert(s.weeklySchedule).values(
        pros.flatMap((p) =>
          [1, 2, 3, 4, 5, 6].flatMap((weekday) =>
            tramos.map(([startTime, endTime]) => ({
              businessId,
              professionalId: p.id,
              weekday,
              startTime,
              endTime,
            })),
          ),
        ),
      );

      await db.insert(s.client).values({
        businessId,
        name: "Cliente Ficticio",
        phoneE164: "+5491100000000",
        email: "cliente.demo@example.com",
      });
      console.log(`${demo.slug}: creado`);
    }

    if (adminEmail && adminPassword) {
      if (!existingAdmin) {
        const { auth } = await import("../src/server/auth");
        const created = await auth.api.signUpEmail({
          body: { email: adminEmail, password: adminPassword, name: "Super Admin Demo" },
        });
        // Por id: si el alta devolvió un usuario sintético (email ya tomado), no coincide con ninguno.
        await db
          .update(s.user)
          .set({ isSuperAdmin: true, emailVerified: true })
          .where(eq(s.user.id, created.user.id));
      }
      console.log("super-admin de demo listo");
    } else {
      console.log("SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD no definidos: no se crea super-admin");
    }
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
