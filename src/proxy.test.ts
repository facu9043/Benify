import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { slugExists } from "@/server/services/slug-exists";
import nextConfig from "../next.config";
import { config, NOT_FOUND_HEADER, proxy } from "./proxy";

vi.mock("@/server/services/slug-exists", () => ({ slugExists: vi.fn() }));
const exists = vi.mocked(slugExists);

beforeEach(() => {
  exists.mockReset();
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

describe("rewrite del 404 en next.config", () => {
  it("cubre exactamente las direcciones del matcher y exige la marca del Proxy", async () => {
    const rewrites = await nextConfig.rewrites!();
    if (Array.isArray(rewrites)) throw new Error("se esperaba beforeFiles");
    expect(rewrites.beforeFiles!.map((rule) => rule.source)).toEqual(config.matcher);
    for (const rule of rewrites.beforeFiles!) expect(rule.has).toEqual([{ type: "header", key: NOT_FOUND_HEADER }]);
  });
});
