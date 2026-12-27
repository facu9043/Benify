"use client";

import { CalendarX2, ChevronLeft, ChevronRight, Lock, Plus, RotateCw } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import type { AgendaAppointmentDto, AgendaDto } from "@/contracts/agenda";
import {
  aHora,
  armarGrilla,
  bloqueosDe,
  columnasCss,
  empiezaEn,
  esCancelado,
  fueraDeHorario,
  horarioEnDia,
  hrefAgenda,
  inicioDeColumnas,
  leerParamsAgenda,
  lunesDe,
  minutosEn,
  proximoTurno,
  rangoHoras,
  resumenDia,
  separarCancelados,
  tramosDeAtencion,
  type FondoColumna,
  type ParamsAgenda,
} from "@/ui/agenda";
import { Aviso, Cargando, Estado, Icono } from "@/ui/components";
import { TIME_OFF_LABELS } from "@/ui/labels";
import { diaConMes, diaDe, diaLargo, diaSemanaCorto, horaDe, sumarDias } from "@/ui/reserva";
import { claseTarjeta, EstadoTurno, MarcasTurno } from "@/ui/turnos";
import { usePanel } from "../../_componentes/panel-context";
import { DetalleTurno } from "./detalle";
import { useAgenda, useAhora } from "./use-agenda";

const capital = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const mesLargo = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "long" });
const cuantos = (n: number) => (n === 1 ? "1 turno" : `${n} turnos`);

function tituloSemana(lunes: string) {
  const domingo = sumarDias(lunes, 6);
  const mes = (dia: string) => mesLargo.format(new Date(`${dia}T12:00:00Z`));
  const d1 = Number(lunes.slice(8));
  const d2 = Number(domingo.slice(8));
  return mes(lunes) === mes(domingo)
    ? `Semana del ${d1} al ${d2} de ${mes(domingo)}`
    : `Semana del ${d1} de ${mes(lunes)} al ${d2} de ${mes(domingo)}`;
}

/**
 * Agenda del dueño y del profesional (HU-PAN-01, HU-PRF-01). El día, la vista, el profesional y el turno
 * abierto viven en la URL: se conservan al recargar y al cerrar el detalle. Los botones salen de `can*`.
 */
