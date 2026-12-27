"use client";

import { useEffect, useRef } from "react";

export const REFRESCO_MS = 60_000;

/**
 * Refresco del panel (01.11, PP-10): cada 60 s y al volver a la pestaña, solo con la pestaña visible.
 * Lo usan la agenda y la campanita.
 */
export function useRefresco(refrescar: () => void, activo = true) {
  const ultimo = useRef(refrescar);
  useEffect(() => {
    ultimo.current = refrescar;
  }, [refrescar]);

  useEffect(() => {
    if (!activo) return;
    const tic = () => {
      if (document.visibilityState === "visible") ultimo.current();
    };
    const reloj = window.setInterval(tic, REFRESCO_MS);
    document.addEventListener("visibilitychange", tic);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", tic);
    };
  }, [activo]);
}
