import { describe, expect, it } from "vitest";
import { trazoQr } from "./qr";

const URI = "otpauth://totp/BENi:admin%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=BENi";

describe("trazoQr (DIR-06)", () => {
  it("arma un QR cuadrado con margen de 4 módulos y tamaño de versión válido", () => {
    const { lado, modulos, trazo } = trazoQr(URI);
    expect((modulos - 17) % 4).toBe(0);
    expect(modulos).toBeGreaterThanOrEqual(21);
    expect(lado).toBe(modulos + 8);
    expect(trazo).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
  });

  it("dibuja los tres patrones de posición en las esquinas", () => {
    const { modulos, trazo } = trazoQr(URI);
    const oscuro = new Set(trazo.split("z").filter(Boolean).map((m) => m.slice(1, m.indexOf("h"))));
    const esquinas = [
      [0, 0],
      [modulos - 7, 0],
      [0, modulos - 7],
    ];
    for (const [x, y] of esquinas) {
      for (let i = 0; i < 7; i += 1) {
        expect(oscuro.has(`${x! + i + 4} ${y! + 4}`)).toBe(true);
        expect(oscuro.has(`${x! + 4} ${y! + i + 4}`)).toBe(true);
      }
    }
  });

  it("es determinista y cambia con el valor", () => {
    expect(trazoQr(URI).trazo).toBe(trazoQr(URI).trazo);
    expect(trazoQr(URI).trazo).not.toBe(trazoQr(`${URI}x`).trazo);
  });
});
