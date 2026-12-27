import type { AgendaAppointmentDto, AgendaDto } from "@/contracts/agenda";
import type { AppointmentStatus } from "@/domain/appointment-status";
import { diaDe, diasEntre, horaDe, sumarDias } from "./reserva";

/* ---------- Estado de la URL de la agenda ---------- */

export type VistaAgenda = "dia" | "semana";

export interface ParamsAgenda {
  dia: string | null;
  vista: VistaAgenda;
  pro: string | null;
  turno: string | null;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerParamsAgenda(search: URLSearchParams): ParamsAgenda {
  const dia = search.get("dia");
  const pro = search.get("pro");
  const turno = search.get("turno");
  return {
    dia: dia && DIA.test(dia) && !Number.isNaN(Date.parse(dia)) ? dia : null,
    vista: search.get("vista") === "semana" ? "semana" : "dia",
    pro: pro && UUID.test(pro) ? pro : null,
    turno: turno && UUID.test(turno) ? turno : null,
  };
}

export function hrefAgenda(params: Partial<ParamsAgenda>): string {
  const query = new URLSearchParams();
  if (params.dia) query.set("dia", params.dia);
  if (params.vista === "semana") query.set("vista", "semana");
  if (params.pro) query.set("pro", params.pro);
  if (params.turno) query.set("turno", params.turno);
  const text = query.toString();
  return `/panel/agenda${text ? `?${text}` : ""}`;
}

/** Lunes de la semana del día (la semana va de lunes a domingo, 01.10). */
export function lunesDe(dia: string): string {
  const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return sumarDias(dia, -((semana + 6) % 7));
}

/* ---------- Estados ---------- */

export const ESTADO_TEXTO: Record<AppointmentStatus, string> = {
  confirmado: "Confirmado",
  asistio: "Vino",
  no_vino: "No vino",
  cancelado_por_cliente: "Canceló el cliente",
  cancelado_por_negocio: "Cancelado por el negocio",
};

export const esCancelado = (status: AppointmentStatus) => status.startsWith("cancelado_");

/* ---------- Tiempo dentro de un día ---------- */

/** Minutos desde las 00:00 de `dia` (hora de Argentina). Antes del día da negativo; después, más de 1440. */
export function minutosEn(dia: string, instante: string): number {
  const [h, m] = horaDe(instante).split(":").map(Number) as [number, number];
  return diasEntre(dia, diaDe(instante)) * 1440 + h * 60 + m;
}

export const aHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60) % 24).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;

