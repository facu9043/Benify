import { admitsAttendance, type AppointmentStatus } from "./appointment-status";

/** Tabla de permisos de la spec de la etapa 8 §3. Las pantallas usan los `can` que salen de acá. */
export interface PanelViewer {
  userId: string;
  role: "dueno" | "profesional";
  professionalId: string | null;
  suspended: boolean;
}

/** "Propio": el dueño alcanza todo el negocio; el profesional, los turnos asignados a él. */
export const canSeeAppointment = (viewer: PanelViewer, turn: { professionalId: string }): boolean =>
  viewer.role === "dueno" || (viewer.professionalId !== null && turn.professionalId === viewer.professionalId);

export function appointmentCan(
  viewer: PanelViewer,
  turn: { professionalId: string; status: AppointmentStatus; startsAt: Date; endsAt: Date },
  now: Date,
) {
  const write = !viewer.suspended && canSeeAppointment(viewer, turn);
  return {
    cancel: write && turn.status === "confirmado" && turn.endsAt > now,
    move: write && viewer.role === "dueno" && turn.status === "confirmado" && turn.startsAt > now,
    attendance: write && admitsAttendance(turn.status) && turn.startsAt <= now,
    resend: write,
  };
}

/** Cargar turnos en la agenda de ese profesional. */
export const canCreateFor = (viewer: PanelViewer, professional: { id: string; active: boolean }): boolean =>
  !viewer.suspended && professional.active && (viewer.role === "dueno" || professional.id === viewer.professionalId);

/** Ficha del cliente. La sección es solo del dueño; con datos borrados no queda nada por hacer. */
export function clientCan(
  viewer: PanelViewer,
  client: { anonymized: boolean; cancellableTurns: number; openTurns: number },
) {
  const write = !viewer.suspended && viewer.role === "dueno" && !client.anonymized;
  return {
    edit: write,
    cancelFuture: write && client.cancellableTurns > 0,
    anonymize: write && client.openTurns === 0,
  };
}
