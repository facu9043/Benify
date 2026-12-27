import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MISS_LIMIT } from "@/server/security/miss-limit";
import { slugExists, slugIsKnown } from "@/server/services/slug-exists";
import nextConfig from "../next.config";
import { config, NOT_FOUND_HEADER, proxy } from "./proxy";

vi.mock("@/server/services/slug-exists", () => ({ slugExists: vi.fn(), slugIsKnown: vi.fn() }));
const exists = vi.mocked(slugExists);
const known = vi.mocked(slugIsKnown);

beforeEach(() => {
  exists.mockReset();
  known.mockReset();
  known.mockReturnValue(false);
  exists.mockImplementation(async (slug) => slug === "demo-barberia");
});

describe("matcher del Proxy", () => {
  it.each([
    "/demo-barberia",
    "/demo-barberia/reservar",
    "/no-existe-xyz",
    "/package.json",
    "/robots.txt",
    "/api",
    "/media",
    "/invitacion",
    "/panel-de-juan",
    "/registro-civil/reservar",
    "/panel/reservar",
  ])("corre en %s", (url) => {
    expect(matches({ config, url })).toBe(true);
  });

  it.each([
    "/",
    "/panel",
    "/panel/agenda",
    "/panel/equipo/abc",
    "/ingresar",
    "/ingresar/restablecer",
    "/registro",
    "/registro/revisa-tu-email",
    "/invitacion/abc",
    "/invitacion/reservar",
    "/invitacion-negocio/abc",
    "/invitacion-negocio/reservar",
    "/admin",
    "/media/negocio/foto.webp",
    "/media/reservar",
    "/api/v1/public/no-existe",
    "/api/auth/get-session",
    "/favicon.ico",
    "/_next/static/chunks/app.js",
    "/_next/image",
  ])("no corre en %s", (url) => {
    expect(matches({ config, url })).toBe(false);
  });
});

async function run(path: string, extra: Record<string, string> = {}) {
  const response = await proxy(new NextRequest(new URL(path, "http://localhost:3100"), { headers: extra }));
  return {
    next: response.headers.get("x-middleware-next"),
    mark: response.headers.get(`x-middleware-request-${NOT_FOUND_HEADER}`),
  };
}

const notFound = { next: "1", mark: "1" };
const through = { next: "1", mark: null };

describe("proxy", () => {
  it.each(["/demo-barberia", "/demo-barberia/reservar", "/Demo-Barberia"])("deja pasar %s", async (path) => {
    expect(await run(path)).toEqual(through);
    expect(exists).toHaveBeenCalledWith("demo-barberia");
  });

  it.each(["/no-existe-xyz", "/no-existe-xyz/reservar"])("marca como inexistente: %s", async (path) => {
    expect(await run(path)).toEqual(notFound);
  });

  it.each(["/package.json", "/api", "/panel/reservar", "/ab", "/a--b", "/%00%00%00"])(
    "marca sin consultar la base: %s",
    async (path) => {
      expect(await run(path)).toEqual(notFound);
      expect(exists).not.toHaveBeenCalled();
    },
  );

  it("descarta la marca que mande el navegador", async () => {
    expect(await run("/demo-barberia", { [NOT_FOUND_HEADER]: "1" })).toEqual(through);
  });

  it("si la base falla deja pasar y no registra la consulta", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    exists.mockRejectedValue(Object.assign(new Error("secreto@example.com"), { query: "select" }));
    expect(await run("/demo-barberia")).toEqual(through);
    expect(log.mock.calls.join()).not.toContain("secreto");
    log.mockRestore();
  });
});

describe("límite de 404 por IP (D-48)", () => {
  const from = (ip: string) => ({ "x-real-ip": ip });
  const status = async (path: string, ip: string) =>
    (await proxy(new NextRequest(new URL(path, "http://localhost:3100"), { headers: from(ip) }))).status;
  const exhaust = async (ip: string) => {
    for (let i = 0; i < MISS_LIMIT.max; i += 1) expect(await run(`/no-existe-${i}`, from(ip))).toEqual(notFound);
  };

  beforeEach(() => vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip"));
  afterEach(() => vi.unstubAllEnvs());

  it("el 404 número 61 es 429 con Retry-After y no consulta la base", async () => {
    await exhaust("198.51.100.1");
    exists.mockClear();
    const response = await proxy(new NextRequest("http://localhost:3100/otro-mas", { headers: from("198.51.100.1") }));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(response.headers.get("retry-after"))).toBeLessThanOrEqual(60);
    expect(await status("/package.json", "198.51.100.1")).toBe(429);
    expect(exists).not.toHaveBeenCalled();
    // Otra IP sigue viendo el 404 real.
    expect(await run("/otro-mas", from("198.51.100.2"))).toEqual(notFound);
  });

  it("un negocio ya conocido pasa aunque el cupo esté agotado", async () => {
    await exhaust("198.51.100.3");
    known.mockReturnValue(true);
    exists.mockClear();
    expect(await run("/demo-barberia", from("198.51.100.3"))).toEqual(through);
    expect(exists).not.toHaveBeenCalled();
  });

  it("las direcciones que existen no gastan cupo", async () => {
    for (let i = 0; i <= MISS_LIMIT.max; i += 1) {
      expect(await run("/demo-barberia", from("198.51.100.4"))).toEqual(through);
    }
  });

  it("una ráfaga en paralelo tampoco pasa del tope", async () => {
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => status(`/rafaga-${i}`, "198.51.100.5")));
    expect(results.filter((code) => code === 429)).toHaveLength(100 - MISS_LIMIT.max);
  });

  it("sin IP confiable no limita", async () => {
    for (let i = 0; i <= MISS_LIMIT.max; i += 1) expect(await run(`/sin-ip-${i}`)).toEqual(notFound);
  });
});

describe("rewrite del 404 en next.config", () => {
  it("cubre exactamente las direcciones del matcher y exige la marca del Proxy", async () => {
    const rewrites = await nextConfig.rewrites!();
    if (Array.isArray(rewrites)) throw new Error("se esperaba beforeFiles");
    expect(rewrites.beforeFiles!.map((rule) => rule.source)).toEqual(config.matcher);
    for (const rule of rewrites.beforeFiles!) expect(rule.has).toEqual([{ type: "header", key: NOT_FOUND_HEADER }]);
  });
});

describe("cabeceras de los links privados", () => {
  it("la página de invitación de dueño no sale en el referer, no se guarda ni se indexa", async () => {
    const rules = await nextConfig.headers!();
    const rule = rules.find((r) => r.source === "/invitacion-negocio/:path*");
    expect(Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]))).toEqual({
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    });
    // La regla general va antes: la privada la pisa.
    expect(rules.indexOf(rule!)).toBeGreaterThan(rules.findIndex((r) => r.source === "/:path*"));
  });

  it("el dev server no registra esas direcciones y el log redacta el token", async () => {
    const ignored = (nextConfig.logging as { incomingRequests: { ignore: RegExp[] } }).incomingRequests.ignore;
    const { redact } = await import("@/server/log");
    for (const url of [
      "/invitacion-negocio/TOKEN",
      "/api/v1/owner-invitations/TOKEN",
      "/api/v1/owner-invitations/TOKEN/activate",
    ]) {
      expect(ignored.some((pattern) => pattern.test(url)), url).toBe(true);
      expect(redact(url)).not.toContain("TOKEN");
    }
  });
});
