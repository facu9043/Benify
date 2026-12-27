"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgendaDto } from "@/contracts/agenda";
import { api, ApiError, generalMessage } from "@/ui/api";
import { diaDe } from "@/ui/reserva";

export const REFRESCO_MS = 60_000;

type Estado =
  | { tipo: "cargando" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "ok"; datos: AgendaDto; ruta: string; fallaRefresco: boolean };

/**
 * Agenda con refresco (01.11, PP-10): al volver a la pestaña y cada 60 s. El refresco no borra lo que se
 * ve; si falla, se conserva lo anterior. Una respuesta vieja nunca pisa a una más nueva.
 */
export function useAgenda(ruta: string) {
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const pedido = useRef(0);
  const rutaActual = useRef(ruta);

  const pedir = useCallback(async (silencioso: boolean) => {
    const numero = ++pedido.current;
    const destino = rutaActual.current;
    try {
      const datos = await api.get<AgendaDto>(destino);
      if (numero !== pedido.current) return;
      setEstado({ tipo: "ok", datos, ruta: destino, fallaRefresco: false });
    } catch (error) {
      if (numero !== pedido.current) return;
      if (error instanceof ApiError && error.status === 401) {
        const destino = new URL("/ingresar", window.location.origin);
        destino.searchParams.set("siguiente", window.location.pathname + window.location.search);
        window.location.assign(destino.href);
        return;
      }
      if (silencioso) {
        setEstado((actual) => (actual.tipo === "ok" ? { ...actual, fallaRefresco: true } : { tipo: "error", mensaje: generalMessage(error) }));
      } else {
        setEstado({ tipo: "error", mensaje: generalMessage(error) });
      }
    }
  }, []);

  useEffect(() => {
    // Cambió el día, la vista o el profesional: se muestra el esqueleto y se pide de nuevo.
    setEstado((actual) => (actual.tipo === "ok" && actual.ruta === ruta ? actual : { tipo: "cargando" }));
    rutaActual.current = ruta;
    void pedir(false);
  }, [ruta, pedir]);

  useEffect(() => {
    const refrescar = () => {
      if (document.visibilityState === "visible") void pedir(true);
    };
    const reloj = window.setInterval(refrescar, REFRESCO_MS);
    document.addEventListener("visibilitychange", refrescar);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", refrescar);
    };
  }, [pedir]);

  const recargar = useCallback(() => void pedir(true), [pedir]);
  const reintentar = useCallback(() => {
    setEstado({ tipo: "cargando" });
    void pedir(false);
  }, [pedir]);

  return { estado, recargar, reintentar };
}

/** "Hoy" en hora de Argentina, que cambia solo a la medianoche (E8-08, E8-09). */
export function useAhora(cadaMs = 30_000) {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const reloj = window.setInterval(() => setAhora(new Date()), cadaMs);
    return () => window.clearInterval(reloj);
  }, [cadaMs]);
  return { ahora, hoy: diaDe(ahora) };
}
