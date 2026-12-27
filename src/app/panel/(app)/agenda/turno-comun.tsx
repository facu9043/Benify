"use client";

import { useEffect, useState } from "react";
import type { SlotConflictDto } from "@/contracts/agenda";
import type { ProfessionalDto } from "@/contracts/professionals";
import type { ServiceDto } from "@/contracts/services";
import { api, ApiError, generalMessage } from "@/ui/api";
import { GrupoCampos } from "@/ui/components";
import { horaDe } from "@/ui/reserva";

/* ---------- Hora en pasos de 5 minutos (PP-5) ---------- */

const HORAS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
const MINUTOS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

export function SelectorHora({
  hora,
  onHora,
  error,
  disabled,
}: {
  hora: string;
  onHora: (hora: string) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const [h, m] = hora.split(":") as [string, string];
  return (
    <GrupoCampos legend="Hora" error={error} disabled={disabled}>
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="hora-h">
          Horas
        </label>
        <select id="hora-h" className="control num w-auto" value={h} onChange={(e) => onHora(`${e.target.value}:${m}`)}>
          {HORAS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <span aria-hidden="true" className="font-semibold">
          :
        </span>
        <label className="sr-only" htmlFor="hora-m">
          Minutos
        </label>
        <select id="hora-m" className="control num w-auto" value={m} onChange={(e) => onHora(`${h}:${e.target.value}`)}>
          {MINUTOS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </div>
    </GrupoCampos>
  );
}

/** "HH:MM" redondeada hacia abajo a 5 minutos. */
export const aCinco = (hora: string) => {
  const [h, m] = hora.split(":").map(Number) as [number, number];
  return `${String(h).padStart(2, "0")}:${String(Math.floor(m / 5) * 5).padStart(2, "0")}`;
};

/* ---------- Servicios y profesionales para cargar o mover ---------- */

export type Opciones =
  | { estado: "cargando" }
  | { estado: "error"; mensaje: string }
  | { estado: "ok"; servicios: ServiceDto[]; profesionales: ProfessionalDto[] };

export function useOpciones(intento = 0): Opciones {
  const [opciones, setOpciones] = useState<Opciones>({ estado: "cargando" });
  useEffect(() => {
    let vigente = true;
    Promise.all([api.get<ServiceDto[]>("/api/v1/panel/services"), api.get<ProfessionalDto[]>("/api/v1/panel/professionals")])
      .then(([servicios, profesionales]) => vigente && setOpciones({ estado: "ok", servicios, profesionales }))
      .catch((error) => vigente && setOpciones({ estado: "error", mensaje: generalMessage(error) }));
    return () => {
      vigente = false;
    };
  }, [intento]);
  return opciones;
}

/** Profesionales activos que hacen ese servicio (02.2). */
export function quienesHacen(opciones: Extract<Opciones, { estado: "ok" }>, serviceId: string) {
  const servicio = opciones.servicios.find((s) => s.id === serviceId);
  if (!servicio) return [];
  return opciones.profesionales.filter((p) => p.active && servicio.professionalIds.includes(p.id));
}

/* ---------- Errores al cargar o mover ---------- */

export type Problema =
  | { tipo: "confirmar"; codigo: "OVER_TIME_OFF" | "OUTSIDE_WORKING_HOURS"; mensaje: string }
  | { tipo: "error"; mensaje: string; campos?: Record<string, string> }
  | { tipo: "cambiado" }
  | { tipo: "solo-lectura"; mensaje: string };

export const TURNO_CAMBIADO = "Este turno cambió mientras lo mirabas. Revisá los datos y probá de nuevo.";

/** Traduce los 409/422 de crear y mover (02.4 a 02.8, 02.12, E8-05) a lo que muestra la pantalla. */
export function problemaDe(error: unknown, profesional: string): Problema {
  if (!(error instanceof ApiError)) return { tipo: "error", mensaje: "No pudimos guardar. Probá de nuevo." };
  const cuerpo = (error.body ?? {}) as { canConfirm?: boolean; conflict?: SlotConflictDto | null };
  switch (error.code) {
    case "APPOINTMENT_CHANGED":
      return { tipo: "cambiado" };
    case "READ_ONLY":
      return { tipo: "solo-lectura", mensaje: generalMessage(error) };
    case "OUTSIDE_WORKING_HOURS":
      if (cuerpo.canConfirm) return { tipo: "confirmar", codigo: "OUTSIDE_WORKING_HOURS", mensaje: `Está fuera del horario de atención de ${profesional}. ¿Cargarlo igual?` };
      return { tipo: "error", mensaje: "Está fuera del horario de atención." };
    case "OVER_TIME_OFF":
      if (cuerpo.canConfirm) return { tipo: "confirmar", codigo: "OVER_TIME_OFF", mensaje: "Ese horario está bloqueado. ¿Cargarlo igual?" };
      return { tipo: "error", mensaje: "Ese horario está bloqueado." };
    case "SLOT_TAKEN": {
      const c = cuerpo.conflict;
      if (c) return { tipo: "error", mensaje: `Ese horario se pisa con el turno de ${c.clientName}, de ${horaDe(c.startsAt)} a ${horaDe(c.endsAt)}. Elegí otro.` };
      return { tipo: "error", mensaje: "Ese horario se acaba de ocupar. Elegí otro: tus datos quedaron guardados." };
    }
    case "OUTSIDE_BOOKING_WINDOW":
      return { tipo: "error", mensaje: "Se puede cargar desde hoy y hasta 365 días hacia adelante." };
    case "VALIDATION_ERROR":
      return { tipo: "error", mensaje: "Revisá los campos marcados.", campos: error.fields };
    case "NETWORK":
      return { tipo: "error", mensaje: "No pudimos guardar. Probá de nuevo." };
    default:
      return { tipo: "error", mensaje: error.status >= 500 ? "No pudimos guardar. Probá de nuevo." : generalMessage(error) };
  }
}
