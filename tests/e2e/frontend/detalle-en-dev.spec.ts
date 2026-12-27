import { expect, test, type Page } from "@playwright/test";
import type { Actor } from "../support/actor";
import { openSql, Tracker, type Sql } from "../support/db";
import { registerOwner } from "../support/owners";
import { nuevaPersona, RUN } from "./ayuda";

/**
 * QA8-01: el detalle del turno no se cierra solo. Corre con `playwright.dev.config.ts` contra `next dev`
 * (StrictMode monta, limpia y vuelve a montar los efectos) y, como parte de la suite, contra el build de
 * producción. Toque en la tarjeta, URL directa, "Guardar turno" y "Cerrar".
 */
const ZONA = "America/Argentina/Buenos_Aires";
const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
const diaAR = (offset: number) => diaFmt.format(new Date(Date.now() + offset * 86_400_000));
const ESPERA_MS = 2500;

const tracker = new Tracker();
let sql: Sql;
let dueno: Actor | undefined;

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  sql = openSql();
});
test.afterAll(async () => {
  await dueno?.context.close();
  expect(await tracker.cleanup(sql)).toEqual({ users: 0, businesses: 0 });
  await sql.end();
});

async function sigueAbierto(page: Page, id: string) {
  const hoja = page.getByRole("dialog");
  await expect(hoja).toBeVisible();
  await expect(hoja.locator("#detalle-titulo")).toBeVisible();
  await page.waitForTimeout(ESPERA_MS);
  await expect(hoja, `el detalle sigue abierto a los ${ESPERA_MS} ms`).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`turno=${id}`));
  return hoja;
}

test("QA8-01: el detalle se abre y queda abierto (toque, URL directa y turno recién cargado)", async ({ browser, baseURL }, info) => {
  const movil = info.project.name.startsWith("movil");
  dueno = await nuevaPersona(browser, baseURL!, `dev-${movil ? "m" : "d"}`, info);
  await dueno.page.goto("/");
  await registerOwner(sql, dueno, tracker, `Dueño Dev ${RUN}`);
  const slug = `fe-${RUN}-dev-${movil ? "m" : "d"}`;
  const b = await dueno.post("/api/v1/panel/business", { name: `Barbería Dev ${RUN}`, slug, category: "barberia", phone: "11 4444-0000" });
  expect(b.status, JSON.stringify(b.json)).toBe(201);
  tracker.businessIds.push(b.json.id);
  expect((await dueno.put("/api/v1/panel/active-business", { businessId: b.json.id })).status).toBe(200);
  const pro = (await dueno.get("/api/v1/panel/professionals")).json[0] as { id: string };
  const semana = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "19:00" }));
  expect((await dueno.put(`/api/v1/panel/professionals/${pro.id}/schedule`, { weekly: semana })).status).toBe(200);
  const s = await dueno.post("/api/v1/panel/services", { name: "Corte clásico", durationMin: 30, priceCents: 1_200_000, professionalIds: [pro.id] });
  expect(s.status, JSON.stringify(s.json)).toBe(201);
  const dia = diaAR(2);
  const r = await dueno.post("/api/v1/panel/appointments", {
    client: { name: `Tomás Dev ${RUN}`, phone: `11 6${String(Date.now()).slice(-7, -4)}-${String(Date.now()).slice(-4)}`, email: null },
    serviceId: s.json.id,
    professionalId: pro.id,
    startsAt: `${dia}T10:00:00-03:00`,
    comment: null,
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  const id = r.json.appointment.id as string;
  const page = dueno.page;

  await test.step("toque en la tarjeta", async () => {
    await page.goto(`/panel/agenda?dia=${dia}`);
    const tarjeta = page.locator(`[data-agenda-lista] [data-turno="${id}"]`).filter({ visible: true }).first();
    await tarjeta.click();
    const hoja = await sigueAbierto(page, id);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
    await expect(hoja).toBeHidden();
    await expect(page).not.toHaveURL(/turno=/);
    await page.waitForTimeout(500);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(tarjeta).toBeFocused();
  });

  await test.step("URL directa", async () => {
    await page.goto(`/panel/agenda?dia=${dia}&turno=${id}`);
    const hoja = await sigueAbierto(page, id);
    await hoja.getByRole("button", { name: "Cerrar" }).click();
    await expect(page).not.toHaveURL(/turno=/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("después de Guardar turno queda abierto el detalle del nuevo", async () => {
    await page.goto(`/panel/agenda/nuevo?dia=${dia}`);
    await page.getByRole("button", { name: "Cliente nuevo" }).click();
    await page.getByLabel("Nombre").fill(`Bruno Dev ${RUN}`);
    await page.getByLabel("Teléfono", { exact: true }).fill(`11 5${String(Date.now()).slice(-7, -4)}-${String(Date.now()).slice(-4)}`);
    await page.getByLabel("Horas").selectOption("12");
    await page.getByLabel("Minutos").selectOption("00");
    await page.getByRole("button", { name: "Guardar turno" }).click();
    await expect(page).toHaveURL(/turno=/);
    const nuevo = /turno=([\w-]+)/.exec(page.url())![1]!;
    const hoja = await sigueAbierto(page, nuevo);
    await expect(hoja.getByText("Turno cargado.")).toBeVisible();
  });
});