export function Agenda() {
  const { isOwner, membership, readOnly } = usePanel();
  const router = useRouter();
  const search = useSearchParams();
  const params = leerParamsAgenda(search);
  const bienvenida = search.get("bienvenida") === "1";
  const { ahora, hoy } = useAhora();
  const dia = params.dia ?? hoy;
  const semana = params.vista === "semana";
  const desde = semana ? lunesDe(dia) : dia;
  const { estado, recargar, reintentar } = useAgenda(`/api/v1/panel/agenda?from=${desde}&days=${semana ? 7 : 1}`);
  const abiertoDesdeAqui = useRef(false);

  const ir = (cambio: Partial<ParamsAgenda>, reemplazar = false) => {
    const destino = hrefAgenda({ ...params, turno: null, ...cambio });
    if (reemplazar) router.replace(destino, { scroll: false });
    else router.push(destino, { scroll: false });
  };

  const abrir = (id: string) => {
    abiertoDesdeAqui.current = true;
    router.push(hrefAgenda({ ...params, turno: id }), { scroll: false });
  };
  const cerrar = () => {
    if (abiertoDesdeAqui.current) {
      abiertoDesdeAqui.current = false;
      router.back();
    } else {
      router.replace(hrefAgenda({ ...params, turno: null }), { scroll: false });
    }
  };

  const datos = estado.tipo === "ok" ? estado.datos : null;
  const puedeCargar = !!datos && datos.canCreate && datos.hasBookableService && !readOnly && dia >= hoy;
  const nuevoHref = `/panel/agenda/nuevo?${new URLSearchParams({ dia: dia >= hoy ? dia : hoy, ...(params.pro ? { pro: params.pro } : {}) })}`;

  return (
    <>
      <h1 className="sr-only">{isOwner ? "Agenda" : "Mi agenda"}</h1>
      {bienvenida ? (
        <p className="msj-ok mb-5" role="status">
          ¡Listo! {membership.businessName} ya tiene su página.
        </p>
      ) : null}

      <div className="barra-agenda">
        <p className="fecha" aria-live="polite">
          {semana ? tituloSemana(desde) : capital(diaConMes(dia))}
        </p>
        <nav className="segmentado" aria-label="Vista">
          <Link href={hrefAgenda({ ...params, turno: null, vista: "dia" })} aria-current={semana ? undefined : "page"} scroll={false}>
            Día
          </Link>
          <Link href={hrefAgenda({ ...params, turno: null, vista: "semana" })} aria-current={semana ? "page" : undefined} scroll={false}>
            Semana
          </Link>
        </nav>
      </div>
      <div className="nav-dia">
        <button
          type="button"
          className="btn btn--icono btn--borde"
          aria-label={semana ? "Semana anterior" : "Día anterior"}
          onClick={() => ir({ dia: sumarDias(dia, semana ? -7 : -1) })}
        >
          <Icono icon={ChevronLeft} />
        </button>
        <button type="button" className="btn btn--borde" aria-current={dia === hoy ? "date" : undefined} onClick={() => ir({ dia: hoy })}>
          Hoy
        </button>
        <button
          type="button"
          className="btn btn--icono btn--borde"
          aria-label={semana ? "Semana siguiente" : "Día siguiente"}
          onClick={() => ir({ dia: sumarDias(dia, semana ? 7 : 1) })}
        >
          <Icono icon={ChevronRight} />
        </button>
        <label className="elegir-fecha">
          <span className="sr-only">Elegir fecha</span>
          <input
            type="date"
            className="control num"
            value={dia}
            onChange={(e) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) ir({ dia: e.target.value });
            }}
          />
        </label>
        {puedeCargar ? (
          <Link className="btn btn--tinta solo-escritorio ml-auto" href={nuevoHref}>
            <Icono icon={Plus} />
            Nuevo turno
          </Link>
        ) : null}
      </div>

      {estado.tipo === "cargando" ? (
        <Cargando texto="Cargando la agenda…" filas={4} />
      ) : estado.tipo === "error" ? (
        <Aviso
          tipo="error"
          role="alert"
          titulo="No pudimos cargar la agenda"
          accion={
            <button type="button" className="btn btn--borde" onClick={reintentar}>
              <Icono icon={RotateCw} />
              Reintentar
            </button>
          }
        >
          {estado.mensaje}
        </Aviso>
      ) : (
        <div data-agenda-lista="">
          {estado.fallaRefresco ? (
            <div className="mb-4">
              <Aviso
                tipo="info"
                role="status"
                accion={
                  <button type="button" className="btn btn--borde" onClick={recargar}>
                    <Icono icon={RotateCw} />
                    Reintentar
                  </button>
                }
              >
                No pudimos actualizar la agenda. Lo que ves puede no estar al día.
              </Aviso>
            </div>
          ) : null}
          {!estado.datos.hasBookableService && isOwner && !readOnly ? (
            <div className="mb-4">
              <Aviso tipo="info" role="note">
                Para cargar turnos, primero creá un servicio y asignale quién lo hace.{" "}
                <Link className="enlace" href="/panel/servicios">
                  Ir a Servicios
                </Link>
              </Aviso>
            </div>
          ) : null}
          {semana ? (
            <VistaSemana datos={estado.datos} lunes={desde} hoy={hoy} ahora={ahora} params={params} ir={ir} onAbrir={abrir} />
          ) : (
            <VistaDia
              datos={estado.datos}
              dia={dia}
              hoy={hoy}
              ahora={ahora}
              params={params}
              ir={ir}
              onAbrir={abrir}
              nuevo={puedeCargar ? nuevoHref : null}
              isOwner={isOwner}
            />
          )}
        </div>
      )}

      {params.turno ? <DetalleTurno key={params.turno} id={params.turno} onCerrar={cerrar} onCambio={recargar} /> : null}
    </>
  );
}

/* ---------- Tarjetas ---------- */

function abrirSinRecargar(onAbrir: (id: string) => void, id: string) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onAbrir(id);
  };
}

const esFuera = (t: AgendaAppointmentDto) => t.status === "confirmado" && (t.outsideHours || t.overTimeOff);

