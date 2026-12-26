import { describe, expect, it } from "vitest";
import { slugSchema } from "../contracts/slug";
import { RESERVED_SLUGS, isReservedSlug, isValidSlugFormat, parseSlug } from "./slug";

describe("slug: formato", () => {
  it.each(["barberia-pulgar", "abc", "a1b", "demo-unas", "a".repeat(40), "123", "a-b-c"])(
    "acepta %s",
    (slug) => {
      expect(isValidSlugFormat(slug)).toBe(true);
    },
  );

  it.each([
    "Barberia_Pulgar",
    "-ab",
    "ab-",
    "a--b",
    "ab",
    "a",
    "",
    "a".repeat(41),
    "con espacio",
    "tildé",
    "ñandu",
    "a.b",
    "a/b",
    "../x",
  ])("rechaza %j", (slug) => {
    expect(isValidSlugFormat(slug)).toBe(false);
  });

  it("acepta el largo maximo 40 y rechaza 41", () => {
    expect(isValidSlugFormat("a".repeat(40))).toBe(true);
    expect(isValidSlugFormat("a".repeat(41))).toBe(false);
  });
});

describe("slug: mayusculas", () => {
  it("normaliza a minusculas antes de validar (CL-16)", () => {
    expect(parseSlug("Barberia-Pulgar")).toEqual({ ok: true, slug: "barberia-pulgar" });
    expect(parseSlug("  DEMO-UNAS ")).toEqual({ ok: true, slug: "demo-unas" });
  });

  it("isValidSlugFormat exige minusculas ya normalizadas", () => {
    expect(isValidSlugFormat("Barberia")).toBe(false);
  });
});

describe("slug: reservadas", () => {
  it("incluye las del contrato y las de la spec HU-NEG-02", () => {
    for (const s of ["admin", "api", "panel", "beni", "cancelar", "super-admin", "_next", "robots.txt"]) {
      expect(RESERVED_SLUGS).toContain(s);
    }
  });

  it("rechaza reservadas validas por formato, sin importar mayusculas", () => {
    expect(parseSlug("admin")).toEqual({ ok: false, reason: "reserved" });
    expect(parseSlug("ADMIN")).toEqual({ ok: false, reason: "reserved" });
    expect(parseSlug("super-admin")).toEqual({ ok: false, reason: "reserved" });
    expect(isReservedSlug("Beni")).toBe(true);
  });

  it("toda reservada esta en minusculas", () => {
    for (const s of RESERVED_SLUGS) expect(s).toBe(s.toLowerCase());
  });

  it("formato invalido se reporta como format", () => {
    expect(parseSlug("a--b")).toEqual({ ok: false, reason: "format" });
    expect(parseSlug("_next")).toEqual({ ok: false, reason: "format" });
  });
});

describe("contrato Zod del slug", () => {
  it("devuelve el slug normalizado", () => {
    expect(slugSchema.parse("Barberia-Pulgar")).toBe("barberia-pulgar");
  });

  it("informa el motivo", () => {
    const reserved = slugSchema.safeParse("admin");
    const format = slugSchema.safeParse("a--b");
    expect(reserved.success).toBe(false);
    expect(reserved.success ? null : reserved.error.issues[0]?.message).toBe("SLUG_RESERVED");
    expect(format.success ? null : format.error.issues[0]?.message).toBe("SLUG_FORMAT");
  });

  it("rechaza no-strings", () => {
    expect(slugSchema.safeParse(123).success).toBe(false);
  });
});
