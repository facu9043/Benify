import { describe, expect, it } from "vitest";
import { hasControlChars } from "./text";

describe("hasControlChars (D-43)", () => {
  it.each(["\u0000", "a\u0000b", "\u0001", "\u001b[31m", "\u007f", "\u0085", "a\nb", "a\tb"])("rechaza %j", (value) => {
    expect(hasControlChars(value)).toBe(true);
  });

  it.each(["", "Barbería Ñandú 💈", "a b", "O'Higgins 123 - 2° \"B\""])("acepta %j", (value) => {
    expect(hasControlChars(value)).toBe(false);
  });

  it("en varias líneas acepta saltos y tabulación, no el resto", () => {
    expect(hasControlChars("uno\r\ndos\ttres", { multiline: true })).toBe(false);
    expect(hasControlChars("uno\u0000", { multiline: true })).toBe(true);
    expect(hasControlChars("uno\u000b", { multiline: true })).toBe(true);
  });
});