const aMinutos = (hora: string) => {
  const [h, m] = hora.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** "10:00 – 11:00", "23:30 – 00:30 (día siguiente)" o "Viene de ayer, hasta 00:30" (E8-01). */
export function horarioEnDia(dia: string, turno: { startsAt: string; endsAt: string }): string {
  const desde = minutosEn(dia, turno.startsAt);
  const hasta = minutosEn(dia, turno.endsAt);
  if (desde < 0) return `Viene de ayer, hasta ${horaDe(turno.endsAt)}`;
  if (hasta > 1440) return `${horaDe(turno.startsAt)} – ${horaDe(turno.endsAt)} (día siguiente)`;
  return `${horaDe(turno.startsAt)} – ${horaDe(turno.endsAt)}`;
}

/** Empieza ese día (cuenta una sola vez, en el día de inicio: E8-01). */
export const empiezaEn = (dia: string, turno: { startsAt: string }) => diaDe(turno.startsAt) === dia;

/* ---------- Cancelados (01.7, PP-9) ---------- */

const seSuperponen = (a: { startsAt: string; endsAt: string }, b: { startsAt: string; endsAt: string }) =>
  Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(a.endsAt);

/** Un cancelado va en su lugar si el horario quedó libre; si ya hay un turno activo encima, va a la lista aparte. */
export function separarCancelados(activos: AgendaAppointmentDto[], cancelados: AgendaAppointmentDto[]) {
  const enLugar: AgendaAppointmentDto[] = [];
  const aparte: AgendaAppointmentDto[] = [];
  for (const c of cancelados) {
    const tapado = activos.some((a) => a.professionalId === c.professionalId && seSuperponen(a, c));
    (tapado ? aparte : enLugar).push(c);
  }
  return { enLugar, aparte };
}

/* ---------- Resumen del día (01.4) ---------- */

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function resumenDia(
  turnos: number,
  cancelados: number,
  proximo: { hora: string; cliente: string; profesional: string | null } | null,
): string {
  const base = `${plural(turnos, "turno", "turnos")} · ${plural(cancelados, "cancelado", "cancelados")}`;
  if (!proximo) return base;
  return `${base} · próximo: ${proximo.hora}, ${proximo.cliente}${proximo.profesional ? ` con ${proximo.profesional}` : ""}`;
}

export function proximoTurno(dia: string, hoy: string, ahora: Date, turnos: AgendaAppointmentDto[]) {
  if (dia !== hoy) return null;
  return (
    turnos
      .filter((t) => t.status === "confirmado" && Date.parse(t.startsAt) >= ahora.getTime() && empiezaEn(dia, t))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null
  );
}

/* ---------- Grilla con filas que crecen (01.12, 01.13, PP-1) ---------- */

export const PX_HORA = 64;

export interface Pieza {
  id: string;
  columna: string;
  desde: number;
  hasta: number;
}

export interface Ubicacion {
  /** Índice de la primera fila (0 = primera franja). */
  fila: number;
  filas: number;
  /** Carril dentro de la columna y cuántos ocupa. */
  carril: number;
  ancho: number;
}

export interface ModeloGrilla {
  inicio: number;
  fin: number;
  filas: { desde: number; hasta: number; alto: number }[];
  /** Cantidad de carriles por columna: más de uno cuando hay turnos encimados (un "No vino" y el turno nuevo). */
  carriles: Map<string, number>;
  ubicar: (desde: number, hasta: number) => { fila: number; filas: number };
  piezas: Map<string, Ubicacion>;
  /** Fila que empieza en ese minuto (horas en punto y la hora actual). */
  filaDe: (minuto: number) => number | null;
}

/** Rango de horas que se dibuja: lo que abarca el horario, los turnos y los bloqueos, redondeado a horas en punto. */
export function rangoHoras(tramos: { desde: number; hasta: number }[], defecto: [number, number] = [9 * 60, 19 * 60]): [number, number] {
  let inicio = defecto[0];
  let fin = defecto[1];
  if (tramos.length > 0) {
    inicio = Math.min(...tramos.map((t) => t.desde));
    fin = Math.max(...tramos.map((t) => t.hasta));
  }
  inicio = Math.max(0, Math.floor(inicio / 60) * 60);
  fin = Math.min(1440, Math.ceil(fin / 60) * 60);
  if (fin <= inicio) fin = Math.min(1440, inicio + 60);
  return [inicio, fin];
}

/**
 * Filas de la grilla: un corte en cada hora en punto, en cada borde de turno o bloqueo y en la hora actual.
 * Cada fila tiene un alto mínimo proporcional a su duración; la grilla CSS la agranda cuando una tarjeta
 * necesita más lugar, y el agrandamiento vale para todas las columnas, así las horas siguen alineadas.
 */
export function armarGrilla(
  columnas: string[],
  piezas: Pieza[],
  fondos: { desde: number; hasta: number }[],
  rango: [number, number],
  ahora: number | null = null,
): ModeloGrilla {
  const [inicio, fin] = rango;
  const recortar = (m: number) => Math.min(fin, Math.max(inicio, m));
  const cortes = new Set<number>();
  for (let m = inicio; m <= fin; m += 60) cortes.add(m);
  for (const p of [...piezas, ...fondos]) {
    cortes.add(recortar(p.desde));
    cortes.add(recortar(p.hasta));
  }
  if (ahora !== null && ahora > inicio && ahora < fin) cortes.add(ahora);
  const ordenados = [...cortes].sort((a, b) => a - b);
  const filas = ordenados.slice(0, -1).map((desde, i) => {
    const hasta = ordenados[i + 1]!;
    return { desde, hasta, alto: ((hasta - desde) / 60) * PX_HORA };
  });
  const indice = new Map(ordenados.map((m, i) => [m, i]));
  const ubicar = (desde: number, hasta: number) => {
    const a = indice.get(recortar(desde)) ?? 0;
    let b = indice.get(recortar(hasta)) ?? ordenados.length - 1;
    if (b <= a) b = Math.min(a + 1, ordenados.length - 1);
    return { fila: a, filas: Math.max(1, b - a) };
  };

  const carriles = new Map<string, number>();
  const ubicadas = new Map<string, Ubicacion>();
  for (const columna of columnas) {
    const propias = piezas
      .filter((p) => p.columna === columna)
      .sort((a, b) => a.desde - b.desde || b.hasta - a.hasta || a.id.localeCompare(b.id));
    const finDeCarril: number[] = [];
    const carrilDe = new Map<string, number>();
    for (const p of propias) {
      let carril = finDeCarril.findIndex((f) => f <= p.desde);
      if (carril === -1) {
        carril = finDeCarril.length;
        finDeCarril.push(p.hasta);
      } else {
        finDeCarril[carril] = p.hasta;
      }
      carrilDe.set(p.id, carril);
    }
    const total = Math.max(1, finDeCarril.length);
    carriles.set(columna, total);
    for (const p of propias) {
      const sola = !propias.some((o) => o.id !== p.id && o.desde < p.hasta && p.desde < o.hasta);
      ubicadas.set(p.id, {
        ...ubicar(p.desde, p.hasta),
        carril: sola ? 0 : carrilDe.get(p.id)!,
        ancho: sola ? total : 1,
      });
    }
  }

  return {
    inicio,
    fin,
    filas,
    carriles,
    ubicar,
    piezas: ubicadas,
    filaDe: (minuto) => indice.get(minuto) ?? null,
  };
}

/** Columnas CSS: la de las horas y, por cada columna, sus carriles repartiendo el mismo ancho. */
/** Ancho mínimo de cada turno encimado: lo justo para la hora, el estado y una palabra larga sin recortes (PP-1). */
export const CARRIL_MINIMO = 160;

export function columnasCss(columnas: string[], carriles: Map<string, number>, minimo: number): string {
  const partes = ["56px"];
  for (const columna of columnas) {
    const n = carriles.get(columna) ?? 1;
    const carril = n === 1 ? minimo : Math.max(Math.floor(minimo / n), CARRIL_MINIMO);
    for (let i = 0; i < n; i += 1) partes.push(`minmax(${carril}px, ${1 / n}fr)`);
  }
  return partes.join(" ");
}

/** Primera columna CSS (1-based, después de la de horas) de cada columna de la grilla. */
export function inicioDeColumnas(columnas: string[], carriles: Map<string, number>): Map<string, number> {
  const inicio = new Map<string, number>();
  let siguiente = 2;
  for (const columna of columnas) {
    inicio.set(columna, siguiente);
    siguiente += carriles.get(columna) ?? 1;
  }
  return inicio;
}

/* ---------- Horario, bloqueos y fuera de horario ---------- */

export type TipoFondo = "fuera" | AgendaDto["timeOff"][number]["kind"];

export interface FondoColumna {
  id: string;
  desde: number;
  hasta: number;
  tipo: TipoFondo;
  /** Termina después del día (para "hasta el lunes 18"). */
  hastaInstante: string | null;
}

/** Tramos de atención de un profesional ese día, en minutos. */
export function tramosDeAtencion(workingHours: AgendaDto["workingHours"], professionalId: string, dia: string) {
  return workingHours
    .filter((w) => w.professionalId === professionalId && w.date === dia)
    .map((w) => ({ desde: aMinutos(w.start), hasta: w.end === "23:59" ? 1440 : aMinutos(w.end) }))
    .sort((a, b) => a.desde - b.desde);
}

/** Lo que queda fuera de los tramos de atención dentro del rango. */
export function fueraDeHorario(tramos: { desde: number; hasta: number }[], rango: [number, number]) {
  const fuera: { desde: number; hasta: number }[] = [];
  let cursor = rango[0];
  for (const t of tramos) {
    if (t.desde > cursor) fuera.push({ desde: cursor, hasta: Math.min(t.desde, rango[1]) });
    cursor = Math.max(cursor, t.hasta);
  }
  if (cursor < rango[1]) fuera.push({ desde: cursor, hasta: rango[1] });
  return fuera.filter((f) => f.hasta > f.desde);
}

/** Bloqueos del día que tocan a esa columna (propios o de todo el negocio), recortados al día. */
export function bloqueosDe(timeOff: AgendaDto["timeOff"], professionalId: string, dia: string): FondoColumna[] {
  return timeOff
    .filter((t) => t.professionalId === null || t.professionalId === professionalId)
    .map((t) => {
      const desde = Math.max(0, minutosEn(dia, t.startsAt));
      const finReal = minutosEn(dia, t.endsAt);
      return { id: t.id, desde, hasta: Math.min(1440, finReal), tipo: t.kind, hastaInstante: finReal > 1440 ? t.endsAt : null };
    })
    .filter((t) => t.hasta > t.desde);
}