function TarjetaTurno({
  turno,
  dia,
  profesional,
  onAbrir,
  compacta = false,
}: {
  turno: AgendaAppointmentDto;
  dia: string;
  profesional: string | null;
  onAbrir: (id: string) => void;
  compacta?: boolean;
}) {
  const fuera = esFuera(turno);
  return (
    <a
      href={hrefAgenda({ dia, turno: turno.id })}
      data-turno={turno.id}
      className={`turno ${claseTarjeta(turno.status)} ${fuera ? "turno--fuera" : ""}`}
      onClick={abrirSinRecargar(onAbrir, turno.id)}
    >
      <span className="turno__fila">
        <span className="turno__horas">{compacta && minutosEn(dia, turno.startsAt) >= 0 ? horaDe(turno.startsAt) : horarioEnDia(dia, turno)}</span>{" "}
        <EstadoTurno status={turno.status} />
      </span>{" "}
      <span className="turno__cliente">{turno.clientName}</span>{" "}
      {compacta ? <span className="sr-only">, {turno.service.name}</span> : <span className="turno__serv">{turno.service.name}</span>}
      {profesional ? <span className="sr-only">, con {profesional}</span> : null}{" "}
      <MarcasTurno outsideHours={fuera && turno.outsideHours} overTimeOff={fuera && turno.overTimeOff} emailIssue={turno.emailIssue} />
    </a>
  );
}

function ItemLista({ turno, dia, profesional, onAbrir }: { turno: AgendaAppointmentDto; dia: string; profesional: string | null; onAbrir: (id: string) => void }) {
  const desde = minutosEn(dia, turno.startsAt);
  const hasta = minutosEn(dia, turno.endsAt);
  const fuera = esFuera(turno);
  const fin = horaDe(turno.endsAt);
  const detalleHora = desde < 0 ? `viene de ayer, hasta ${fin}` : hasta > 1440 ? `hasta ${fin} (día siguiente)` : `hasta ${fin}`;
  return (
    <li>
      <p className="hora-col" aria-hidden="true">
        {desde < 0 ? "00:00" : horaDe(turno.startsAt)}
        {profesional ? <small>{profesional}</small> : null}
      </p>
      <a
        href={hrefAgenda({ dia, turno: turno.id })}
        data-turno={turno.id}
        className={`turno ${claseTarjeta(turno.status)} ${fuera ? "turno--fuera" : ""}`}
        onClick={abrirSinRecargar(onAbrir, turno.id)}
      >
        <span className="sr-only">{desde < 0 ? "" : `${horaDe(turno.startsAt)}, `}</span>
        <span className="turno__fila">
          <span className="turno__cliente">{turno.clientName}</span> <EstadoTurno status={turno.status} />
        </span>{" "}
        <span className="turno__serv">
          {turno.service.name} · {detalleHora}
        </span>
        {profesional ? <span className="sr-only">, con {profesional}</span> : null}{" "}
        <MarcasTurno outsideHours={fuera && turno.outsideHours} overTimeOff={fuera && turno.overTimeOff} emailIssue={turno.emailIssue} />
      </a>
    </li>
  );
}

function textoFondo(f: FondoColumna, conHora: boolean) {
  if (f.tipo === "fuera") return "Fuera de horario";
  const nombre = f.tipo === "bloqueo" ? "Bloqueado" : TIME_OFF_LABELS[f.tipo];
  if (f.hastaInstante) return `${nombre} hasta el ${diaLargo(diaDe(f.hastaInstante))}`;
  return conHora ? `${nombre} hasta ${aHora(f.hasta)}` : nombre;
}

function EstadoVacio({ texto, nuevo }: { texto: string; nuevo: string | null }) {
  return (
    <div className="tarjeta mt-3">
      <Estado
        icon={CalendarX2}
        titulo={texto}
        acciones={
          nuevo ? (
            <Link className="btn btn--tinta" href={nuevo}>
              <Icono icon={Plus} />
              Nuevo turno
            </Link>
          ) : null
        }
      />
    </div>
  );
}

/* ---------- Grilla de escritorio (día y semana) ---------- */

interface ColumnaGrilla {
  clave: string;
  cabecera: ReactNode;
  hoy?: boolean;
}

