"use client";

import { useMemo } from "react";
import { trazoQr } from "./qr";

/**
 * DIR-06: QR generado en el navegador. El valor no sale de la página: no se manda a ningún servicio ni se
 * registra; el SVG se dibuja con elementos de React, sin HTML armado como texto.
 */
export function CodigoQr({ valor, etiqueta, tamano = 200 }: { valor: string; etiqueta: string; tamano?: number }) {
  const { lado, trazo } = useMemo(() => trazoQr(valor), [valor]);
  return (
    <svg
      className="codigo-qr"
      role="img"
      aria-label={etiqueta}
      width={tamano}
      height={tamano}
      viewBox={`0 0 ${lado} ${lado}`}
      shapeRendering="crispEdges"
    >
      <rect width={lado} height={lado} fill="#ffffff" />
      <path d={trazo} fill="#0a0a0a" />
    </svg>
  );
}
