import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("pagina marcador /", () => {
  test("responde 200, lang es-AR y titulo BENi", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "es-AR");
    await expect(page).toHaveTitle("BENi");
    await expect(page.getByRole("heading", { level: 1, name: "BENi" })).toBeVisible();
    await expect(page.getByText("En construcción")).toBeVisible();
  });

  test("la fuente Geist se carga desde el propio servidor (sin terceros)", async ({ page }) => {
    const externos: string[] = [];
    page.on("request", (r) => {
      const host = new URL(r.url()).hostname;
      if (host !== "127.0.0.1") externos.push(r.url());
    });
    await page.goto("/");
    const cargadas = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
    });
    expect(cargadas.some((f) => /geist/i.test(f)), `fuentes cargadas: ${cargadas.join(", ")}`).toBe(true);
    const familia = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(familia).toMatch(/geist/i);
    expect(externos).toEqual([]);
  });

  test("el fondo computado del body es el canvas #f5f5f5 y el texto es tinta #0a0a0a", async ({ page }) => {
    await page.goto("/");
    const { bg, color } = await page.evaluate(() => {
      const s = getComputedStyle(document.body);
      return { bg: s.backgroundColor, color: s.color };
    });
    expect(bg).toBe("rgb(245, 245, 245)");
    expect(color).toBe("rgb(10, 10, 10)");
  });

  test("sin scroll horizontal a 375px y a 320px", async ({ page }) => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/");
      const m = await page.evaluate(() => ({
        inner: window.innerWidth,
        doc: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));
      expect(m.inner, `viewport ${width}`).toBe(width);
      expect(m.doc, `scrollWidth ${width}`).toBeLessThanOrEqual(width);
      expect(m.body).toBeLessThanOrEqual(width);
    }
  });

  test("accesibilidad: axe WCAG 2.0/2.1 A y AA sin violaciones", async ({ page }) => {
    await page.goto("/");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      results.violations.map((v) => ({ id: v.id, impact: v.impact, nodos: v.nodes.length })),
    ).toEqual([]);
    expect(results.passes.length).toBeGreaterThan(5);
  });

  test("ruta inexistente responde 404 sin romper el layout", async ({ page }) => {
    const response = await page.goto("/no-existe-qa");
    expect(response?.status()).toBe(404);
    await expect(page.locator("html")).toHaveAttribute("lang", "es-AR");
  });

  test("el foco de teclado es visible (outline solido de 2px)", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "#x";
      a.id = "qa-probe";
      a.textContent = "probe";
      document.body.prepend(a);
    });
    await page.keyboard.press("Tab");
    await expect(page.locator("#qa-probe")).toBeFocused();
    const o = await page.evaluate(() => {
      const s = getComputedStyle(document.getElementById("qa-probe")!);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(o).toEqual({ style: "solid", width: "2px" });
  });
});