/**
 * PP-1: las filas son franjas entre bordes de turnos y horas en punto, con alto mínimo proporcional. Una
 * tarjeta que necesita más lugar agranda sus franjas para todas las columnas: nada se corta ni se encima, y
 * las horas siguen alineadas. Con muchas columnas, la grilla se desplaza de costado dentro de su marco.
 */
function Grilla({
  columnas,
  turnos,
  fondos,
  rango,
  ahora,
  columnaAhora,
  minimo,
  semana = false,
  etiqueta,
  render,
}: {
  columnas: ColumnaGrilla[];
  turnos: { clave: string; turno: AgendaAppointmentDto; columna: string; desde: number; hasta: number }[];
  fondos: (FondoColumna & { columna: string })[];
  rango: [number, number];
  ahora: number | null;
  columnaAhora: string | null;
  minimo: number;
  semana?: boolean;
  etiqueta: string;
  render: (turno: AgendaAppointmentDto, columna: string) => ReactNode;
}) {
  const claves = columnas.map((c) => c.clave);
  const modelo = armarGrilla(
    claves,
    turnos.map((t) => ({ id: t.clave, columna: t.columna, desde: t.desde, hasta: t.hasta })),
    fondos,
    rango,
    ahora,
  );
  const inicio = inicioDeColumnas(claves, modelo.carriles);
  const ancho = (clave: string) => modelo.carriles.get(clave) ?? 1;
  const fila = (i: number) => i + 2;
  const horasEnPunto = modelo.filas.map((f, i) => ({ ...f, i })).filter((f) => f.desde % 60 === 0);
  const filaAhora = ahora !== null ? modelo.filaDe(ahora) : null;

  return (
    <section aria-label={etiqueta} className="grilla-marco">
      <div
        className={`grilla ${semana ? "grilla--semana" : ""}`}
        style={{
          gridTemplateColumns: columnasCss(claves, modelo.carriles, minimo),
          gridTemplateRows: `auto ${modelo.filas.map((f) => `minmax(${f.alto.toFixed(2)}px, auto)`).join(" ")}`,
        }}
      >
        <div aria-hidden="true" className="grilla__cab" style={{ gridRow: 1, gridColumn: 1, borderLeft: 0 }} />
        {columnas.map((c) => (
          <div
            key={`cab-${c.clave}`}
            className={`grilla__cab ${semana ? "dia-cab" : ""} ${c.hoy ? "grilla__cab--hoy" : ""}`}
            style={{ gridRow: 1, gridColumn: `${inicio.get(c.clave)} / span ${ancho(c.clave)}` }}
          >
            {c.cabecera}
          </div>
        ))}
        {columnas.map((c) => (
          <div
            key={`col-${c.clave}`}
            aria-hidden="true"
            className="grilla__col"
            style={{ gridRow: `2 / span ${modelo.filas.length}`, gridColumn: `${inicio.get(c.clave)} / span ${ancho(c.clave)}` }}
          />
        ))}
        {horasEnPunto.map((f, n) => (
          <span
            key={`h-${f.desde}`}
            aria-hidden="true"
            className={`grilla__hora ${n === 0 ? "grilla__hora--primera" : ""}`}
            style={{ gridRow: fila(f.i), gridColumn: 1 }}
          >
            {aHora(f.desde)}
          </span>
        ))}
        {horasEnPunto.slice(1).map((f) => (
          <div key={`l-${f.desde}`} aria-hidden="true" className="grilla__linea" style={{ gridRow: fila(f.i), gridColumn: "2 / -1" }} />
        ))}
        {fondos.map((f) => {
          const u = modelo.ubicar(f.desde, f.hasta);
          return (
            <div
              key={`${f.columna}-${f.id}`}
              className={`grilla__fondo ${f.tipo === "fuera" ? "fuera-horario" : "bloqueo"}`}
              style={{ gridRow: `${fila(u.fila)} / span ${u.filas}`, gridColumn: `${inicio.get(f.columna)} / span ${ancho(f.columna)}` }}
            >
              {f.tipo === "fuera" ? (
                semana ? null : textoFondo(f, false)
              ) : (
                <>
                  <Icono icon={Lock} small />
                  <span>{textoFondo(f, false)}</span>
                </>
              )}
            </div>
          );
        })}
        {turnos.map(({ clave, turno, columna }) => {
          const u = modelo.piezas.get(clave)!;
          return (
            <div
              key={clave}
              className="grid min-w-0"
              style={{ gridRow: `${fila(u.fila)} / span ${u.filas}`, gridColumn: `${inicio.get(columna)! + u.carril} / span ${u.ancho}`, zIndex: 1 }}
            >
              {render(turno, columna)}
            </div>
          );
        })}
        {filaAhora !== null
          ? (columnaAhora ? [columnaAhora] : claves).map((clave) => (
              <div
                key={`ahora-${clave}`}
                aria-hidden="true"
                className="grilla__ahora"
                style={{ gridRow: fila(filaAhora), gridColumn: `${inicio.get(clave)} / span ${ancho(clave)}` }}
              />
            ))
          : null}
      </div>
    </section>
  );
}

