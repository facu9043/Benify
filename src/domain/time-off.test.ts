import { describe, expect, it } from "vitest";
import { canDeleteTimeOff, type TimeOffViewer } from "./time-off";

const staff: TimeOffViewer = { userId: "u1", role: "profesional", professionalId: "p1" };

describe("canDeleteTimeOff (DIR-02)", () => {
  it("el dueño borra cualquiera, también sin autor", () => {
    const owner: TimeOffViewer = { userId: "u0", role: "dueno", professionalId: "p0" };
    expect(canDeleteTimeOff(owner, { professionalId: "p1", createdBy: "u1" })).toBe(true);
    expect(canDeleteTimeOff(owner, { professionalId: null, createdBy: null })).toBe(true);
  });

  it.each([
    ["propio de su agenda", { professionalId: "p1", createdBy: "u1" }, true],
    ["de su agenda, cargado por otro", { professionalId: "p1", createdBy: "u0" }, false],
    ["de su agenda, sin autor", { professionalId: "p1", createdBy: null }, false],
    ["de otra agenda, cargado por él", { professionalId: "p2", createdBy: "u1" }, false],
    ["de todo el negocio", { professionalId: null, createdBy: "u1" }, false],
  ])("profesional, %s", (_caso, block, expected) => {
    expect(canDeleteTimeOff(staff, block)).toBe(expected);
  });

  it("un profesional sin agenda vinculada no borra nada", () => {
    expect(canDeleteTimeOff({ ...staff, professionalId: null }, { professionalId: null, createdBy: "u1" })).toBe(false);
  });
});
