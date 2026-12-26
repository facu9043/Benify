import { describe, expect, it } from "vitest";
import { addDays, formatArPhone, formatDuration, formatPrice, initials, parsePriceInput, priceInputValue, safeNextPath, slugify } from "./format";

describe("precios", () => {
  it("formato argentino con espacio duro y 0 = Consultar", () => {
    expect(formatPrice(1_600_000)).toBe("$\u00a016.000");
    expect(formatPrice(1_600_050)).toBe("$\u00a016.000,50");
    expect(formatPrice(0)).toBe("Consultar");
  });

  it("lee lo que escribe una persona", () => {
    expect(parsePriceInput("16000")).toBe(1_600_000);
    expect(parsePriceInput("16.000")).toBe(1_600_000);
    expect(parsePriceInput("$ 16.000,5")).toBe(1_600_050);
    expect(parsePriceInput("0")).toBe(0);
    expect(parsePriceInput("")).toBeNull();
    expect(parsePriceInput("16,000.00")).toBeNull();
    expect(parsePriceInput("-5")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
  });

  it("ida y vuelta para editar", () => {
    expect(priceInputValue(1_600_050)).toBe("16.000,50");
    expect(parsePriceInput(priceInputValue(1_950_000))).toBe(1_950_000);
  });
});

describe("textos", () => {
  it("duracion", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(75)).toBe("1 h 15 min");
  });

  it("slug sugerido", () => {
    expect(slugify("Barbería Pulgar")).toBe("barberia-pulgar");
    expect(slugify("  Uñas & Pestañas  ")).toBe("unas-pestanas");
    expect(slugify("a".repeat(50)).length).toBe(40);
  });

  it("iniciales", () => {
    expect(initials("Nácar Uñas")).toBe("NU");
    expect(initials("Ombú")).toBe("OM");
  });

  it("suma dias", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("safeNextPath", () => {
  it("solo rutas internas", () => {
    expect(safeNextPath("/invitacion/abc?x=1")).toBe("/invitacion/abc?x=1");
    expect(safeNextPath("//evil.example")).toBe("/panel");
    expect(safeNextPath("/\\evil.example")).toBe("/panel");
    expect(safeNextPath("https://evil.example")).toBe("/panel");
    expect(safeNextPath("javascript:alert(1)")).toBe("/panel");
    expect(safeNextPath(null, "/x")).toBe("/x");
  });
});

describe("formatArPhone", () => {
  it("se lee y se vuelve a aceptar", () => {
    expect(formatArPhone("+5491155550000")).toBe("+54 9 11 5555-0000");
    expect(formatArPhone("+541145551234")).toBe("+54 11 4555-1234");
    expect(formatArPhone("+5493515550000")).toBe("+54 9 3515550000");
    expect(formatArPhone(null)).toBe("");
  });
});
