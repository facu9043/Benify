"use client";

import { Ban, Check, MailWarning, TriangleAlert, UserCheck, UserX, type LucideIcon } from "lucide-react";
import type { AppointmentStatus } from "@/domain/appointment-status";
import { ESTADO_TEXTO } from "./agenda";
import { Icono } from "./icono";

const ESTADO_ESTILO: Record<AppointmentStatus, { icon: LucideIcon; clase: string; tarjeta: string }> = {
  confirmado: { icon: Check, clase: "badge--solida", tarjeta: "" },
  asistio: { icon: UserCheck, clase: "badge--suave", tarjeta: "turno--asistio" },
  no_vino: { icon: UserX, clase: "badge--trazos", tarjeta: "turno--novino" },
  cancelado_por_cliente: { icon: Ban, clase: "badge--borde", tarjeta: "turno--cancelado" },
  cancelado_por_negocio: { icon: Ban, clase: "badge--borde", tarjeta: "turno--cancelado" },
};

export const claseTarjeta = (status: AppointmentStatus) => ESTADO_ESTILO[status].tarjeta;

/** Estado con ícono y palabra: no depende del color (spec §4). */
export function EstadoTurno({ status }: { status: AppointmentStatus }) {
  const { icon, clase } = ESTADO_ESTILO[status];
  return (
    <span className={`badge ${clase}`}>
      <Icono icon={icon} />
      {ESTADO_TEXTO[status]}
    </span>
  );
}

/** 01.6 y aviso de email: "Fuera de horario", "Sobre un bloqueo", "Email no enviado". */
export function MarcasTurno({
  outsideHours,
  overTimeOff,
  emailIssue,
}: {
  outsideHours: boolean;
  overTimeOff: boolean;
  emailIssue: boolean;
}) {
  if (!outsideHours && !overTimeOff && !emailIssue) return null;
  return (
    <span className="turno__marcas">
      {outsideHours ? (
        <span className="badge badge--alerta">
          <Icono icon={TriangleAlert} />
          Fuera de horario
        </span>
      ) : null}
      {overTimeOff ? (
        <span className="badge badge--alerta">
          <Icono icon={TriangleAlert} />
          Sobre un bloqueo
        </span>
      ) : null}
      {emailIssue ? (
        <span className="badge badge--alerta">
          <Icono icon={MailWarning} />
          Email no enviado
        </span>
      ) : null}
    </span>
  );
}
