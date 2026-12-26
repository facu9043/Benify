import { describe, expect, it } from "vitest";
import { weeklyScheduleSchema } from "../contracts/professionals";
import { findIntervalProblem } from "./schedule";

const t = (weekday: number, start: string, end: string) => ({ weekday, start, end });

describe("tramos del horario semanal", () => {
  it("acepta varios tramos, contiguos incluidos, y el mismo horario en otro día", () => {
    expect(findIntervalProblem([t(1, "09:00", "13:00"), t(1, "13:00", "19:00"), t(2, "09:00", "13:00")])).toBeNull();
    expect(findIntervalProblem([])).toBeNull();
  });

  it.each([
    ["inicio igual al fin", [t(1, "09:00", "09:00")], 0, "order"],
    ["cruza medianoche", [t(1, "22:00", "02:00")], 0, "order"],
    ["superpuestos", [t(1, "09:00", "13:00"), t(2, "09:00", "13:00"), t(1, "12:59", "14:00")], 2, "overlap"],
    ["contenido", [t(1, "09:00", "18:00"), t(1, "10:00", "11:00")], 1, "overlap"],
  ])("rechaza %s con el índice", (_name, weekly, index, reason) => {
    expect(findIntervalProblem(weekly)).toEqual({ index, reason });
  });

  it.each([t(1, "9:00", "10:00"), t(1, "09:00", "24:00"), t(7, "09:00", "10:00"), t(-1, "09:00", "10:00")])(
    "el contrato rechaza %j",
    (interval) => {
      expect(weeklyScheduleSchema.safeParse({ weekly: [interval] }).success).toBe(false);
    },
  );

  it("el contrato acepta 00:00 a 23:59 y señala el tramo con problema", () => {
    expect(weeklyScheduleSchema.safeParse({ weekly: [t(0, "00:00", "23:59")] }).success).toBe(true);
    const bad = weeklyScheduleSchema.safeParse({ weekly: [t(0, "09:00", "10:00"), t(0, "09:30", "11:00")] });
    expect(bad.error?.issues[0]?.path).toEqual(["weekly", 1]);
  });
});
