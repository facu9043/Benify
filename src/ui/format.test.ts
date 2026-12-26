import { describe, expect, it } from "vitest";
import { addDays, formatArPhone, formatDateTime, formatDuration, formatPrice, initials, parsePriceInput, priceInputValue, safeNextPath, slugify } from "./format";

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

  it("acepta las rutas legítimas de la lista", () => {
    expect(safeNextPath("/panel")).toBe("/panel");
    expect(safeNextPath("/panel/agenda?dia=2026-12-26")).toBe("/panel/agenda?dia=2026-12-26");
    expect(safeNextPath("/panel/horarios")).toBe("/panel/horarios");
    expect(safeNextPath("/invitacion/x")).toBe("/invitacion/x");
    expect(safeNextPath("/panel/./agenda")).toBe("/panel/agenda");
    expect(safeNextPath("/admin")).toBe("/admin");
    expect(safeNextPath("/admin/invitaciones")).toBe("/admin/invitaciones");
    expect(safeNextPath("/invitacion-negocio/abc?continuar=1")).toBe("/invitacion-negocio/abc?continuar=1");
  });

  it("rechaza rutas que solo se parecen a las de la lista", () => {
    for (const payload of ["/administrador", "/invitacion-negocio/", "/invitacion-negocio", "/admin/../..//evil.example", "/paneles"]) {
      expect(safeNextPath(payload), payload).toBe("/panel");
    }
  });

  it("fecha y hora de Argentina", () => {
    expect(formatDateTime(new Date("2026-12-26T18:05:00Z"))).toBe("sáb 26 dic 2026, 15:05");
  });

  it("SEG-E6-01: valida después de normalizar (payloads del informe)", () => {
    for (const payload of [
      "/..//evil.example/robo",
      "/%2e%2e//evil.example/robo",
      "/%2E%2E//evil.example/robo",
      "/.%2e//evil.example/robo",
      "/a/../..//x",
      "/.//x",
      "/panel/../..//evil.example",
      "/panel/%2e%2e/%2e%2e//evil.example",
      "/invitacion/../..//evil.example",
    ]) {
      expect(safeNextPath(payload), payload).toBe("/panel");
    }
  });

  it("rechaza contrabarras, esquemas, hosts, control y escapes", () => {
    for (const payload of [
      "\\\\evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "/%5Cevil.example",
      "/%5cevil.example",
      "/panel/%5C%5Cevil.example",
      "/%2F%2Fevil.example",
      "/panel%2F..%2F..%2F%2Fevil.example",
      "https://evil.example",
      "HTTPS://evil.example",
      "https:evil.example",
      "https:/evil.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " /panel",
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r/evil.example",
      "/panel\u0000",
      "/panel/%09",
      "/panel/%00",
      "//evil.example/panel",
      "///evil.example",
      "/@evil.example",
      "/PANEL",
      "/Panel/agenda",
      "/INVITACION/x",
      "/panelx",
      "/invitacion/",
      "/invitacion",
      "/registro",
      "/",
      "panel",
      "",
      "/" + "a".repeat(600),
    ]) {
      expect(safeNextPath(payload), JSON.stringify(payload)).toBe("/panel");
    }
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
