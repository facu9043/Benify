import type { AvailabilityDto, PublicBusinessDto, PublicServiceDto } from "@/contracts/public";
import { TIME_ZONE } from "./format";

/** Estado del flujo de reserva en la URL (docs/api/etapa-6.md §3). */
export interface ParamsReserva {
  servicio?: string | null;
  profesional?: string | null;
  dia?: string | null;
  hora?: string | null;
}

export type Paso = "servicio" | "profesional" | "horario" | "datos";

export interface EstadoReserva {
  paso: Paso;
  /** Pasos visibles en este flujo: sin "profesional" si el servicio lo hace una sola persona (HU-PRO-01). */
  pasos: Paso[];
  servicio: PublicServiceDto | null;
  profesionales: PublicBusinessDto["professionals"];
  /** "any" = cualquiera con lugar. */
  profesional: string | null;
  dia: string | null;
  hora: string | null;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const esDia = (value: string | null | undefined): value is string =>
  !!value && DIA.test(value) && !Number.isNaN(Date.parse(value));
export const esHora = (value: string | null | undefined): value is string => !!value && HORA.test(value);

export function leerParams(search: URLSearchParams): ParamsReserva {
  return {
    servicio: search.get("servicio"),
    profesional: search.get("profesional"),
    dia: search.get("dia"),
    hora: search.get("hora"),
  };
}

/** Servicios que se pueden reservar: los que hace al menos un profesional. */
export const serviciosReservables = (negocio: Pick<PublicBusinessDto, "services">) =>
  negocio.services.filter((s) => s.professionalIds.length > 0);

/** Antes de elegir servicio: hay paso de profesional si algún servicio lo hace más de una persona. */
export const conPasoProfesional = (negocio: Pick<PublicBusinessDto, "services">) =>
  serviciosReservables(negocio).some((s) => s.professionalIds.length > 1);

/**
 * Paso actual a partir de la URL. Un dato inválido o que ya no existe se descarta y se vuelve
 * al paso que le corresponde, así una URL vieja o editada a mano nunca rompe el flujo.
 */
export function resolverPaso(
  negocio: Pick<PublicBusinessDto, "services" | "professionals">,
  params: ParamsReserva,
): EstadoReserva {
  const reservables = serviciosReservables(negocio);
  const servicio = reservables.find((s) => s.id === params.servicio) ?? null;
  const profesionales = servicio ? negocio.professionals.filter((p) => servicio.professionalIds.includes(p.id)) : [];
  const unico = servicio ? profesionales.length === 1 : !conPasoProfesional(negocio);
  const pasos: Paso[] = unico ? ["servicio", "horario", "datos"] : ["servicio", "profesional", "horario", "datos"];
  const base = { pasos, servicio, profesionales, profesional: null, dia: null, hora: null };
  if (!servicio) return { ...base, paso: "servicio" };

  const profesional = unico
    ? profesionales[0]!.id
    : params.profesional === "any" || profesionales.some((p) => p.id === params.profesional)
      ? params.profesional!
      : null;
  if (!profesional) return { ...base, paso: "profesional" };

  const dia = esDia(params.dia) ? params.dia : null;
  const hora = dia && esHora(params.hora) ? params.hora : null;
  return { ...base, profesional, dia, hora, paso: hora ? "datos" : "horario" };
}

export function hrefReserva(slug: string, params: ParamsReserva): string {
  const search = new URLSearchParams();
  for (const key of ["servicio", "profesional", "dia", "hora"] as const) {
    const value = params[key];
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return `/${slug}/reservar${query ? `?${query}` : ""}`;
}

/* ---------- Fechas y horas, siempre en hora de Argentina (HU-DIS-05) ---------- */

const claveDia = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const reloj = new Intl.DateTimeFormat("es-AR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const semanaLarga = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long" });
const semanaCorta = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short" });
const mesLargo = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "long" });

