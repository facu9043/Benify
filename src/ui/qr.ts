import qrcode from "qrcode-generator";

const MARGEN = 4;

/** Trazo SVG de los módulos oscuros del QR (corrección M), con el margen de 4 módulos que pide el estándar. */
export function trazoQr(valor: string): { lado: number; modulos: number; trazo: string } {
  const qr = qrcode(0, "M");
  qr.addData(valor, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let trazo = "";
  for (let fila = 0; fila < n; fila += 1) {
    for (let col = 0; col < n; col += 1) {
      if (qr.isDark(fila, col)) trazo += `M${col + MARGEN} ${fila + MARGEN}h1v1h-1z`;
    }
  }
  return { lado: n + MARGEN * 2, modulos: n, trazo };
}