/* ---------- Vista día ---------- */

function VistaDia({
  datos,
  dia,
  hoy,
  ahora,
  params,
  ir,
  onAbrir,
  nuevo,
  isOwner,
}: {
  datos: AgendaDto;
  dia: string;
  hoy: string;
  ahora: Date;
  params: ParamsAgenda;
  ir: (cambio: Partial<ParamsAgenda>, reemplazar?: boolean) => void;
  onAbrir: (id: string) => void;
  nuevo: string | null;
  isOwner: boolean;
}) {
  const pros = datos.professionals;
  const nombre = useMemo(() => new Map(pros.map((p) => [p.id, p.displayName])), [pros]);
  const varios = pros.length > 1;
  const activos = datos.appointments;
  const { enLugar, aparte } = separarCancelados(activos, datos.cancelled);
  const enGrilla = [...activos, ...enLugar];
  const delDia = activos.filter((t) => empiezaEn(dia, t));
  const canceladosDelDia = datos.cancelled.filter((t) => empiezaEn(dia, t));
  const proximo = proximoTurno(dia, hoy, ahora, activos);
  const ahoraMin = dia === hoy ? minutosEn(dia, ahora.toISOString()) : null;

  const tramos = pros.map((p) => ({ pro: p.id, tramos: tramosDeAtencion(datos.workingHours, p.id, dia) }));
  const bloqueos = pros.flatMap((p) => bloqueosDe(datos.timeOff, p.id, dia).map((b) => ({ ...b, columna: p.id })));
  const rango = rangoHoras([
    ...tramos.flatMap((t) => t.tramos),
    ...enGrilla.map((t) => ({ desde: Math.max(0, minutosEn(dia, t.startsAt)), hasta: Math.min(1440, minutosEn(dia, t.endsAt)) })),
    ...bloqueos.filter((b) => b.hasta - b.desde < 1440).map((b) => ({ desde: b.desde, hasta: b.hasta })),
  ]);
  const fondos = [
    ...tramos.flatMap((t) =>
      fueraDeHorario(t.tramos, rango).map((f, i) => ({ ...f, id: `fuera-${i}`, tipo: "fuera" as const, hastaInstante: null, columna: t.pro })),
    ),
    ...bloqueos,
  ];

  const filtro = params.pro && nombre.has(params.pro) ? params.pro : null;
  const lista = enGrilla.filter((t) => !filtro || t.professionalId === filtro).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const bloqueosLista = datos.timeOff
    .filter((t) => !filtro || t.professionalId === null || t.professionalId === filtro)
    .flatMap((t) => {
      const [b] = bloqueosDe([t], t.professionalId ?? "", dia);
      return b ? [{ ...b, pro: t.professionalId }] : [];
    });
  const textoVacio = !isOwner ? "No tenés turnos este día" : filtro ? `${nombre.get(filtro)} no tiene turnos este día` : "No hay turnos para este día";

  const toque = useRef<{ x: number; y: number } | null>(null);
  const alEmpezar = (e: TouchEvent) => {
    const t = e.touches[0];
    toque.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const alTerminar = (e: TouchEvent) => {
    const inicio = toque.current;
    const t = e.changedTouches[0];
    toque.current = null;
    if (!inicio || !t) return;
    const dx = t.clientX - inicio.x;
    if (Math.abs(dx) > 70 && Math.abs(t.clientY - inicio.y) < 40) ir({ dia: sumarDias(dia, dx < 0 ? 1 : -1) });
  };

  const lunes = lunesDe(dia);
  const ahoraEnLista = ahoraMin !== null ? lista.findIndex((t) => minutosEn(dia, t.startsAt) > ahoraMin) : -1;

  return (
    <>
      <p className="resumen-dia">
        {resumenDia(
          delDia.length,
          canceladosDelDia.length,
          proximo
            ? { hora: horaDe(proximo.startsAt), cliente: proximo.clientName, profesional: varios ? (nombre.get(proximo.professionalId) ?? null) : null }
            : null,
        )}
      </p>

      <TiraDias lunes={lunes} dia={dia} hoy={hoy} params={params} />

      <div className="solo-escritorio">
        {enGrilla.length === 0 ? (
          <>
            <ListaBloqueos bloqueos={bloqueosLista} nombre={nombre} conProfesional={varios && !filtro} />
            <EstadoVacio texto={textoVacio} nuevo={nuevo} />
          </>
        ) : (
          <>
            <Grilla
              etiqueta="Agenda por profesional"
              columnas={pros.map((p) => ({
                clave: p.id,
                cabecera: (
                  <>
                    <span className="avatar avatar--neutro h-7 w-7 text-caption" aria-hidden="true">
                      {p.displayName.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <b className="block">{p.displayName}</b>
                      <span className="text-small t-muted num">
                        {p.active ? cuantos(delDia.filter((t) => t.professionalId === p.id).length) : "Inactivo"}
                      </span>
                    </span>
                  </>
                ),
              }))}
              turnos={enGrilla.map((t) => ({ clave: t.id, turno: t, columna: t.professionalId, desde: minutosEn(dia, t.startsAt), hasta: minutosEn(dia, t.endsAt) }))}
              fondos={fondos}
              rango={rango}
              ahora={ahoraMin}
              columnaAhora={null}
              minimo={160}
              render={(t) => <TarjetaTurno turno={t} dia={dia} profesional={nombre.get(t.professionalId) ?? null} onAbrir={onAbrir} />}
            />
            {ahoraMin !== null ? (
              <p className="text-small t-muted mt-2">
                <span className="num">{horaDe(ahora)}</span> · la línea negra marca la hora actual (hora de Argentina).
              </p>
            ) : null}
          </>
        )}
      </div>

      <section className="solo-movil" aria-label="Turnos del día" onTouchStart={alEmpezar} onTouchEnd={alTerminar}>
        {varios ? (
          <div className="chips-filtro" role="group" aria-label="Profesional">
            <button type="button" className="chip-filtro" aria-pressed={filtro === null} onClick={() => ir({ pro: null }, true)}>
              Todos <span className="chip-cuenta">{delDia.length}</span>
            </button>
            {pros.map((p) => (
              <button key={p.id} type="button" className="chip-filtro" aria-pressed={filtro === p.id} onClick={() => ir({ pro: p.id }, true)}>
                {p.displayName} <span className="chip-cuenta">{p.active ? delDia.filter((t) => t.professionalId === p.id).length : "Inactivo"}</span>
              </button>
            ))}
          </div>
        ) : null}
        <ListaBloqueos bloqueos={bloqueosLista} nombre={nombre} conProfesional={varios && !filtro} />
        {lista.length === 0 ? (
          <EstadoVacio texto={textoVacio} nuevo={nuevo} />
        ) : (
          <>
            <ol className="agenda-lista mt-3">
              {lista.map((t, i) => (
                <ItemConAhora key={t.id} mostrarAhora={i === ahoraEnLista} hora={horaDe(ahora)}>
                  <ItemLista turno={t} dia={dia} profesional={varios && !filtro ? (nombre.get(t.professionalId) ?? null) : null} onAbrir={onAbrir} />
                </ItemConAhora>
              ))}
            </ol>
            {ahoraMin !== null && ahoraEnLista === -1 ? (
              <p className="ahora" aria-hidden="true">
                {horaDe(ahora)} · ahora
              </p>
            ) : null}
            {nuevo ? (
              <Link className="btn btn--tinta btn--bloque mt-5" href={nuevo}>
                <Icono icon={Plus} />
                Nuevo turno
              </Link>
            ) : null}
          </>
        )}
      </section>

      {aparte.length > 0 ? (
        <section className="mt-6" aria-labelledby="cancelados-dia">
          <h2 id="cancelados-dia" className="text-subheading font-semibold">
            Cancelados del día
          </h2>
          <ul className="mt-3 grid gap-2 lg:grid-cols-3">
            {aparte.map((t) => (
              <li key={t.id} className="grid">
                <TarjetaTurno turno={t} dia={dia} profesional={nombre.get(t.professionalId) ?? null} onAbrir={onAbrir} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** Días deslizables del celular: el día elegido queda siempre a la vista, al cargar y al cambiarlo. */
function TiraDias({ lunes, dia, hoy, params }: { lunes: string; dia: string; hoy: string; params: ParamsAgenda }) {
  const tira = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const nav = tira.current;
    const elegido = nav?.querySelector<HTMLElement>('[aria-current="date"]');
    if (!nav || !elegido || nav.clientWidth === 0) return;
    const inicio = elegido.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
    if (inicio >= nav.scrollLeft && inicio + elegido.offsetWidth <= nav.scrollLeft + nav.clientWidth) return;
    nav.scrollLeft = inicio - (nav.clientWidth - elegido.offsetWidth) / 2;
  }, [dia]);

  return (
    <nav ref={tira} className="tira-dias solo-movil" aria-label="Días de la semana">
      {Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).map((d) => (
        <Link
          key={d}
          href={hrefAgenda({ ...params, dia: d, turno: null })}
          replace
          scroll={false}
          aria-current={d === dia ? "date" : undefined}
          title={capital(diaLargo(d))}
          className={d === hoy ? "hoy" : undefined}
        >
          <span className="sem">{diaSemanaCorto(d)}</span> <span className="num-dia">{Number(d.slice(8))}</span>
          {d === hoy ? <span className="sr-only">, hoy</span> : null}
        </Link>
      ))}
    </nav>
  );
}

function ListaBloqueos({
  bloqueos,
  nombre,
  conProfesional,
}: {
  bloqueos: (FondoColumna & { pro: string | null })[];
  nombre: Map<string, string>;
  conProfesional: boolean;
}) {
  if (bloqueos.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-col gap-2" aria-label="Bloqueos del día">
      {bloqueos.map((b) => (
        <li key={b.id} className="bloqueo">
          <Icono icon={Lock} small />
          <span>
            {b.desde > 0 ? `${aHora(b.desde)} · ` : ""}
            {textoFondo(b, b.hasta < 1440)}
            {conProfesional && b.pro ? ` · ${nombre.get(b.pro) ?? ""}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ItemConAhora({ mostrarAhora, hora, children }: { mostrarAhora: boolean; hora: string; children: ReactNode }) {
  if (!mostrarAhora) return <>{children}</>;
  return (
    <>
      <li className="block" aria-hidden="true">
        <p className="ahora">{hora} · ahora</p>
      </li>
      {children}
    </>
  );
}

/* ---------- Vista semana ---------- */

function VistaSemana({
  datos,
  lunes,
  hoy,
  ahora,
  params,
  ir,
  onAbrir,
}: {
  datos: AgendaDto;
  lunes: string;
  hoy: string;
  ahora: Date;
  params: ParamsAgenda;
  ir: (cambio: Partial<ParamsAgenda>, reemplazar?: boolean) => void;
  onAbrir: (id: string) => void;
}) {
  const pros = datos.professionals;
  const pro = pros.find((p) => p.id === params.pro) ?? pros[0] ?? null;
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  if (!pro) return <EstadoVacio texto="No hay turnos para esta semana" nuevo={null} />;

  const deEste = (t: AgendaAppointmentDto) => t.professionalId === pro.id;
  const activos = datos.appointments.filter(deEste);
  const { enLugar } = separarCancelados(activos, datos.cancelled.filter(deEste));
  const tocaDia = (t: AgendaAppointmentDto, d: string) => minutosEn(d, t.endsAt) > 0 && minutosEn(d, t.startsAt) < 1440;
  const turnos = [...activos, ...enLugar].filter((t) => dias.some((d) => tocaDia(t, d)));
  const porDia = (d: string) => turnos.filter((t) => tocaDia(t, d)).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const piezas = dias.flatMap((d) =>
    porDia(d).map((t) => ({ clave: `${t.id}-${d}`, turno: t, columna: d, desde: minutosEn(d, t.startsAt), hasta: minutosEn(d, t.endsAt) })),
  );

  const tramos = dias.map((d) => ({ d, tramos: tramosDeAtencion(datos.workingHours, pro.id, d) }));
  const bloqueos = dias.flatMap((d) => bloqueosDe(datos.timeOff, pro.id, d).map((b) => ({ ...b, id: `${b.id}-${d}`, columna: d })));
  const rango = rangoHoras([
    ...tramos.flatMap((t) => t.tramos),
    ...piezas.map((p) => ({ desde: Math.max(0, p.desde), hasta: Math.min(1440, p.hasta) })),
  ]);
  const fondos = [
    ...tramos.flatMap((t) =>
      fueraDeHorario(t.tramos, rango).map((f, i) => ({ ...f, id: `fuera-${i}`, tipo: "fuera" as const, hastaInstante: null, columna: t.d })),
    ),
    ...bloqueos,
  ];
  const cuenta = (id: string) => datos.appointments.filter((t) => t.professionalId === id && dias.includes(diaDe(t.startsAt))).length;
  const ahoraMin = dias.includes(hoy) ? minutosEn(hoy, ahora.toISOString()) : null;

  return (
    <>
      {pros.length > 1 ? (
        <div className="chips-filtro mb-3" role="group" aria-label="Profesional">
          {pros.map((p) => (
            <button key={p.id} type="button" className="chip-filtro" aria-pressed={p.id === pro.id} onClick={() => ir({ pro: p.id }, true)}>
              {p.displayName} <span className="chip-cuenta">{p.active ? cuenta(p.id) : "Inactivo"}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="solo-escritorio">
        <Grilla
          etiqueta={`Semana de ${pro.displayName}`}
          semana
          columnas={dias.map((d) => ({
            clave: d,
            hoy: d === hoy,
            cabecera: (
              <>
                <span className="t-caption">{diaSemanaCorto(d)}</span>
                <span className="n">{Number(d.slice(8))}</span>
              </>
            ),
          }))}
          turnos={piezas}
          fondos={fondos}
          rango={rango}
          ahora={ahoraMin}
          columnaAhora={dias.includes(hoy) ? hoy : null}
          minimo={110}
          render={(t, d) => <TarjetaTurno turno={t} dia={d} profesional={pro.displayName} onAbrir={onAbrir} compacta />}
        />
        <p className="text-small t-muted mt-2">
          Las franjas grises son horas fuera del horario de {pro.displayName}. Turnos con borde punteado: no vino o fuera de horario; tachados:
          cancelados.
        </p>
      </div>
      <section className="solo-movil" aria-label={`Semana de ${pro.displayName}`}>
        <ol className="pila">
          {dias.map((d) => {
            const delDia = porDia(d);
            const activosDia = delDia.filter((t) => !esCancelado(t.status) && empiezaEn(d, t));
            const atiende = tramosDeAtencion(datos.workingHours, pro.id, d).length > 0;
            return (
              <li key={d}>
                <Link className="tarjeta block no-underline" style={{ padding: "14px 16px" }} href={hrefAgenda({ dia: d, pro: params.pro })}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-body-lg font-medium">
                      {diaSemanaCorto(d)} {Number(d.slice(8))} {d === hoy ? <span className="badge badge--solida">hoy</span> : null}
                    </span>
                    <span className="t-muted num">{delDia.length === 0 && !atiende ? "Cerrado" : cuantos(activosDia.length)}</span>
                  </span>
                  {delDia.length > 0 ? (
                    <span className="text-small t-muted num mt-1 block">
                      {delDia
                        .map(
                          (t) =>
                            `${minutosEn(d, t.startsAt) < 0 ? "00:00" : horaDe(t.startsAt)} ${t.clientName}${t.status === "cancelado_por_cliente" ? " (canceló)" : t.status === "cancelado_por_negocio" ? " (cancelado)" : ""}`,
                        )
                        .join(" · ")}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
