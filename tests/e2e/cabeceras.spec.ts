import { expect, test, type Response } from "@playwright/test";

const REQUERIDAS: Record<string, RegExp> = {
  "x-content-type-options": /^nosniff$/i,
  "x-frame-options": /^DENY$/i,
  "referrer-policy": /^strict-origin-when-cross-origin$/i,
  "permissions-policy": /camera=\(\).*microphone=\(\).*geolocation=\(\)/,
  "content-security-policy": /frame-ancestors 'none'.*base-uri 'self'.*form-action 'self'.*object-src 'none'/,
};

function revisar(response: Response, etiqueta: string) {
  const headers = response.headers();
  for (const [nombre, patron] of Object.entries(REQUERIDAS)) {
    expect(headers[nombre], `${etiqueta}: falta o no coincide ${nombre} (${response.url()})`).toMatch(patron);
  }
  expect(headers["x-powered-by"], `${etiqueta}: X-Powered-By (${response.url()})`).toBeUndefined();
}

test.describe("SEG-E2-04: cabeceras de seguridad que ve el navegador", () => {
  test("todas las respuestas de /, sus recursos y un 404 las traen y ninguna trae X-Powered-By", async ({ page }) => {
    const vistas: Response[] = [];
    page.on("response", (r) => {
      if (new URL(r.url()).hostname === "127.0.0.1") vistas.push(r);
    });
    const raiz = await page.goto("/");
    expect(raiz?.status()).toBe(200);
    await page.waitForLoadState("networkidle");
    const tipos = new Set(vistas.map((r) => r.request().resourceType()));
    expect(tipos.has("document")).toBe(true);
    expect(tipos.has("stylesheet") || tipos.has("script") || tipos.has("font")).toBe(true);
    for (const r of vistas) revisar(r, "recurso de /");
    const notFound = await page.goto("/ruta-que-no-existe-qa");
    expect(notFound?.status()).toBe(404);
    revisar(notFound!, "404");
    test.info().annotations.push({ type: "observacion", description: `recursos revisados: ${vistas.length} (${[...tipos].join(", ")})` });
  });

  test("las respuestas de la API (JSON 401, error de auth, media 404) tambien las traen y no se cachean", async ({ page, baseURL }) => {
    await page.goto("/");
    const me = await page.request.get(`${baseURL}/api/v1/panel/me`);
    expect(me.status()).toBe(401);
    for (const nombre of Object.keys(REQUERIDAS)) expect(me.headers()[nombre], `api ${nombre}`).toMatch(REQUERIDAS[nombre]!);
    expect(me.headers()["x-powered-by"]).toBeUndefined();
    expect(me.headers()["cache-control"]).toBe("no-store");
    const auth = await page.request.get(`${baseURL}/api/auth/get-session`);
    for (const nombre of Object.keys(REQUERIDAS)) expect(auth.headers()[nombre], `auth ${nombre}`).toMatch(REQUERIDAS[nombre]!);
    const media = await page.request.get(`${baseURL}/media/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.webp`);
    expect(media.status()).toBe(404);
    expect(media.headers()["x-content-type-options"]).toBe("nosniff");
    expect(media.headers()["x-powered-by"]).toBeUndefined();
  });

  test("el navegador hace cumplir X-Frame-Options/frame-ancestors: la pagina no se puede incrustar", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.id = "qa-frame";
      frame.src = "/";
      document.body.append(frame);
    });
    const frame = page.frameLocator("#qa-frame");
    await expect(frame.locator("h1")).toHaveCount(0, { timeout: 3000 });
    await page.waitForTimeout(500);
    const url = page.frames().find((f) => f !== page.mainFrame())?.url() ?? "";
    expect(url, "el marco bloqueado termina en una pagina de error del navegador").toMatch(/^chrome-error:|^about:blank$/);
  });

  test("CORS: una pagina de otro origen no puede leer la API con las cookies del usuario", async ({ page, baseURL }) => {
    await page.route("http://sitio-ajeno.test/", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>ajeno</body></html>" }),
    );
    await page.goto("http://sitio-ajeno.test/");
    const resultado = await page.evaluate(async (url) => {
      try {
        const r = await fetch(`${url}/api/v1/panel/me`, { credentials: "include" });
        return { leyo: true, status: r.status };
      } catch (error) {
        return { leyo: false, error: String(error) };
      }
    }, baseURL!);
    expect(resultado.leyo).toBe(false);
    const preflight = await page.request.fetch(`${baseURL}/api/v1/panel/business`, {
      method: "OPTIONS",
      headers: { origin: "http://sitio-ajeno.test", "access-control-request-method": "POST" },
    });
    expect(preflight.headers()["access-control-allow-origin"]).toBeUndefined();
  });

  test("HSTS: se informa que trae el servidor en modo produccion local", async ({ page }) => {
    const r = await page.goto("/");
    const hsts = r!.headers()["strict-transport-security"];
    test.info().annotations.push({ type: "observacion", description: `Strict-Transport-Security en http://127.0.0.1: ${hsts ?? "ausente"}` });
    expect(hsts === undefined || /max-age=\d+/.test(hsts)).toBe(true);
  });
});