const mediodia = (dia: string) => new Date(`${dia}T12:00:00Z`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Día `AAAA-MM-DD` de un instante, en hora de Argentina. */
export const diaDe = (instante: Date | string) => claveDia.format(new Date(instante));
/** `HH:MM` de un instante, en hora de Argentina. */
export const horaDe = (instante: Date | string) => reloj.format(new Date(instante));

export function sumarDias(dia: string, cantidad: number): string {
  return new Date(Date.parse(dia) + cantidad * 86_400_000).toISOString().slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
}

/** "jueves 14" */
export const diaLargo = (dia: string) => `${semanaLarga.format(mediodia(dia))} ${Number(dia.slice(8))}`;
/** "Jue" */
export const diaSemanaCorto = (dia: string) => capital(semanaCorta.format(mediodia(dia)).replace(/\.$/, ""));
/** "jueves 14 de enero" */
export const diaConMes = (dia: string) => `${diaLargo(dia)} de ${mesLargo.format(mediodia(dia))}`;
/** "Enero de 2027" */
export const mesDe = (dia: string) => `${capital(mesLargo.format(mediodia(dia)))} de ${dia.slice(0, 4)}`;

/** "hoy, sábado 26", "mañana, domingo 27" o "jueves 14". */
export function diaRelativo(dia: string, hoy: string): string {
  const distancia = diasEntre(hoy, dia);
  if (distancia === 0) return `hoy, ${diaLargo(dia)}`;
  if (distancia === 1) return `mañana, ${diaLargo(dia)}`;
  return diaLargo(dia);
}

export const lugaresTexto = (cantidad: number) => (cantidad === 1 ? "1 lugar" : `${cantidad} lugares`);

/** Primer día de la ventana de 14 días que contiene `dia`, contando desde hoy. */
export const VENTANA = 14;
export function inicioVentana(hoy: string, dia: string | null): string {
  if (!dia) return hoy;
  const distancia = diasEntre(hoy, dia);
  if (distancia <= 0) return hoy;
  return sumarDias(hoy, Math.floor(distancia / VENTANA) * VENTANA);
}

export type Franja = { nombre: "Mañana" | "Tarde" | "Noche"; horarios: AvailabilityDto["days"][number]["slots"] };

/** Agrupa los horarios del día en mañana (antes de las 12), tarde (12 a 20) y noche. */
export function franjas(horarios: AvailabilityDto["days"][number]["slots"]): Franja[] {
  const grupos: Franja[] = [
    { nombre: "Mañana", horarios: [] },
    { nombre: "Tarde", horarios: [] },
    { nombre: "Noche", horarios: [] },
  ];
  for (const slot of horarios) {
    const hora = Number(horaDe(slot.startsAt).slice(0, 2));
    grupos[hora < 12 ? 0 : hora < 20 ? 1 : 2]!.horarios.push(slot);
  }
  return grupos.filter((g) => g.horarios.length > 0);
}

/** Próximo día con lugar después de `dia`, mirando lo cargado y, si no, `nextAvailableDate`. */
export function proximoConLugar(disponibilidad: AvailabilityDto, dia: string): string | null {
  const enVentana = disponibilidad.days.find((d) => d.date > dia && d.status === "open");
  if (enVentana) return enVentana.date;
  const siguiente = disponibilidad.nextAvailableDate;
  return siguiente && siguiente > dia ? siguiente : null;
}

/* ---------- Mensajes de error del contrato (etapa-6-implementacion.md) ---------- */

export function mensajeReserva(code: string): string | null {
  switch (code) {
    case "OUTSIDE_BOOKING_WINDOW":
      return "Ese horario está fuera del plazo para reservar. Elegí otro.";
    case "OUTSIDE_WORKING_HOURS":
      return "Ese horario no está disponible. Elegí otro.";
    case "TOO_MANY_FUTURE_APPOINTMENTS":
      return "Ya tenés la cantidad máxima de turnos pendientes. Para sacar otro, comunicate con el negocio.";
    default:
      return null;
  }
}

/** Errores de campo del servidor (`client.phone`) a los campos del formulario. */
export const CAMPOS_SERVIDOR = {
  "client.name": "nombre",
  "client.phone": "telefono",
  "client.email": "email",
  comment: "comentario",
  acceptPrivacy: "privacidad",
} as const;

/* ---------- Contacto ---------- */

export const enlaceWhatsapp = (e164: string) => `https://wa.me/${e164.replace(/\D/g, "")}`;
export const enlaceTelefono = (e164: string) => `tel:${e164.replace(/[^\d+]/g, "")}`;
export const enlaceInstagram = (usuario: string) => `https://www.instagram.com/${encodeURIComponent(usuario)}/`;

/* ---------- Archivo .ics (decisión 16) ---------- */

function escaparIcs(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

const fechaIcs = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** Corta en 75 octetos (RFC 5545 §3.1) sin partir un carácter UTF-8. */
function plegar(linea: string): string {
  const encoder = new TextEncoder();
  const partes: string[] = [];
  let actual = "";
  let largo = 0;
  for (const caracter of linea) {
    const bytes = encoder.encode(caracter).length;
    const limite = partes.length === 0 ? 75 : 74;
    if (largo + bytes > limite) {
      partes.push(actual);
      actual = "";
      largo = 0;
    }
    actual += caracter;
    largo += bytes;
  }
  partes.push(actual);
  return partes.join("\r\n ");
}

export function generarIcs(turno: {
  id: string;
  inicio: string;
  fin: string;
  titulo: string;
  lugar: string | null;
  descripcion: string;
  creado: Date;
}): string {
  const lineas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BENi//Turnos//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${turno.id}@beni`,
    `DTSTAMP:${fechaIcs(turno.creado.toISOString())}`,
    `DTSTART:${fechaIcs(turno.inicio)}`,
    `DTEND:${fechaIcs(turno.fin)}`,
    `SUMMARY:${escaparIcs(turno.titulo)}`,
    ...(turno.lugar ? [`LOCATION:${escaparIcs(turno.lugar)}`] : []),
    `DESCRIPTION:${escaparIcs(turno.descripcion)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lineas.map(plegar).join("\r\n") + "\r\n";
}
