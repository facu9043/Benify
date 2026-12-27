import {
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  CirclePlay,
  Hourglass,
  MailX,
  OctagonPause,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { OwnerNotificationDto, OwnerNotificationKind, OwnerNotificationListDto } from "@/contracts/owner-notifications";
import { hrefAgenda } from "./agenda";
import { diaConMes, diaDe, horaDe, sumarDias } from "./reserva";

/**
 * Campanita del dueño (contrato revisión v1 §A y "A bis", DIR-16). Textos [A CONFIRMAR] armados desde
 * `kind` y los datos resueltos. Color e ícono por tipo: excepción a la paleta monocromática limitada a la
 * campanita (direccion-de-arte.md §11). El rojo es solo de lo negativo o urgente.
 */

export const MUCHOS_AVISOS = 10;

export interface TonoAviso {
  /** Texto e ícono: AA (4,5:1) sobre paper, surface-alt y el tinte. */
  color: string;
  /** Fondo del ícono. */
  tinte: string;
}

const ROJO: TonoAviso = { color: "#c4000a", tinte: "#fff0f0" };

export const TONOS: Record<OwnerNotificationKind, TonoAviso> = {
  turno_reservado: { color: "#15803d", tinte: "#ecfdf3" },
  turno_reprogramado_cliente: { color: "#b45309", tinte: "#fff7e6" },
  turno_cancelado_cliente: ROJO,
  email_no_enviado: ROJO,
  negocio_suspendido: ROJO,
  negocio_reactivado: { color: "#0f766e", tinte: "#e8faf7" },
  prueba_extendida: { color: "#6d28d9", tinte: "#f3efff" },
  profesional_se_unio: { color: "#1d4ed8", tinte: "#ecf2ff" },
};

export const ICONOS: Record<OwnerNotificationKind, LucideIcon> = {
  turno_reservado: CalendarPlus,
  turno_reprogramado_cliente: CalendarClock,
  turno_cancelado_cliente: CalendarX2,
  email_no_enviado: MailX,
  negocio_suspendido: OctagonPause,
  negocio_reactivado: CirclePlay,
  prueba_extendida: Hourglass,
  profesional_se_unio: UserPlus,
};

export const ETIQUETAS: Record<OwnerNotificationKind, string> = {
  turno_reservado: "Reserva nueva",
  turno_reprogramado_cliente: "Cambio de horario",
  turno_cancelado_cliente: "Canceló el cliente",
  email_no_enviado: "Email sin enviar",
  negocio_suspendido: "Negocio suspendido",
  negocio_reactivado: "Negocio activo",
  prueba_extendida: "Prueba extendida",
  profesional_se_unio: "Equipo",
};

const RESUMEN: Record<OwnerNotificationKind, [string, string]> = {
  turno_reservado: ["reserva nueva", "reservas nuevas"],
  turno_cancelado_cliente: ["cancelación", "cancelaciones"],
  turno_reprogramado_cliente: ["cambio de horario", "cambios de horario"],
  email_no_enviado: ["email sin enviar", "emails sin enviar"],
  profesional_se_unio: ["alta en el equipo", "altas en el equipo"],
  negocio_suspendido: ["aviso de suspensión", "avisos de suspensión"],
  negocio_reactivado: ["aviso de reactivación", "avisos de reactivación"],
  prueba_extendida: ["extensión", "extensiones"],
};

const ORDEN_RESUMEN: OwnerNotificationKind[] = [
  "negocio_suspendido",
  "email_no_enviado",
  "turno_cancelado_cliente",
  "turno_reprogramado_cliente",
  "turno_reservado",
  "profesional_se_unio",
  "prueba_extendida",
  "negocio_reactivado",
];

export const TEXTO_VACIO = "No tenés avisos.";
export const SUSPENDIDO_DUDAS = "Si tenés dudas, escribinos.";

/** "9+" desde 10; nada si es 0. */
export function textoContador(n: number): string | null {
  if (n <= 0) return null;
  return n > 9 ? "9+" : String(n);
}

export function nombreCampana(n: number): string {
  return n > 0 ? `Avisos, ${n} sin leer` : "Avisos";
}

const ddmmaaaa = (dia: string) => dia.split("-").reverse().join("/");
const fechaHora = (startsAt: string) => `${diaConMes(diaDe(startsAt))} a las ${horaDe(startsAt)}`;

export function textoAviso(aviso: OwnerNotificationDto): string {
  const t = aviso.appointment;
  switch (aviso.kind) {
    case "turno_reservado":
      return t
        ? `${t.clientName} reservó ${t.serviceName} con ${t.professionalName} para el ${fechaHora(t.startsAt)}.`
        : "Entró una reserva por tu página. El turno ya no está en la agenda.";
    case "turno_cancelado_cliente":
      return t
        ? `${t.clientName} canceló su turno de ${t.serviceName} con ${t.professionalName} del ${fechaHora(t.startsAt)}. El horario quedó libre.`
        : "Un cliente canceló su turno. El turno ya no está en la agenda.";
    case "turno_reprogramado_cliente":
      return t
        ? `${t.clientName} cambió el horario de su turno de ${t.serviceName}: ahora es el ${fechaHora(t.startsAt)} con ${t.professionalName}.`
        : "Un cliente cambió el horario de su turno. El turno ya no está en la agenda.";
    case "email_no_enviado":
      return t
        ? `No pudimos mandarle el email a ${t.clientName} por su turno del ${fechaHora(t.startsAt)}. Avisale vos o reenvialo desde el turno.`
        : "No pudimos mandar un email a un cliente. El turno ya no está en la agenda.";
    case "profesional_se_unio":
      return aviso.professional
        ? `${aviso.professional.name} aceptó la invitación y ya es parte de tu equipo.`
        : "Un profesional aceptó la invitación y se sumó a tu equipo.";
    case "negocio_suspendido":
      return "Tu negocio quedó suspendido. La página no toma reservas nuevas y el panel queda solo para ver. Los turnos ya reservados siguen en pie.";
    case "negocio_reactivado":
      return "Tu negocio volvió a estar activo: ya toma reservas y podés hacer cambios en el panel.";
    case "prueba_extendida":
      return aviso.data.trial
        ? `Te extendimos la prueba gratis hasta el ${ddmmaaaa(aviso.data.newEnd)}.`
        : `Extendimos el vencimiento de tu negocio hasta el ${ddmmaaaa(aviso.data.newEnd)}.`;
  }
}

export function etiquetaAviso(aviso: OwnerNotificationDto): string {
  if (aviso.kind === "prueba_extendida" && !aviso.data.trial) return "Vencimiento extendido";
  return ETIQUETAS[aviso.kind];
}

/** A dónde lleva tocar el aviso; null = solo se marca como leído. */
export function destinoAviso(aviso: OwnerNotificationDto): string | null {
  switch (aviso.kind) {
    case "turno_reservado":
    case "turno_cancelado_cliente":
    case "turno_reprogramado_cliente":
    case "email_no_enviado": {
      const t = aviso.appointment;
      if (!t) return null;
      const href = hrefAgenda({ dia: diaDe(t.startsAt), turno: t.id });
      return aviso.kind === "email_no_enviado" ? `${href}&seccion=emails` : href;
    }
    case "profesional_se_unio":
      return "/panel/equipo";
    default:
      return null;
  }
}

/** "Hoy", "Ayer" o "Lunes 21 de diciembre" (con el año si no es el actual), en hora argentina. */
export function etiquetaDia(dia: string, hoy: string): string {
  if (dia === hoy) return "Hoy";
  if (dia === sumarDias(hoy, -1)) return "Ayer";
  const texto = diaConMes(dia);
  const conAnio = dia.slice(0, 4) !== hoy.slice(0, 4) ? `${texto} de ${dia.slice(0, 4)}` : texto;
  return conAnio.charAt(0).toUpperCase() + conAnio.slice(1);
}

export interface GrupoDia {
  dia: string;
  titulo: string;
  avisos: OwnerNotificationDto[];
}

export function agruparPorDia(avisos: OwnerNotificationDto[], hoy: string): GrupoDia[] {
  const grupos: GrupoDia[] = [];
  for (const aviso of avisos) {
    const dia = diaDe(aviso.createdAt);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.dia === dia) ultimo.avisos.push(aviso);
    else grupos.push({ dia, titulo: etiquetaDia(dia, hoy), avisos: [aviso] });
  }
  return grupos;
}

