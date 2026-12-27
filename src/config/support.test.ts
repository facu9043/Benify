import { afterEach, describe, expect, it, vi } from "vitest";
import { supportEmail } from "./support";

describe("contacto de soporte (DIR-08)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sale de SUPPORT_EMAIL y, sin la variable, queda el provisorio", () => {
    vi.stubEnv("SUPPORT_EMAIL", " soporte@example.com ");
    expect(supportEmail()).toBe("soporte@example.com");
    vi.stubEnv("SUPPORT_EMAIL", "");
    expect(supportEmail()).toMatch(/^[^@\s]+@[^@\s]+$/);
  });
});
