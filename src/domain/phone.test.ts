import { describe, expect, it } from "vitest";
import {
  FOREIGN_PHONE_MESSAGE,
  isArMobile,
  normalizeArPhone,
  PHONE_MESSAGE,
  phoneErrorMessage,
  phoneKey,
} from "./phone";

describe("normalizeArPhone", () => {
  it.each([
    "11 5555-0000",
    "+54 9 11 5555 0000",
    "011 15 5555-0000",
    "+5491155550000",
    "549 11 5555 0000",
    "0054 9 11 5555-0000",
    "(011) 5555-0000",
    "9 11 5555 0000",
    "11 15 5555 0000",
  ])("%s -> +5491155550000", (raw) => {
    expect(normalizeArPhone(raw)).toBe("+5491155550000");
  });

  it.each([
    ["0351 15 555-0000", "+5493515550000"],
    ["351 5550000", "+5493515550000"],
    ["02944 15 55-0000", "+5492944550000"],
    ["0299 154-550000", "+5492994550000"],
  ])("interior: %s", (raw, expected) => {
    expect(normalizeArPhone(raw)).toBe(expected);
  });

  it.each(["", "5555-0000", "15 5555-0000", "+1 415 555 0000", "11 5555 000", "11 5555 00000", "abc 11 5555 0000", "41 5555-0000", "++54 11"])(
    "rechaza %j",
    (raw) => {
      expect(normalizeArPhone(raw)).toBeNull();
    },
  );
});

describe("criterios de aceptación de teléfonos (D-38)", () => {
  it.each([
    ["CA-TEL-01", "+54 9 11 5555 0000", "+5491155550000"],
    ["CA-TEL-02 fijo, sin agregar el 9", "+54 11 4555-1234", "+541145551234"],
    ["CA-TEL-02 fijo con 0054", "0054 11 4555-1234", "+541145551234"],
    ["CA-TEL-02 fijo sin el signo", "54 11 4555-1234", "+541145551234"],
    ["CA-TEL-03 CABA", "011 15 5555-0000", "+5491155550000"],
    ["CA-TEL-03 Córdoba", "0351 15 555-0000", "+5493515550000"],
    ["CA-TEL-03 Bariloche", "02944 15 55-0000", "+5492944550000"],
    ["CA-TEL-04 sin 0", "11 5555-0000", "+5491155550000"],
    ["CA-TEL-04 con 0", "011 5555-0000", "+5491155550000"],
    ["CA-TEL-06 paréntesis", "+54 9 (11) 5555-0000", "+5491155550000"],
    ["CA-TEL-06 sin +", "54 9 11 5555 0000", "+5491155550000"],
    ["CA-TEL-06 0054", "0054 9 11 5555 0000", "+5491155550000"],
    ["internacional con 15 es celular", "+54 011 15 5555-0000", "+5491155550000"],
  ])("%s: %s", (_ca, raw, expected) => {
    expect(normalizeArPhone(raw)).toBe(expected);
    // Volver a normalizar lo guardado no lo cambia.
    expect(normalizeArPhone(expected)).toBe(expected);
  });

  it.each(["5555-0000", "15 5555-0000", "123", "abc"])("CA-TEL-05: rechaza %j", (raw) => {
    expect(normalizeArPhone(raw)).toBeNull();
    expect(phoneKey(raw)).toBeNull();
  });

  it("distingue celular de fijo", () => {
    expect([isArMobile("+5491155550000"), isArMobile("+541145551234")]).toEqual([true, false]);
  });
});

describe("phoneKey (D-39)", () => {
  it.each(["+54 9 11 5555 0000", "+54 11 5555 0000", "011 15 5555-0000", "11 5555-0000"])("%s -> 1155550000", (raw) => {
    expect(phoneKey(raw)).toBe("1155550000");
  });

  it("números distintos dan claves distintas", () => {
    expect(phoneKey("+54 351 555-0000")).toBe("3515550000");
    expect(phoneKey("+54 9 11 5555 0001")).not.toBe(phoneKey("+54 9 11 5555 0000"));
  });
});

describe("solo teléfonos de Argentina (CA-TEL-12, DIR-03)", () => {
  it.each(["+1 212 555 0000", "+34 600 000 000", "0034 600000000", "+598 99 123 456", "00 1 212 555 0000"])(
    "%s es extranjero",
    (raw) => {
      expect(normalizeArPhone(raw)).toBeNull();
      expect(phoneErrorMessage(raw)).toBe(FOREIGN_PHONE_MESSAGE);
    },
  );

  it.each(["+54 9 11 5555 0000", "+(54) 9 11 5555 0000", "+ 54 11 4555-1234", "0054 9 11 5555 0000", "11 5555-0000"])(
    "%s sigue valiendo",
    (raw) => {
      expect(phoneErrorMessage(raw)).toBeNull();
    },
  );

  it("un número mal escrito que no es extranjero pide el código de área", () => {
    expect(phoneErrorMessage("5555-0000")).toBe(PHONE_MESSAGE);
    expect(phoneErrorMessage("+54 11")).toBe(PHONE_MESSAGE);
    expect(phoneErrorMessage("abc")).toBe(PHONE_MESSAGE);
  });
});
