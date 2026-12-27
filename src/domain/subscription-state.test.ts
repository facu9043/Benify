import { afterAll, describe, expect, it } from "vitest";
import {
  addMonths,
  daysLeftText,
  endOfArgentinaDay,
  planExtension,
  subscriptionSnapshot,
  type ExtensionInput,
  type SubscriptionDates,
} from "./subscription-state";

const at = (local: string) => new Date(`${local}-03:00`);
const trial = (day: string, status = "prueba"): SubscriptionDates => ({
  status,
  trialEndsAt: at(`${day}T15:00:00`),
  currentPeriodEnd: null,
});
const plan = (subscription: SubscriptionDates, input: ExtensionInput, today: string) =>
  planExtension(subscription, input, at(`${today}T12:00:00`));
const newEnd = (subscription: SubscriptionDates, input: ExtensionInput, today: string) => {
  const result = plan(subscription, input, today);
  return result.ok ? result.newEnd : result.message;
};

const originalZone = process.env.TZ;
afterAll(() => {
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
});

// F-4: la zona del proceso no cambia ningún resultado.
describe.each(["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Argentina/Buenos_Aires"])("con TZ=%s", (zone) => {
  const inZone = (name: string, body: () => void) =>
    it(name, () => {
      process.env.TZ = zone;
      body();
    });

  inZone("F-1: días y texto según el día argentino", () => {
    const cases = [
      ["2027-03-21T10:00:00", 10, "Quedan 10 días", "prueba"],
      ["2027-03-30T23:59:59", 1, "Queda 1 día", "prueba"],
      ["2027-03-31T00:00:00", 0, "Vence hoy", "prueba"],
      ["2027-03-31T23:59:00", 0, "Vence hoy", "prueba"],
      ["2027-04-01T00:00:00", -1, "Venció ayer", "prueba_vencida"],
      ["2027-04-02T00:00:00", -2, "Venció hace 2 días", "prueba_vencida"],
    ] as const;
    for (const [now, daysLeft, text, state] of cases) {
      const snapshot = subscriptionSnapshot(trial("2027-03-31"), at(now));
      expect(snapshot, now).toEqual({ state, daysLeft, currentEnd: "2027-03-31" });
      expect(daysLeftText(snapshot.daysLeft), now).toBe(text);
    }
  });

  inZone("F-2: alta a las 23:30, la prueba vence 30 días de calendario después", () => {
    const created = at("2027-03-01T23:30:00");
    const subscription = { status: "prueba", trialEndsAt: new Date(created.getTime() + 30 * 86_400_000), currentPeriodEnd: null };
    expect(subscriptionSnapshot(subscription, created)).toMatchObject({ currentEnd: "2027-03-31", daysLeft: 30 });
  });

  inZone("estados: período, suspendida y status guardado sin efecto", () => {
    const now = at("2027-03-10T12:00:00");
    const state = (status: string, trialEnd: string, period: string | null) =>
      subscriptionSnapshot({ status, trialEndsAt: at(trialEnd), currentPeriodEnd: period ? at(period) : null }, now).state;
    expect(state("prueba", "2027-01-01T00:00:00", "2027-03-10T00:00:00")).toBe("activa");
    expect(state("activa", "2027-12-01T00:00:00", "2027-03-09T23:59:00")).toBe("vencida");
    expect(state("vencida", "2027-03-20T00:00:00", null)).toBe("prueba");
    expect(state("suspendida", "2027-03-20T00:00:00", null)).toBe("suspendida");
    expect(state("suspendida", "2027-01-01T00:00:00", "2027-02-01T00:00:00")).toBe("suspendida");
  });

  inZone("el fin del día guardado devuelve la misma fecha (D-73)", () => {
    const end = endOfArgentinaDay("2027-12-31");
    expect(end.toISOString()).toBe("2028-01-01T02:59:59.999Z");
    expect(subscriptionSnapshot({ status: "prueba", trialEndsAt: end, currentPeriodEnd: null }, end).currentEnd).toBe("2027-12-31");
  });

  inZone("06.4: base de la suma", () => {
    expect(newEnd(trial("2027-03-20"), { mode: "days", value: 5 }, "2027-03-10")).toBe("2027-03-25");
    expect(newEnd(trial("2027-03-01"), { mode: "days", value: 5 }, "2027-03-10")).toBe("2027-03-15");
    expect(newEnd(trial("2027-03-10"), { mode: "days", value: 1 }, "2027-03-10")).toBe("2027-03-11");
  });

  inZone("06.5: tabla completa de meses", () => {
    for (const [base, months, result] of [
      ["2027-01-31", 1, "2027-02-28"],
      ["2028-01-31", 1, "2028-02-29"],
      ["2027-01-31", 2, "2027-03-31"],
      ["2027-03-31", 1, "2027-04-30"],
      ["2027-02-28", 1, "2027-03-28"],
      ["2028-02-29", 12, "2029-02-28"],
      ["2026-12-31", 2, "2027-02-28"],
    ] as const) {
      expect(addMonths(base, months), `${base} +${months}`).toBe(result);
      expect(newEnd(trial(base), { mode: "months", value: months }, "2026-12-01"), `${base} +${months}`).toBe(result);
    }
  });

  inZone("06.6: la fecha elegida tiene que ser posterior a hoy y a la vigente, y hasta hoy + 3650", () => {
    const date = (day: string, current = "2027-03-20") => newEnd(trial(current), { mode: "date", date: day }, "2027-03-10");
    expect(date("2027-03-21")).toBe("2027-03-21");
    expect(date("2027-03-20")).toBe("Elegí una fecha posterior al 20/03/2027.");
    expect(date("2027-03-15")).toBe("Elegí una fecha posterior al 20/03/2027.");
    expect(date("2027-03-10", "2027-03-01")).toBe("Elegí una fecha posterior al 10/03/2027.");
    expect(date("2027-03-11", "2027-03-01")).toBe("2027-03-11");
    // 10/03/2027 + 3650 días.
    expect(date("2037-03-07")).toBe("2037-03-07");
    expect(date("2037-03-08")).toBe("La fecha no puede pasar del 07/03/2037.");
  });

  inZone("el tope también vale para sumar días y meses", () => {
    const far = trial("2037-03-01");
    expect(plan(far, { mode: "days", value: 6 }, "2027-03-10")).toMatchObject({ ok: true, newEnd: "2037-03-07" });
    expect(plan(far, { mode: "days", value: 7 }, "2027-03-10")).toMatchObject({ ok: false, field: "value" });
    expect(plan(far, { mode: "months", value: 1 }, "2027-03-10")).toMatchObject({ ok: false, field: "value" });
  });

  inZone("la vista previa da el estado que queda", () => {
    expect(plan(trial("2027-03-01"), { mode: "days", value: 5 }, "2027-03-10")).toMatchObject({
      currentEnd: "2027-03-01",
      base: "2027-03-10",
      newDaysLeft: 5,
      state: "prueba",
    });
    expect(plan(trial("2027-03-01", "suspendida"), { mode: "days", value: 5 }, "2027-03-10")).toMatchObject({ state: "suspendida" });
  });
});
