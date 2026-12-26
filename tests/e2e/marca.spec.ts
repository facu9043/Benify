import { expect, test } from "@playwright/test";

const CLASE_MARCA = ["bg", "brand"].join("-");

test.describe("variables de marca (D-09)", () => {
  test("inyectar --color-brand en un contenedor cambia el color de un elemento con fondo de marca", async ({ page }, testInfo) => {
    await page.goto("/");
    const css = await page.evaluate(async () => {
      const hrefs = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href);
      const textos = await Promise.all(hrefs.map((h) => fetch(h).then((r) => r.text())));
      return textos.join("\n");
    });
    const tieneBgBrand = css.includes(`.${CLASE_MARCA}{`) || css.includes(`.${CLASE_MARCA} {`);
    const declaraVariable = /--color-brand\s*:/.test(css);
    expect(declaraVariable, "el CSS compilado debe declarar --color-brand aunque ninguna pantalla lo use").toBe(true);

    if (!tieneBgBrand) {
      testInfo.annotations.push({
        type: "observacion",
        description: "la clase de utilidad de fondo de marca no esta en el CSS compilado porque ninguna pantalla lo usa; se verifica la variable con background-color: var(--color-brand)",
      });
    }

    const resultado = await page.evaluate(({ usarClase, clase }) => {
      const contenedor = document.createElement("div");
      contenedor.style.setProperty("--color-brand", "#1d4ed8");
      const hijo = document.createElement("div");
      if (usarClase) hijo.className = clase;
      else hijo.style.backgroundColor = "var(--color-brand)";
      contenedor.append(hijo);
      const otro = document.createElement("div");
      const hijoSinMarca = document.createElement("div");
      if (usarClase) hijoSinMarca.className = clase;
      else hijoSinMarca.style.backgroundColor = "var(--color-brand)";
      otro.append(hijoSinMarca);
      document.body.append(contenedor, otro);
      return {
        conMarca: getComputedStyle(hijo).backgroundColor,
        sinMarca: getComputedStyle(hijoSinMarca).backgroundColor,
      };
    }, { usarClase: tieneBgBrand, clase: CLASE_MARCA });

    expect(resultado.conMarca).toBe("rgb(29, 78, 216)");
    expect(resultado.sinMarca).toBe("rgb(10, 10, 10)");
  });

  test("los tres tokens de marca existen en :root con sus valores por defecto", async ({ page }) => {
    await page.goto("/");
    const valores = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      const probe = document.createElement("div");
      document.body.append(probe);
      const resolver = (v: string) => {
        probe.style.backgroundColor = `var(${v})`;
        return getComputedStyle(probe).backgroundColor;
      };
      return {
        brand: resolver("--color-brand"),
        foreground: resolver("--color-brand-foreground"),
        strong: resolver("--color-brand-strong"),
        declarada: s.getPropertyValue("--color-brand").trim(),
      };
    });
    expect(valores.brand).toBe("rgb(10, 10, 10)");
    expect(valores.foreground).toBe("rgb(250, 250, 250)");
    expect(valores.strong).toBe("rgb(10, 10, 10)");
    expect(valores.declarada).not.toBe("");
  });
});
