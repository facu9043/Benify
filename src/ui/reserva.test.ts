import { describe, expect, it } from "vitest";
import { generarIcs } from "./reserva";

describe("archivo .ics", () => {
  it("SEG-E6-08: ningún salto de línea del texto queda crudo, tampoco un \\r suelto", () => {
    const ics = generarIcs({
      id: "1",
      inicio: "2027-01-04T09:00:00.000-03:00",
      fin: "2027-01-04T10:00:00.000-03:00",
      titulo: "a\rb",
      lugar: "c\r\nd",
      descripcion: "e\nf",
      creado: new Date("2027-01-01T00:00:00Z"),
    });
    expect(ics).toContain("SUMMARY:a\\nb");
    expect(ics).toContain("LOCATION:c\\nd");
    expect(ics).toContain("DESCRIPTION:e\\nf");
    expect(ics.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });
});
