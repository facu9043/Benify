"use client";

import { CalendarX, Check, ChevronLeft, ChevronRight, Clock, Info, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import type { AvailabilityDto, PublicBusinessDto } from "@/contracts/public";
import { ApiError, waitText } from "./api";
import { Aviso, Icono } from "./components";
import { BotonesContacto } from "./publica-componentes";
import { diaLargo, diaSemanaCorto, franjas, horaDe, lugaresTexto, mesDe, proximoConLugar, sumarDias, VENTANA } from "./reserva";

/**
 * Selector de día y hora (F12): lo usan la reserva (estado en la URL) y la gestión del turno (estado local).
 * Es controlado: quien lo usa carga la disponibilidad, guarda el día y la hora y decide qué pasa al confirmar.
 */
export type Dia = AvailabilityDto["days"][number];
export type CargaHorarios = { estado: "ok"; datos: AvailabilityDto } | { estado: "error"; error: ApiError };

/** Día que se muestra: el pedido o, si no hay, el primero con lugar de lo cargado. */
export function diaMostrado(carga: CargaHorarios | undefined, dia: string | null): string | null {
  if (dia) return dia;
  return carga?.estado === "ok" ? (carga.datos.days.find((d) => d.status === "open")?.date ?? null) : null;
}

/** Mismo instante aunque cambie el formato (offset o milisegundos). */
export const mismoInstante = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export function SelectorDias({ dias, elegido, onDia }: { dias: Dia[]; elegido: string | null; onDia: (dia: string) => void }) {
  return (
    <fieldset className="border-0 m-0 p-0 min-w-0">
      <legend className="sr-only">Día</legend>
      <div className="dias">
        {dias.map((dia) => {
          const nota = dia.status === "closed" ? "cerrado" : dia.status === "full" ? "sin lugar" : lugaresTexto(dia.freeCount);
          return (
            <label className="dia" key={dia.date}>
              <input
                type="radio"
                name="dia"
                value={dia.date}
                checked={elegido === dia.date}
                disabled={dia.status === "closed"}
                onChange={() => onDia(dia.date)}
                aria-label={`${diaLargo(dia.date)}, ${nota}`}
              />
              <span className="dia__caja" aria-hidden="true">
                <span className="dia__sem">{diaSemanaCorto(dia.date)}</span>
                <span className="dia__num">{Number(dia.date.slice(8))}</span>
                <span className="dia__nota">{nota}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Horarios del día por franja. `actual` (F11): el horario del turno que se está cambiando, marcado y deshabilitado. */
export function Horas({
  dia,
  horarios,
  elegida,
  onHora,
  nombre,
  titulo,
  actual,
}: {
  dia: string;
  horarios: Dia["slots"];
  elegida: string | null;
  onHora: (hora: string) => void;
  nombre: string;
  titulo?: string;
  actual?: string;
}) {
  return (
    <>
      {titulo ? <h2 className="text-body-lg font-medium mb-3">{titulo}</h2> : null}
      {franjas(horarios).map((franja) => (
        <fieldset className="franja" key={franja.nombre}>
          <legend className="franja__titulo t-caption">
            <Icono icon={Clock} small />
            {franja.nombre} · {diaLargo(dia)}
          </legend>
          <div className="horas">
            {franja.horarios.map((slot) => {
              const hora = horaDe(slot.startsAt);
              const propio = actual !== undefined && mismoInstante(slot.startsAt, actual);
              return (
                <label className={propio ? "hora hora--actual" : "hora"} key={slot.startsAt}>
                  <input
                    type="radio"
                    name={nombre}
                    value={hora}
                    checked={!propio && elegida === hora}
                    disabled={propio}
                    aria-label={propio ? `${hora}, tu turno` : undefined}
                    onChange={() => onHora(hora)}
                  />
                  <span className="hora__caja">
                    <Icono icon={Check} small />
                    {hora}
                    {propio ? (
                      <span className="hora__nota" aria-hidden="true">
                        tu turno
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="leyenda-hora">
        <Icono icon={Info} small />
        Horarios en hora de Argentina.
      </p>
    </>
  );
}

export function BuscandoHorarios() {
  return (
    <div className="tarjeta pila mt-4" aria-busy="true">
      <p className="fila t-muted" role="status">
        <Icono icon={Clock} />
        Buscando horarios libres…
      </p>
      <div className="horas horas--esqueleto" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="esqueleto" />
        ))}
      </div>
    </div>
  );
}

export function ErrorHorarios({ error, onReintentar }: { error: ApiError; onReintentar: () => void }) {
  const espera = error.code === "RATE_LIMITED";
  return (
    <div className="mt-4">
      <Aviso
        tipo="error"
        role="alert"
        titulo={espera ? "Muchas consultas seguidas" : "No pudimos traer los horarios"}
        accion={
          <button type="button" className="btn btn--borde" onClick={onReintentar}>
            <Icono icon={RotateCw} />
            Reintentar
          </button>
        }
      >
        {espera
          ? `Esperá ${waitText(error.retryAfter ?? 60)} y probá de nuevo.`
          : "Puede ser la conexión. Probá de nuevo en unos segundos."}
      </Aviso>
    </div>
  );
}

export function SinHorarios({
  titulo,
  siguiente,
  desdeHora = null,
  onVer,
  onOtro,
  negocio,
}: {
  titulo: string;
  siguiente: string | null;
  desdeHora?: string | null;
  onVer: (() => void) | null;
  onOtro: (() => void) | null;
  negocio: Pick<PublicBusinessDto, "whatsapp" | "phone">;
}) {
  return (
    <div className="tarjeta estado mt-4" role="status">
      <div className="estado__icono">
        <Icono icon={CalendarX} />
      </div>
      <h2 className="text-subheading font-medium">{titulo}</h2>
      <p>
        {siguiente
          ? `El próximo día con horarios es el ${diaLargo(siguiente)}${desdeHora ? `, desde las ${horaDe(desdeHora)}` : ""}.`
          : "Por ahora no hay horarios libres más adelante."}
      </p>
      <div className="pila mt-5">
        {siguiente && onVer ? (
          <button type="button" className="btn btn--marca btn--bloque" onClick={onVer}>
            Ver el {diaLargo(siguiente)}
          </button>
        ) : null}
        {onOtro ? (
          <button type="button" className="btn btn--sec btn--bloque" onClick={onOtro}>
            Probar con otra persona del equipo
          </button>
        ) : null}
        {!siguiente ? <BotonesContacto negocio={negocio} /> : null}
      </div>
    </div>
  );
}

/**
 * Ventana de 14 días con flechas, tira de días y horarios del día elegido, o el estado que corresponda
 * (buscando, error, sin horarios). `pie` va debajo de los horarios solo cuando hay horarios para elegir.
 */
export function SelectorHorario({
  carga,
  hoy,
  desde,
  dia,
  hora,
  onDia,
  onHora,
  onReintentar,
  negocio,
  profesional,
  onOtro,
  actual,
  pie,
}: {
  carga: CargaHorarios | undefined;
  hoy: string;
  desde: string;
  dia: string | null;
  hora: string | null;
  onDia: (dia: string) => void;
  onHora: (hora: string) => void;
  onReintentar: () => void;
  negocio: Pick<PublicBusinessDto, "whatsapp" | "phone">;
  profesional: string | null;
  onOtro: (() => void) | null;
  actual?: string;
  pie?: ReactNode;
}) {
  const disponibilidad = carga?.estado === "ok" ? carga.datos : null;
  const diaElegido = disponibilidad?.days.find((d) => d.date === dia) ?? null;

  const anterior = desde > hoy ? sumarDias(desde, -VENTANA) : null;
  const finVentana = sumarDias(desde, VENTANA - 1);
  const masAdelante =
    disponibilidad &&
    ((disponibilidad.nextAvailableDate && disponibilidad.nextAvailableDate > finVentana) ||
      disponibilidad.days.at(-1)?.status !== "closed");

  let cuerpo: ReactNode;
  if (!carga) cuerpo = <BuscandoHorarios />;
  else if (carga.estado === "error") cuerpo = <ErrorHorarios error={carga.error} onReintentar={onReintentar} />;
  else if (!diaElegido || !dia) {
    const siguiente = disponibilidad!.nextAvailableDate;
    cuerpo = (
      <SinHorarios
        titulo={profesional ? `${profesional} no tiene lugar en estos días` : "No quedan horarios en estos días"}
        siguiente={siguiente}
        onVer={siguiente ? () => onDia(siguiente) : null}
        onOtro={onOtro}
        negocio={negocio}
      />
    );
  } else if (diaElegido.status !== "open") {
    const siguiente = proximoConLugar(disponibilidad!, dia);
    const titulo =
      diaElegido.status === "closed"
        ? `El ${diaLargo(dia)} no se atiende`
        : profesional
          ? `${profesional} no tiene lugar el ${diaLargo(dia)}`
          : `No quedan horarios el ${diaLargo(dia)}`;
    cuerpo = (
      <SinHorarios
        titulo={titulo}
        siguiente={siguiente}
        desdeHora={siguiente ? (disponibilidad!.days.find((d) => d.date === siguiente)?.slots[0]?.startsAt ?? null) : null}
        onVer={siguiente ? () => onDia(siguiente) : null}
        onOtro={onOtro}
        negocio={negocio}
      />
    );
  } else {
    cuerpo = (
      <>
        <Horas dia={dia} horarios={diaElegido.slots} elegida={hora} nombre="hora" onHora={onHora} actual={actual} />
        {pie}
      </>
    );
  }

  return (
    <>
      <div className="ventana">
        <p className="t-muted">{mesDe(dia ?? desde)}</p>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn--borde btn--icono"
            aria-label="Días anteriores"
            disabled={!anterior}
            onClick={() => anterior && onDia(anterior)}
          >
            <Icono icon={ChevronLeft} />
          </button>
          <button
            type="button"
            className="btn btn--borde btn--icono"
            aria-label="Días siguientes"
            disabled={!masAdelante}
            onClick={() => onDia(sumarDias(desde, VENTANA))}
          >
            <Icono icon={ChevronRight} />
          </button>
        </div>
      </div>
      {disponibilidad ? <SelectorDias dias={disponibilidad.days} elegido={dia} onDia={onDia} /> : null}
      {cuerpo}
    </>
  );
}
