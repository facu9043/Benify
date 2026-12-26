import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as business from "@/app/api/v1/panel/business/route";
import * as professionals from "@/app/api/v1/panel/professionals/route";
import * as professional from "@/app/api/v1/panel/professionals/[id]/route";
import * as services from "@/app/api/v1/panel/services/route";
import * as service from "@/app/api/v1/panel/services/[id]/route";
import * as timeOff from "@/app/api/v1/panel/time-off/route";
import { openSql, type Sql } from "../db/helpers";
import { createPopulated, snapshot } from "./fixtures";
import { authCall, call, createSessionUser, ensurePlan, newEmail, PASSWORD, resetLimits } from "./helpers";

const NUL = "a\u0000b";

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

describe("D-43: caracteres de control", () => {
  const base = { name: "Corte", durationMin: 15, priceCents: 1 };
  const cases: [string, Parameters<typeof call>[0], string, unknown, string, (() => string)?][] = [
    ["nombre de servicio", services.POST, "POST", { ...base, name: NUL }, "name"],
    ["descripción de servicio", services.POST, "POST", { ...base, description: NUL }, "description"],
    ["edición de servicio", service.PATCH, "PATCH", { name: NUL }, "name", () => a.serviceId],
    ["profesional", professionals.POST, "POST", { displayName: NUL }, "displayName"],
    ["edición de profesional", professional.PATCH, "PATCH", { displayName: "a\nb" }, "displayName", () => a.professionalId],
    ["nombre del negocio", business.PATCH, "PATCH", { name: NUL }, "name"],
    ["descripción del negocio", business.PATCH, "PATCH", { description: NUL }, "description"],
    ["dirección", business.PATCH, "PATCH", { address: NUL }, "address"],
    ["teléfono", business.PATCH, "PATCH", { phone: "11 5555\u00000000" }, "phone"],
    ["instagram", business.PATCH, "PATCH", { instagram: NUL }, "instagram"],
    ["motivo del bloqueo", timeOff.POST, "POST", { professionalId: null, allDay: true, date: "2027-08-01", kind: "bloqueo", reason: NUL }, "reason"],
  ];

  it.each(cases)("%s: 400 y no guarda nada", async (_label, handler, method, body, field, idOf) => {
    const before = await snapshot(sql, a.businessId);
    const params = idOf ? { id: idOf() } : undefined;
    const response = await call(handler, { method, cookie: a.cookie, body, params });
    expect([response.status, response.json.error.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect(Object.keys(response.json.error.fields)).toContain(field);
    expect(await snapshot(sql, a.businessId)).toEqual(before);
  });

  it("las descripciones conservan los saltos de línea", async () => {
    const response = await call(business.PATCH, { method: "PATCH", cookie: a.cookie, body: { description: "uno\ndos" } });
    expect([response.status, response.json.description]).toEqual([200, "uno\ndos"]);
  });

  it("registro y cambio de nombre con NUL: 400, no 500", async () => {
    const email = newEmail();
    const signUp = await authCall("/sign-up/email", { name: NUL, email, password: PASSWORD });
    expect([signUp.status, signUp.json.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect(await sql`select 1 from "user" where email = ${email}`).toHaveLength(0);

    const user = await createSessionUser(sql);
    for (const body of [{ name: NUL }, { image: NUL }]) {
      const update = await authCall("/update-user", body, { cookie: user.cookie });
      expect([update.status, update.json.code], Object.keys(body)[0]).toEqual([400, "VALIDATION_ERROR"]);
    }
  });
});
