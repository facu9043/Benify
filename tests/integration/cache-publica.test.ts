import { revalidateTag } from "next/cache";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as brandRoute from "@/app/api/v1/panel/business/brand/route";
import * as imagesRoute from "@/app/api/v1/panel/business/images/[kind]/route";
import * as businessRoute from "@/app/api/v1/panel/business/route";
import * as photoRoute from "@/app/api/v1/panel/professionals/[id]/photo/route";
import * as professionalRoute from "@/app/api/v1/panel/professionals/[id]/route";
import * as scheduleRoute from "@/app/api/v1/panel/professionals/[id]/schedule/route";
import * as proServicesRoute from "@/app/api/v1/panel/professionals/[id]/services/route";
import * as professionalsRoute from "@/app/api/v1/panel/professionals/route";
import * as serviceProsRoute from "@/app/api/v1/panel/services/[id]/professionals/route";
import * as serviceRoute from "@/app/api/v1/panel/services/[id]/route";
import * as servicesRoute from "@/app/api/v1/panel/services/route";
import * as timeOffItemRoute from "@/app/api/v1/panel/time-off/[id]/route";
import * as timeOffRoute from "@/app/api/v1/panel/time-off/route";
import * as appointmentsRoute from "@/app/api/v1/public/[slug]/appointments/route";
import { addDays, dayInZone } from "@/domain/time";
import { publicPageTag } from "@/server/public-cache";
import { openSql, type Sql } from "../db/helpers";
import { createOwner } from "./fixtures";
import { call, ensurePlan, resetLimits, type CallOptions } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = openSql(4);
  await ensurePlan(sql);
  await resetLimits(sql);
});
afterAll(async () => {
  await sql.end();
});

describe("HU-COL-02: guardar invalida la caché de la página pública", () => {
  it("cada mutación que cambia algo visible, y ninguna rechazada", async () => {
    const owner = await createOwner(sql);
    const { cookie, businessId, slug } = owner;
    const expected = [publicPageTag(businessId), { expire: 0 }];
    const tags = () => vi.mocked(revalidateTag).mock.calls;

    async function saves(label: string, handler: Parameters<typeof call>[0], options: CallOptions, status = 200) {
      vi.mocked(revalidateTag).mockClear();
      const res = await call(handler, { cookie, ...options });
      expect(res.status, `${label}: ${JSON.stringify(res.json)}`).toBe(status);
      expect(tags(), label).toEqual([expected]);
      return res.json;
    }

    const png = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#1d4ed8" } }).png().toBuffer();
    const form = () => {
      const data = new FormData();
      data.set("file", new File([new Uint8Array(png)], "a.png", { type: "image/png" }));
      return data;
    };

    await saves("datos", businessRoute.PATCH, { method: "PATCH", body: { name: "Otro nombre" } });
    await saves("pausa", businessRoute.PATCH, { method: "PATCH", body: { onlineBookingEnabled: false } });
    await saves("reanudar", businessRoute.PATCH, { method: "PATCH", body: { onlineBookingEnabled: true } });
    await saves("marca", brandRoute.PUT, { method: "PUT", body: { brandColor: "#047857" } });
    for (const kind of ["logo", "cover"]) {
      await saves(kind, imagesRoute.PUT, { method: "PUT", params: { kind }, form: form() });
      await saves(`quitar ${kind}`, imagesRoute.DELETE, { method: "DELETE", params: { kind } }, 204);
    }

    const pro = await saves("alta de profesional", professionalsRoute.POST, { method: "POST", body: { displayName: "Ana" } }, 201);
    const params = { id: pro.id as string };
    await saves("profesional", professionalRoute.PATCH, { method: "PATCH", params, body: { displayName: "Ana B" } });
    await saves("foto", photoRoute.PUT, { method: "PUT", params, form: form() });
    await saves("quitar foto", photoRoute.DELETE, { method: "DELETE", params }, 204);
    const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "18:00" }));
    await saves("horarios", scheduleRoute.PUT, { method: "PUT", params, body: { weekly } });

    const service = await saves(
      "alta de servicio",
      servicesRoute.POST,
      { method: "POST", body: { name: "Corte", durationMin: 30, priceCents: 800000, professionalIds: [pro.id] } },
      201,
    );
    const serviceParams = { id: service.id as string };
    await saves("servicio", serviceRoute.PATCH, { method: "PATCH", params: serviceParams, body: { priceCents: 900000 } });
    await saves("quién lo hace", serviceProsRoute.PUT, { method: "PUT", params: serviceParams, body: { professionalIds: [pro.id] } });
    await saves("qué hace", proServicesRoute.PUT, { method: "PUT", params, body: { serviceIds: [service.id] } });

    await sql`update business set published_at = now() where id = ${businessId}`;
    const day = addDays(dayInZone(new Date(), "America/Argentina/Buenos_Aires"), 3);
    await saves(
      "reserva pública",
      appointmentsRoute.POST,
      {
        method: "POST",
        origin: null,
        params: { slug },
        body: {
          serviceId: service.id,
          professionalId: "any",
          startsAt: `${day}T10:00:00-03:00`,
          client: { name: "Cliente Ficticio", phone: "11 4000-9999" },
          acceptPrivacy: true,
          website: "",
        },
      },
      201,
    );

    const block = await saves(
      "bloqueo",
      timeOffRoute.POST,
      { method: "POST", body: { professionalId: pro.id, allDay: true, date: addDays(day, 1), kind: "vacaciones" } },
      201,
    );
    await saves("quitar bloqueo", timeOffItemRoute.DELETE, { method: "DELETE", params: { id: block.id } }, 204);
    await saves("quitar servicio", serviceRoute.DELETE, { method: "DELETE", params: serviceParams });

    vi.mocked(revalidateTag).mockClear();
    expect((await call(brandRoute.PUT, { method: "PUT", cookie, body: { brandColor: "rojo" } })).status).toBe(400);
    expect((await call(brandRoute.PUT, { method: "PUT", body: { brandColor: "#047857" } })).status).toBe(401);
    expect(tags()).toEqual([]);
  });
});
