import { afterEach, describe, expect, it, vi } from "vitest";
import { register } from "../instrumentation";
import { assertProductionConfig } from "./startup";

afterEach(() => vi.unstubAllEnvs());

describe("arranque en producción (D-36)", () => {
  it.each([undefined, "", "   "])("sin TRUSTED_IP_HEADER (%j) falla con un mensaje claro", (value) => {
    expect(() => assertProductionConfig({ NODE_ENV: "production", TRUSTED_IP_HEADER: value })).toThrow(
      /TRUSTED_IP_HEADER/,
    );
  });

  it("con el encabezado definido, o fuera de producción, arranca", () => {
    expect(() => assertProductionConfig({ NODE_ENV: "production", TRUSTED_IP_HEADER: "x-real-ip" })).not.toThrow();
    expect(() => assertProductionConfig({ NODE_ENV: "development" })).not.toThrow();
  });

  it("register() corta el proceso en el runtime de Node", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRUSTED_IP_HEADER", "");
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(error.mock.calls.flat().join(" ")).toContain("TRUSTED_IP_HEADER");
    vi.restoreAllMocks();
  });
});
