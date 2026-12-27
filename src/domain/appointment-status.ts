/**
 * D-66: estados de un turno que ocupan su horario. Es la única lista: la usan el motor de
 * disponibilidad y el panel; la restricción `appointment_no_overlap` de la base tiene que coincidir
 * (lo comprueba `tests/db/contrato.test.ts`).
 */
export const OCCUPYING_STATUSES = ["confirmado", "asistio"] as const;

export type AppointmentStatus =
  | (typeof OCCUPYING_STATUSES)[number]
  | "no_vino"
  | "cancelado_por_cliente"
  | "cancelado_por_negocio";

/** HU-PAN-04: estados en los que se marca, corrige o quita Vino / No vino. No depende de la ocupación. */
export const admitsAttendance = (status: AppointmentStatus): boolean =>
  status === "confirmado" || status === "asistio" || status === "no_vino";

/**
 * Marca de lo que la persona estaba mirando (E8-05): cambia si el turno cambia de estado, de horario
 * o de profesional. Se devuelve con cada turno y se manda al actuar sobre él.
 */
export const appointmentVersion = (turn: { status: AppointmentStatus; startsAt: Date; professionalId: string }): string =>
  `${turn.status}.${turn.startsAt.getTime()}.${turn.professionalId}`;
