import { describe, expect, it } from "vitest";
import { fromDraft, serverProblems, toDraft, validateDraft } from "./schedule-editor";

describe("editor de horario", () => {
  const weekly = [
    { weekday: 3, start: "15:00", end: "19:00" },
    { weekday: 3, start: "10:00", end: "13:00" },
    { weekday: 0, start: "10:00", end: "12:00" },
  ];

  it("ida y vuelta con la semana empezando el lunes", () => {
    const { weekly: back } = fromDraft(toDraft(weekly));
    expect(back).toEqual([
      { weekday: 3, start: "10:00", end: "13:00" },
      { weekday: 3, start: "15:00", end: "19:00" },
      { weekday: 0, start: "10:00", end: "12:00" },
    ]);
  });

  it("marca cada tramo con problema, no solo el primero", () => {
    const draft = toDraft([]);
    draft[1] = [
      { key: "a", start: "09:00", end: "13:00" },
      { key: "b", start: "12:00", end: "14:00" },
    ];
    draft[2] = [{ key: "c", start: "18:00", end: "10:00" }];
    draft[4] = [{ key: "d", start: "", end: "10:00" }];
    const problems = validateDraft(draft);
    expect(Object.keys(problems).sort()).toEqual(["b", "c", "d"]);
    expect(problems.b).toContain("09:00 a 13:00");
  });

  it("ubica el error del servidor en su tramo", () => {
    const { keys } = fromDraft(toDraft(weekly));
    expect(serverProblems({ "weekly.1": "Este tramo se superpone" }, keys)).toEqual({ [keys[1]!]: "Este tramo se superpone" });
  });
});