export interface LineaResumen {
  kind: OwnerNotificationKind;
  cantidad: number;
  texto: string;
}

/** Con muchos sin leer, un resumen por tipo ("12 reservas nuevas"), lo urgente primero. */
export function resumenNoLeidos(lista: Pick<OwnerNotificationListDto, "unread" | "unreadByKind">): LineaResumen[] {
  if (lista.unread < MUCHOS_AVISOS) return [];
  return ORDEN_RESUMEN.filter((kind) => (lista.unreadByKind[kind] ?? 0) > 0).map((kind) => {
    const cantidad = lista.unreadByKind[kind];
    const [uno, varios] = RESUMEN[kind];
    return { kind, cantidad, texto: `${cantidad} ${cantidad === 1 ? uno : varios}` };
  });
}

/** Lo más nuevo primero: `created_at desc, id desc`, igual que la API. */
function antes(a: OwnerNotificationDto, b: OwnerNotificationDto): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Suma una página a lo que ya se ve: lo recién pedido pisa a lo viejo (p. ej. su `readAt`). */
export function combinar(actuales: OwnerNotificationDto[], nuevos: OwnerNotificationDto[]): OwnerNotificationDto[] {
  const porId = new Map(actuales.map((a) => [a.id, a]));
  for (const n of nuevos) porId.set(n.id, n);
  return [...porId.values()].sort(antes);
}

export function marcarLeidos(avisos: OwnerNotificationDto[], ids: Set<string> | "todos", ahora: string): OwnerNotificationDto[] {
  return avisos.map((a) => (a.readAt === null && (ids === "todos" || ids.has(a.id)) ? { ...a, readAt: ahora } : a));
}
