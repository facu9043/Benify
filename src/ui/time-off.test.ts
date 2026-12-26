import { describe, expect, it } from "vitest";
import { describeTimeOff, timeOffBody, zonedInstant } from "./time-off";

const base = { professionalId: "p", date: "2027-01-14", start: "13:00", end: "14:00", to: "2027-01-17", reason: " " };

describe("bloqueos", () => {
  it("arma instantes en la hora del negocio", () => {
    expect(zonedInstant("2027-01-14", "13:00")).toBe("2027-01-14T13:00:00.000-03:00");
  });

  it("vacaciones: del primer día a las 00:00 hasta el día siguiente al último", () => {
    expect(timeOffBody({ ...base, mode: "vacaciones" })).toEqual({
      professionalId: "p",
      startsAt: "2027-01-14T00:00:00.000-03:00",
      endsAt: "2027-01-18T00:00:00.000-03:00",
      kind: "vacaciones",
      reason: null,
    });
  });

  it("feriado: siempre de todo el negocio", () => {
    expect(timeOffBody({ ...base, mode: "feriado" })).toMatchObject({ professionalId: null, allDay: true, kind: "feriado" });
  });

  it("describe rangos", () => {
    expect(describeTimeOff({ startsAt: "2027-01-14T13:00:00-03:00", endsAt: "2027-01-14T14:00:00-03:00" })).toBe("jue 14 ene, 13:00 a 14:00");
    expect(describeTimeOff({ startsAt: "2027-01-14T00:00:00-03:00", endsAt: "2027-01-15T00:00:00-03:00" })).toBe("jue 14 ene, todo el día");
    expect(describeTimeOff({ startsAt: "2027-01-14T00:00:00-03:00", endsAt: "2027-01-18T00:00:00-03:00" })).toBe("jue 14 ene al dom 17 ene");
  });
});
