import { describe, expect, it } from "vitest";
import { normalizeArPhone } from "./phone";

describe("normalizeArPhone", () => {
  it.each([
    "11 5555-0000",
    "+54 9 11 5555 0000",
    "011 15 5555-0000",
    "+5491155550000",
    "+54 11 5555-0000",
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
