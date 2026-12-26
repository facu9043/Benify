"use client";

import {
  ArrowLeft,
  CalendarPlus,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  Info,
  MapPin,
  RotateCw,
  Timer,
  User,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AvailabilityDto, PublicAppointmentDto, PublicBusinessDto, SlotTakenBody } from "@/contracts/public";
import { phoneErrorMessage } from "@/domain/phone";
import { toZonedIso, zonedTime } from "@/domain/time";
import { api, ApiError, waitText } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Icono } from "@/ui/components";
import { formatDuration, formatPrice, TIME_ZONE } from "@/ui/format";
import { BotonesContacto, LogoNegocio, Talon, TalonCerrado } from "@/ui/publica-componentes";
import { CATEGORY_ICONS } from "@/ui/rubro";
import {
  CAMPOS_SERVIDOR,
  conPasoProfesional,
  diaConMes,
  diaDe,
  diaLargo,
  diaSemanaCorto,
  franjas,
  generarIcs,
  horaDe,
  hrefReserva,
  inicioVentana,
  leerParams,
  lugaresTexto,
  mensajeReserva,
  mesDe,
  proximoConLugar,
  resolverPaso,
  serviciosReservables,
  sumarDias,
  VENTANA,
  type EstadoReserva,
  type ParamsReserva,
} from "@/ui/reserva";

type Negocio = PublicBusinessDto;
type Dia = AvailabilityDto["days"][number];

interface Datos {
  nombre: string;
  telefono: string;
  email: string;
  comentario: string;
  privacidad: boolean;
  website: string;
}
type CampoDatos = "nombre" | "telefono" | "email" | "comentario" | "privacidad";
type Errores = Partial<Record<CampoDatos, string>>;

type Carga = { estado: "ok"; datos: AvailabilityDto } | { estado: "error"; error: ApiError };

interface Tomado {
  dia: string;
  hora: string;
  disponibilidad: AvailabilityDto;
}

type ProblemaEnvio =
  | { tipo: "red" }
  | { tipo: "horario"; mensaje: string }
  | { tipo: "limite-turnos"; mensaje: string }
  | { tipo: "espera"; hasta: number }
  | { tipo: "general"; mensaje: string };

const DATOS_VACIOS: Datos = { nombre: "", telefono: "", email: "", comentario: "", privacidad: false, website: "" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Navega sin pedirle nada al servidor: el estado del flujo vive en la URL y la página no lo lee. */
function irA(href: string, modo: "push" | "replace" = "push") {
  if (modo === "push") window.history.pushState(null, "", href);
  else window.history.replaceState(null, "", href);
}

function validar(datos: Datos): Errores {
  const errores: Errores = {};
  const nombre = datos.nombre.trim();
  if (nombre.length < 2) errores.nombre = "Escribí tu nombre (al menos 2 letras).";
  else if (nombre.length > 80) errores.nombre = "El nombre puede tener hasta 80 caracteres.";
  const telefono = datos.telefono.trim() ? phoneErrorMessage(datos.telefono) : "Escribí tu teléfono para que podamos avisarte del turno.";
  if (telefono) errores.telefono = telefono;
  if (datos.email.trim() && !EMAIL.test(datos.email.trim())) errores.email = "Revisá el email: parece incompleto.";
  if (datos.comentario.length > 300) errores.comentario = "El comentario puede tener hasta 300 caracteres.";
  if (!datos.privacidad) errores.privacidad = "Para reservar tenés que aceptar el uso de tus datos.";
  return errores;
}

function useHoy() {
  const [hoy] = useState(() => diaDe(new Date()));
  return hoy;
}

/** Cabecera del flujo mientras se lee la URL (primer render en servidor). */
export function ReservaCargando({ negocio }: { negocio: Negocio }) {
  return (
    <>
      <Cabecera negocio={negocio} actual={1} total={conPasoProfesional(negocio) ? 5 : 4} resumen={<span>Todavía no elegiste nada</span>} />
      <main className="paso" id="contenido">
        <div role="status" className="pila">
          <span className="sr-only">Cargando…</span>
          <div className="esqueleto" aria-hidden="true" />
          <div className="esqueleto" aria-hidden="true" />
          <div className="esqueleto" aria-hidden="true" />
        </div>
      </main>
    </>
  );
}

export function Reserva({ negocio }: { negocio: Negocio }) {
  const search = useSearchParams();
  const params = leerParams(search);
  const estado = resolverPaso(negocio, params);
  const hoy = useHoy();
  const slug = negocio.slug;

  const [datos, setDatos] = useState<Datos>(DATOS_VACIOS);
  const [cerrado, setCerrado] = useState(!negocio.bookingOpen);
  const [confirmado, setConfirmado] = useState<{ turno: PublicAppointmentDto; email: string | null } | null>(null);
  const [tomado, setTomado] = useState<Tomado | null>(null);
  const [cargas, setCargas] = useState<Record<string, Carga>>({});

  const desde = inicioVentana(hoy, estado.dia);
  const claveCarga =
    estado.servicio && estado.profesional ? `${estado.servicio.id}|${estado.profesional}|${desde}` : null;
  const carga = claveCarga ? cargas[claveCarga] : undefined;

  useEffect(() => {
    if (!claveCarga || cargas[claveCarga] || cerrado) return;
    const [serviceId, professionalId, from] = claveCarga.split("|") as [string, string, string];
    const query = new URLSearchParams({ serviceId, professionalId, from, days: String(VENTANA) });
    let vigente = true;
    api
      .get<AvailabilityDto>(`/api/v1/public/${slug}/availability?${query}`)
      .then((datos): Carga => ({ estado: "ok", datos }))
      .catch((error: unknown): Carga => ({
        estado: "error",
        error: error instanceof ApiError ? error : new ApiError(0, "NETWORK", ""),
      }))
      .then((resultado) => {
        if (!vigente) return;
        if (resultado.estado === "error" && resultado.error.code === "BOOKING_UNAVAILABLE") setCerrado(true);
        setCargas((previas) => ({ ...previas, [claveCarga]: resultado }));
      });
    return () => {
      vigente = false;
    };
  }, [claveCarga, cargas, cerrado, slug]);

  const recargar = () => {
    if (!claveCarga) return;
    setCargas((previas) => {
      const resto = { ...previas };
      delete resto[claveCarga];
      return resto;
    });
  };

  const vista = confirmado ? "listo" : cerrado ? "cerrado" : tomado ? "tomado" : estado.paso;
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const vistaAnterior = useRef(vista);
  useEffect(() => {
    if (vistaAnterior.current === vista) return;
    vistaAnterior.current = vista;
    window.scrollTo({ top: 0 });
    tituloRef.current?.focus();
  }, [vista]);

  const pasos = estado.pasos;
  const indice = vista === "listo" ? pasos.length + 1 : vista === "tomado" ? pasos.indexOf("horario") + 1 : pasos.indexOf(estado.paso) + 1;
  const total = pasos.length + 1;

  const ir = (cambio: ParamsReserva, modo: "push" | "replace" = "push") => irA(hrefReserva(slug, cambio), modo);

  let contenido: ReactNode;
  if (vista === "listo" && confirmado) {
    contenido = <Confirmacion negocio={negocio} turno={confirmado.turno} email={confirmado.email} nombre={datos.nombre} tituloRef={tituloRef} />;
  } else if (vista === "cerrado") {
    contenido = (
      <div className="pila">
        <h1 ref={tituloRef} tabIndex={-1} className="sr-only">
          Reservar turno en {negocio.name}
        </h1>
        <TalonCerrado negocio={{ ...negocio, bookingClosedReason: negocio.bookingClosedReason ?? "paused" }} como="div" />
        <Link className="btn btn--borde btn--bloque mt-3" href={`/${slug}`}>
          Volver a {negocio.name}
        </Link>
      </div>
    );
  } else if (vista === "tomado" && tomado) {
    contenido = (
      <PasoTomado
        negocio={negocio}
        estado={estado}
        tomado={tomado}
        datos={datos}
        tituloRef={tituloRef}
        onOtroDia={() => {
          setTomado(null);
          ir({ servicio: estado.servicio!.id, profesional: estado.profesional, dia: tomado.dia }, "replace");
        }}
        onTomado={setTomado}
        onCerrado={() => setCerrado(true)}
        onListo={(turno, email) => {
          setTomado(null);
          setCargas({});
          setConfirmado({ turno, email });
        }}
      />
    );
  } else if (estado.paso === "servicio") {
    contenido = <PasoServicio negocio={negocio} inicial={params.servicio ?? null} tituloRef={tituloRef} onSeguir={(servicio) => ir({ servicio })} />;
  } else if (estado.paso === "profesional") {
    contenido = (
      <PasoProfesional
        negocio={negocio}
        estado={estado}
        inicial={params.profesional ?? null}
        tituloRef={tituloRef}
        onSeguir={(profesional) => ir({ servicio: estado.servicio!.id, profesional })}
      />
    );
  } else if (estado.paso === "horario") {
    contenido = (
      <PasoHorario
        negocio={negocio}
        estado={estado}
        hoy={hoy}
        desde={desde}
        carga={carga}
        tituloRef={tituloRef}
        onReintentar={recargar}
        onDia={(dia) => ir({ servicio: estado.servicio!.id, profesional: estado.profesional, dia }, "replace")}
        onSeguir={(dia, hora) => ir({ servicio: estado.servicio!.id, profesional: estado.profesional, dia, hora })}
      />
    );
  } else {
    contenido = (
      <PasoDatos
        negocio={negocio}
        estado={estado}
        carga={carga}
        datos={datos}
        setDatos={setDatos}
        tituloRef={tituloRef}
        onOtroHorario={() => ir({ servicio: estado.servicio!.id, profesional: estado.profesional, dia: estado.dia })}
        onTomado={(t) => {
          setCargas({});
          setTomado(t);
          ir({ servicio: estado.servicio!.id, profesional: estado.profesional, dia: t.dia }, "replace");
        }}
        onCerrado={() => setCerrado(true)}
        onListo={(turno, email) => {
          setCargas({});
          setConfirmado({ turno, email });
        }}
      />
    );
  }

  return (
    <>
      <Cabecera
        negocio={negocio}
        actual={vista === "cerrado" ? 0 : indice}
        total={total}
        listo={vista === "listo"}
        resumen={<Resumen estado={estado} listo={vista === "listo"} />}
      />
      <main id="contenido" className="paso paso--entrar" key={vista}>
        {contenido}
      </main>
    </>
  );
}

function Cabecera({
  negocio,
  actual,
  total,
  resumen,
  listo = false,
}: {
  negocio: Negocio;
  actual: number;
  total: number;
  resumen: ReactNode;
  listo?: boolean;
}) {
  return (
    <header className="flujo-cabecera">
      <div className="interior">
        <div className="flex items-center justify-between gap-3">
          <Link className="flujo-negocio" href={`/${negocio.slug}`}>
            <LogoNegocio negocio={negocio} chico />
            <span>{negocio.name}</span>
          </Link>
          {actual > 0 ? (
            <span className="text-small t-muted shrink-0" role="status">
              {listo ? "Listo" : `Paso ${actual} de ${total}`}
            </span>
          ) : null}
        </div>
        {actual > 0 ? (
          <div className="progreso" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < actual ? "hecho" : undefined} />
            ))}
          </div>
        ) : null}
        {actual > 0 ? (
          <p className="resumen" aria-live="polite">
            {resumen}
          </p>
        ) : null}
      </div>
    </header>
  );
}

function Resumen({ estado, listo }: { estado: EstadoReserva; listo: boolean }) {
  if (listo) return <b>Turno reservado</b>;
  if (!estado.servicio) return <span>Todavía no elegiste nada</span>;
  const partes: ReactNode[] = [<b key="s">{estado.servicio.name}</b>];
  if (estado.profesional && estado.profesionales.length > 1) {
    const nombre = estado.profesional === "any" ? "Cualquiera con lugar" : estado.profesionales.find((p) => p.id === estado.profesional)?.displayName;
    partes.push(<b key="p">{nombre}</b>);
  }
  if (estado.dia) {
    partes.push(
      <span key="d">
        {diaSemanaCorto(estado.dia)} {Number(estado.dia.slice(8))}
        {estado.hora ? ` · ${estado.hora}` : ""}
      </span>,
    );
  }
  return (
    <>
      {partes.map((parte, i) => (
        <span key={i} className="contents">
          {i > 0 ? (
            <span className="sep" aria-hidden="true">
              /
            </span>
          ) : null}
          {parte}
        </span>
      ))}
    </>
  );
}

function Volver({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="enlace-acento" onClick={onClick}>
      <Icono icon={ArrowLeft} />
      {children}
    </button>
  );
}

function Titulo({ tituloRef, children, grande = false }: { tituloRef: React.Ref<HTMLHeadingElement>; children: ReactNode; grande?: boolean }) {
  return (
    <h1 ref={tituloRef} tabIndex={-1} className={`${grande ? "text-heading" : "text-heading-sm"} paso__titulo`}>
      {children}
    </h1>
  );
}

/* ---------- 1. Servicio ---------- */

function PasoServicio({
  negocio,
  inicial,
  tituloRef,
  onSeguir,
}: {
  negocio: Negocio;
  inicial: string | null;
  tituloRef: React.Ref<HTMLHeadingElement>;
  onSeguir: (servicio: string) => void;
}) {
  const servicios = serviciosReservables(negocio);
  const [elegido, setElegido] = useState<string | null>(servicios.some((s) => s.id === inicial) ? inicial : null);
  const [error, setError] = useState(false);

  if (servicios.length === 0) {
    return (
      <div className="tarjeta estado">
        <div className="estado__icono">
          <Icono icon={CalendarX} />
        </div>
        <h1 ref={tituloRef} tabIndex={-1} className="text-subheading font-medium">
          Este negocio todavía no tiene turnos disponibles
        </h1>
        {negocio.whatsapp || negocio.phone ? (
          <>
            <p>Mientras tanto, podés escribirle directamente.</p>
            <div className="mt-5">
              <BotonesContacto negocio={negocio} />
            </div>
          </>
        ) : null}
      </div>
    );
  }

  const enviar = (event: FormEvent) => {
    event.preventDefault();
    if (!elegido) {
      setError(true);
      return;
    }
    onSeguir(elegido);
  };

  return (
    <>
      <Titulo tituloRef={tituloRef}>¿Qué te querés hacer?</Titulo>
      <p className="paso__bajada">Elegí un servicio. Después vemos día y hora.</p>
      <form onSubmit={enviar} noValidate>
        <fieldset className="opciones" aria-describedby={error ? "servicio-error" : undefined}>
          <legend className="sr-only">Servicio</legend>
          {servicios.map((servicio) => (
            <label className="opcion" key={servicio.id}>
              <input
                type="radio"
                name="servicio"
                value={servicio.id}
                checked={elegido === servicio.id}
                onChange={() => {
                  setElegido(servicio.id);
                  setError(false);
                }}
              />
              <span className="opcion__caja">
                <span className="radio-visual">
                  <Icono icon={Check} />
                </span>
                <span className="min-w-0">
                  <span className="opcion__titulo">{servicio.name}</span>
                  <br />
                  <span className="opcion__meta">
                    {formatDuration(servicio.durationMin)}
                    {servicio.description ? ` · ${servicio.description}` : ""}
                  </span>
                </span>
                {servicio.priceCents !== null ? <span className="opcion__precio">{formatPrice(servicio.priceCents)}</span> : <span />}
              </span>
            </label>
          ))}
        </fieldset>
        {error ? (
          <p id="servicio-error" className="msj-error mt-3" role="alert">
            <Icono icon={CircleX} />
            <span>Elegí un servicio para seguir.</span>
          </p>
        ) : null}
        <div className="acciones-paso">
          <button type="submit" className="btn btn--marca btn--grande btn--bloque">
            Seguir
          </button>
        </div>
      </form>
    </>
  );
}

/* ---------- 2. Profesional ---------- */

function PasoProfesional({
  negocio,
  estado,
  inicial,
  tituloRef,
  onSeguir,
}: {
  negocio: Negocio;
  estado: EstadoReserva;
  inicial: string | null;
  tituloRef: React.Ref<HTMLHeadingElement>;
  onSeguir: (profesional: string) => void;
}) {
  const valido = inicial === "any" || estado.profesionales.some((p) => p.id === inicial);
  const [elegido, setElegido] = useState<string | null>(valido ? inicial : null);
  const [error, setError] = useState(false);
  const opciones = [
    { id: "any", nombre: "Cualquiera con lugar", meta: "Más horarios para elegir", foto: null as string | null },
    ...estado.profesionales.map((p) => ({ id: p.id, nombre: p.displayName, meta: null, foto: p.photoUrl })),
  ];

  return (
    <>
      <Volver onClick={() => irA(hrefReserva(negocio.slug, {}))}>Servicio</Volver>
      <Titulo tituloRef={tituloRef}>¿Con quién?</Titulo>
      <p className="paso__bajada">Si te da igual, te mostramos todos los horarios libres.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!elegido) setError(true);
          else onSeguir(elegido);
        }}
      >
        <fieldset className="opciones" aria-describedby={error ? "pro-error" : undefined}>
          <legend className="sr-only">Profesional</legend>
          {opciones.map((opcion) => (
            <label className="opcion" key={opcion.id}>
              <input
                type="radio"
                name="profesional"
                value={opcion.id}
                checked={elegido === opcion.id}
                onChange={() => {
                  setElegido(opcion.id);
                  setError(false);
                }}
              />
              <span className="opcion__caja">
                <span className="radio-visual">
                  <Icono icon={Check} />
                </span>
                <span className="min-w-0">
                  <span className="opcion__titulo">{opcion.nombre}</span>
                  {opcion.meta ? (
                    <>
                      <br />
                      <span className="opcion__meta">{opcion.meta}</span>
                    </>
                  ) : null}
                </span>
                {opcion.id === "any" ? (
                  <Icono icon={Users} className="t-muted" />
                ) : (
                  <span className="avatar" aria-hidden="true">
                    {opcion.foto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={opcion.foto} alt="" width={40} height={40} />
                    ) : (
                      opcion.nombre.trim().charAt(0).toUpperCase()
                    )}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        {error ? (
          <p id="pro-error" className="msj-error mt-3" role="alert">
            <Icono icon={CircleX} />
            <span>Elegí con quién, o &quot;Cualquiera con lugar&quot;.</span>
          </p>
        ) : null}
        <div className="acciones-paso">
          <button type="submit" className="btn btn--marca btn--grande btn--bloque">
            Seguir
          </button>
        </div>
      </form>
    </>
  );
}

/* ---------- 3. Día y hora ---------- */

function nombreProfesional(estado: EstadoReserva): string | null {
  if (!estado.profesional || estado.profesional === "any" || estado.profesionales.length < 2) return null;
  return estado.profesionales.find((p) => p.id === estado.profesional)?.displayName ?? null;
}

function SelectorDias({
  dias,
  elegido,
  onDia,
}: {
  dias: Dia[];
  elegido: string | null;
  onDia: (dia: string) => void;
}) {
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

function Horas({
  dia,
  horarios,
  elegida,
  onHora,
  nombre,
  titulo,
}: {
  dia: string;
  horarios: Dia["slots"];
  elegida: string | null;
  onHora: (hora: string) => void;
  nombre: string;
  titulo?: string;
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
              return (
                <label className="hora" key={slot.startsAt}>
                  <input type="radio" name={nombre} value={hora} checked={elegida === hora} onChange={() => onHora(hora)} />
                  <span className="hora__caja">
                    <Icono icon={Check} small />
                    {hora}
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

function BuscandoHorarios() {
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

function ErrorHorarios({ error, onReintentar }: { error: ApiError; onReintentar: () => void }) {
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

function PasoHorario({
  negocio,
  estado,
  hoy,
  desde,
  carga,
  tituloRef,
  onReintentar,
  onDia,
  onSeguir,
}: {
  negocio: Negocio;
  estado: EstadoReserva;
  hoy: string;
  desde: string;
  carga: Carga | undefined;
  tituloRef: React.Ref<HTMLHeadingElement>;
  onReintentar: () => void;
  onDia: (dia: string) => void;
  onSeguir: (dia: string, hora: string) => void;
}) {
  const [hora, setHora] = useState<string | null>(null);
  const [falta, setFalta] = useState(false);
  const disponibilidad = carga?.estado === "ok" ? carga.datos : null;
  const primeroAbierto = disponibilidad?.days.find((d) => d.status === "open")?.date ?? null;
  const dia = estado.dia ?? primeroAbierto;
  const diaElegido = disponibilidad?.days.find((d) => d.date === dia) ?? null;
  const pro = nombreProfesional(estado);
  const multiples = estado.profesionales.length > 1;
  const volverA = multiples ? "Profesional" : "Servicio";

  useEffect(() => {
    if (!estado.dia && primeroAbierto) {
      irA(hrefReserva(negocio.slug, { servicio: estado.servicio!.id, profesional: estado.profesional, dia: primeroAbierto }), "replace");
    }
  }, [estado.dia, estado.profesional, estado.servicio, negocio.slug, primeroAbierto]);

  const elegirDia = (nuevo: string) => {
    setHora(null);
    setFalta(false);
    onDia(nuevo);
  };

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
        titulo={pro ? `${pro} no tiene lugar en estos días` : "No quedan horarios en estos días"}
        siguiente={siguiente}
        onVer={siguiente ? () => elegirDia(siguiente) : null}
        onOtro={multiples && estado.profesional !== "any" ? () => irA(hrefReserva(negocio.slug, { servicio: estado.servicio!.id })) : null}
        negocio={negocio}
      />
    );
  } else if (diaElegido.status !== "open") {
    const siguiente = proximoConLugar(disponibilidad!, dia);
    const titulo =
      diaElegido.status === "closed"
        ? `El ${diaLargo(dia)} no se atiende`
        : pro
          ? `${pro} no tiene lugar el ${diaLargo(dia)}`
          : `No quedan horarios el ${diaLargo(dia)}`;
    cuerpo = (
      <SinHorarios
        titulo={titulo}
        siguiente={siguiente}
        desdeHora={siguiente ? (disponibilidad!.days.find((d) => d.date === siguiente)?.slots[0]?.startsAt ?? null) : null}
        onVer={siguiente ? () => elegirDia(siguiente) : null}
        onOtro={multiples && estado.profesional !== "any" ? () => irA(hrefReserva(negocio.slug, { servicio: estado.servicio!.id })) : null}
        negocio={negocio}
      />
    );
  } else {
    cuerpo = (
      <>
        <Horas
          dia={dia}
          horarios={diaElegido.slots}
          elegida={hora}
          nombre="hora"
          onHora={(h) => {
            setHora(h);
            setFalta(false);
          }}
        />
        {falta ? (
          <p id="hora-error" className="msj-error mt-3" role="alert">
            <Icono icon={CircleX} />
            <span>Elegí un horario para seguir.</span>
          </p>
        ) : null}
        <div className="acciones-paso">
          <button
            type="submit"
            className="btn btn--marca btn--grande btn--bloque"
            aria-describedby={falta ? "hora-error" : undefined}
          >
            {hora ? `Seguir con el ${diaLargo(dia)} a las ${hora}` : "Seguir"}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <Volver onClick={() => irA(hrefReserva(negocio.slug, multiples ? { servicio: estado.servicio!.id } : {}))}>{volverA}</Volver>
      <Titulo tituloRef={tituloRef}>¿Qué día te queda bien?</Titulo>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!dia || !hora) setFalta(true);
          else onSeguir(dia, hora);
        }}
      >
        <div className="ventana">
          <p className="t-muted">{mesDe(dia ?? desde)}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn--borde btn--icono"
              aria-label="Días anteriores"
              disabled={!anterior}
              onClick={() => anterior && elegirDia(anterior)}
            >
              <Icono icon={ChevronLeft} />
            </button>
            <button
              type="button"
              className="btn btn--borde btn--icono"
              aria-label="Días siguientes"
              disabled={!masAdelante}
              onClick={() => elegirDia(sumarDias(desde, VENTANA))}
            >
              <Icono icon={ChevronRight} />
            </button>
          </div>
        </div>
        {disponibilidad ? <SelectorDias dias={disponibilidad.days} elegido={dia} onDia={elegirDia} /> : null}
        {cuerpo}
      </form>
    </>
  );
}

function SinHorarios({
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
  negocio: Negocio;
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

/* ---------- 4. Datos y envío ---------- */

function cuerpoReserva(estado: EstadoReserva, dia: string, hora: string, datos: Datos, inicio?: string) {
  return {
    serviceId: estado.servicio!.id,
    professionalId: estado.profesional!,
    startsAt: inicio ?? toZonedIso(zonedTime(dia, hora, TIME_ZONE), TIME_ZONE),
    client: { name: datos.nombre.trim(), phone: datos.telefono.trim(), email: datos.email.trim() || null },
    comment: datos.comentario.trim() || null,
    acceptPrivacy: datos.privacidad,
    website: datos.website,
  };
}

/** Envía la reserva y traduce cada respuesta del contrato a lo que ve la persona. */
function useEnvio({
  negocio,
  onTomado,
  onCerrado,
  onListo,
  onCampos,
}: {
  negocio: Negocio;
  onTomado: (t: Tomado) => void;
  onCerrado: () => void;
  onListo: (turno: PublicAppointmentDto, email: string | null) => void;
  onCampos: (errores: Errores) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [problema, setProblema] = useState<ProblemaEnvio | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  const esperaHasta = problema?.tipo === "espera" ? problema.hasta : 0;
  useEffect(() => {
    if (!esperaHasta) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setAhora(t);
      if (t >= esperaHasta) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [esperaHasta]);
  const segundosEspera = esperaHasta ? Math.max(0, Math.ceil((esperaHasta - ahora) / 1000)) : 0;

  const enviar = async (cuerpo: ReturnType<typeof cuerpoReserva>, dia: string, hora: string) => {
    if (enviando || segundosEspera > 0) return;
    setEnviando(true);
    setProblema(null);
    try {
      const turno = await api.post<PublicAppointmentDto>(`/api/v1/public/${negocio.slug}/appointments`, cuerpo);
      onListo(turno, cuerpo.client.email);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setProblema({ tipo: "general", mensaje: "Algo salió mal. Probá de nuevo." });
      } else if (error.code === "NETWORK") {
        setProblema({ tipo: "red" });
      } else if (error.code === "SLOT_TAKEN") {
        const body = error.body as SlotTakenBody | null;
        const disponibilidad = body?.availability ?? { timeZone: TIME_ZONE, days: [], nextAvailableDate: null };
        onTomado({ dia, hora, disponibilidad });
      } else if (error.code === "BOOKING_UNAVAILABLE") {
        onCerrado();
      } else if (error.code === "RATE_LIMITED") {
        const hasta = Date.now() + (error.retryAfter ?? 60) * 1000;
        setAhora(Date.now());
        setProblema({ tipo: "espera", hasta });
      } else if (error.code === "TOO_MANY_FUTURE_APPOINTMENTS") {
        setProblema({ tipo: "limite-turnos", mensaje: mensajeReserva(error.code)! });
      } else if (mensajeReserva(error.code)) {
        setProblema({ tipo: "horario", mensaje: mensajeReserva(error.code)! });
      } else if (error.code === "VALIDATION_ERROR" && Object.keys(error.fields).length > 0) {
        const errores: Errores = {};
        let otros = false;
        for (const [campo, mensaje] of Object.entries(error.fields)) {
          const propio = CAMPOS_SERVIDOR[campo as keyof typeof CAMPOS_SERVIDOR];
          if (propio) errores[propio] = mensaje;
          else otros = true;
        }
        onCampos(errores);
        if (otros || Object.keys(errores).length === 0) {
          setProblema({ tipo: "horario", mensaje: "Ese horario no está disponible. Elegí otro." });
        }
      } else {
        setProblema({ tipo: "general", mensaje: "Algo salió mal. Probá de nuevo." });
      }
    } finally {
      setEnviando(false);
    }
  };

  return { enviando, problema, segundosEspera, enviar };
}

function ProblemaEnvioAviso({
  problema,
  segundosEspera,
  negocio,
  onReintentar,
  onOtroHorario,
}: {
  problema: ProblemaEnvio | null;
  segundosEspera: number;
  negocio: Negocio;
  onReintentar: () => void;
  onOtroHorario: () => void;
}) {
  if (!problema) return null;
  if (problema.tipo === "espera") {
    return (
      <Aviso tipo="error" role="alert" icon={Timer} titulo="Muchos intentos seguidos">
        {segundosEspera > 0
          ? `Por seguridad, esperá ${waitText(segundosEspera)} y probá de nuevo. Tus datos quedan guardados.`
          : "Ya podés probar de nuevo."}
      </Aviso>
    );
  }
  if (problema.tipo === "red") {
    return (
      <Aviso
        tipo="error"
        role="alert"
        titulo="No pudimos confirmar el turno"
        accion={
          <button type="button" className="btn btn--borde" onClick={onReintentar}>
            <Icono icon={RotateCw} />
            Reintentar
          </button>
        }
      >
        Revisá tu conexión y probá de nuevo. Si el turno ya se había reservado, no se duplica.
      </Aviso>
    );
  }
  if (problema.tipo === "horario") {
    return (
      <Aviso
        tipo="error"
        role="alert"
        titulo={problema.mensaje}
        accion={
          <button type="button" className="btn btn--borde" onClick={onOtroHorario}>
            Elegir otro horario
          </button>
        }
      >
        Tus datos quedan guardados.
      </Aviso>
    );
  }
  if (problema.tipo === "limite-turnos") {
    return (
      <Aviso tipo="error" role="alert" titulo="No podemos reservar otro turno con este teléfono">
        <p>{problema.mensaje}</p>
        <div className="mt-3">
          <BotonesContacto negocio={negocio} />
        </div>
      </Aviso>
    );
  }
  return (
    <Aviso tipo="error" role="alert" titulo={problema.mensaje}>
      Si el problema sigue, escribile al negocio.
    </Aviso>
  );
}

function textoBotonEnvio(segundos: number, texto: string) {
  if (segundos <= 0) return texto;
  const m = Math.floor(segundos / 60);
  const s = String(segundos % 60).padStart(2, "0");
  return `Probá de nuevo en ${m}:${s}`;
}

function PasoDatos({
  negocio,
  estado,
  carga,
  datos,
  setDatos,
  tituloRef,
  onOtroHorario,
  onTomado,
  onCerrado,
  onListo,
}: {
  negocio: Negocio;
  estado: EstadoReserva;
  carga: Carga | undefined;
  datos: Datos;
  setDatos: React.Dispatch<React.SetStateAction<Datos>>;
  tituloRef: React.Ref<HTMLHeadingElement>;
  onOtroHorario: () => void;
  onTomado: (t: Tomado) => void;
  onCerrado: () => void;
  onListo: (turno: PublicAppointmentDto, email: string | null) => void;
}) {
  const dia = estado.dia!;
  const hora = estado.hora!;
  const [errores, setErrores] = useState<Errores>({});
  const formRef = useRef<HTMLFormElement>(null);
  const envio = useEnvio({ negocio, onTomado, onCerrado, onListo, onCampos: (e) => enfocarErrores(e) });

  const disponibilidad = carga?.estado === "ok" ? carga.datos : null;
  const slot = disponibilidad?.days.find((d) => d.date === dia)?.slots.find((s) => horaDe(s.startsAt) === hora) ?? null;
  const yaNoEsta = disponibilidad !== null && slot === null;

  function enfocarErrores(nuevos: Errores) {
    setErrores(nuevos);
    const primero = (["nombre", "telefono", "email", "comentario", "privacidad"] as const).find((c) => nuevos[c]);
    if (primero) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(`[name="${primero}"]`)?.focus());
    }
  }

  const cambiar = (campo: keyof Datos) => (valor: string | boolean) => {
    setDatos((previos) => ({ ...previos, [campo]: valor }));
    if (campo in errores) setErrores((previos) => ({ ...previos, [campo]: undefined }));
  };

  const enviar = (event?: FormEvent) => {
    event?.preventDefault();
    const nuevos = validar(datos);
    if (Object.keys(nuevos).length > 0) {
      enfocarErrores(nuevos);
      return;
    }
    void envio.enviar(cuerpoReserva(estado, dia, hora, datos, slot?.startsAt), dia, hora);
  };

  const pro = nombreProfesional(estado);

  return (
    <>
      <Volver onClick={onOtroHorario}>Día y hora</Volver>
      <Titulo tituloRef={tituloRef}>Tus datos</Titulo>
      <p className="paso__bajada">Solo para avisarte del turno. No necesitás crear una cuenta.</p>

      <div className="tarjeta tarjeta--resumen mb-5">
        <p className="t-caption">Tu turno</p>
        <p className="text-body-lg font-semibold mt-1">
          {diaConMes(dia).charAt(0).toUpperCase() + diaConMes(dia).slice(1)} · <span className="num">{hora}</span>
        </p>
        <p className="t-muted">
          {estado.servicio!.name} · {formatDuration(estado.servicio!.durationMin)}
          {pro ? ` · con ${pro}` : ""}
        </p>
      </div>

      {yaNoEsta ? (
        <div className="mb-5">
          <Aviso
            tipo="error"
            role="alert"
            titulo="Ese horario ya no está libre"
            accion={
              <button type="button" className="btn btn--borde" onClick={onOtroHorario}>
                Elegir otro horario
              </button>
            }
          >
            Alguien lo reservó hace un momento. Elegí otro: lo que escribas acá queda guardado.
          </Aviso>
        </div>
      ) : null}

      <form ref={formRef} className="flex flex-col gap-4" noValidate onSubmit={enviar}>
        <Campo label="Nombre y apellido" error={errores.nombre}>
          {(props) => (
            <input
              {...props}
              className="control"
              name="nombre"
              autoComplete="name"
              maxLength={80}
              value={datos.nombre}
              onChange={(e) => cambiar("nombre")(e.target.value)}
            />
          )}
        </Campo>
        <Campo label="Teléfono" error={errores.telefono} help="Con código de área. Por ejemplo, 11 5555-0000.">
          {(props) => (
            <input
              {...props}
              className="control num"
              name="telefono"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={40}
              value={datos.telefono}
              onChange={(e) => cambiar("telefono")(e.target.value)}
            />
          )}
        </Campo>
        <Campo label="Email" optional error={errores.email} help="Si lo dejás, te mandamos la confirmación del turno.">
          {(props) => (
            <input
              {...props}
              className="control"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={254}
              value={datos.email}
              onChange={(e) => cambiar("email")(e.target.value)}
            />
          )}
        </Campo>
        <Campo label="Comentario" optional error={errores.comentario} help={`${datos.comentario.length} de 300`}>
          {(props) => (
            <textarea
              {...props}
              className="control"
              name="comentario"
              maxLength={300}
              placeholder="Ej.: es mi primera vez"
              value={datos.comentario}
              onChange={(e) => cambiar("comentario")(e.target.value)}
            />
          )}
        </Campo>
        <div className="trampa" aria-hidden="true">
          <label htmlFor="website">No completes este campo</label>
          <input
            id="website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={datos.website}
            onChange={(e) => cambiar("website")(e.target.value)}
          />
        </div>
        <div>
          <label className="casilla">
            <input
              type="checkbox"
              name="privacidad"
              checked={datos.privacidad}
              aria-invalid={errores.privacidad ? true : undefined}
              aria-describedby={errores.privacidad ? "privacidad-error" : undefined}
              onChange={(e) => cambiar("privacidad")(e.target.checked)}
            />
            <span>Acepto que {negocio.name} use estos datos para gestionar mi turno.</span>
          </label>
          {errores.privacidad ? (
            <p id="privacidad-error" className="msj-error">
              <Icono icon={CircleX} />
              <span>{errores.privacidad}</span>
            </p>
          ) : null}
        </div>

        <ProblemaEnvioAviso
          problema={envio.problema}
          segundosEspera={envio.segundosEspera}
          negocio={negocio}
          onReintentar={() => enviar()}
          onOtroHorario={onOtroHorario}
        />

        <div className="acciones-paso mt-2">
          <BotonEnvio
            pendiente={envio.enviando}
            textoPendiente="Confirmando…"
            className="btn btn--marca btn--grande btn--bloque"
            disabled={yaNoEsta || envio.segundosEspera > 0}
          >
            {textoBotonEnvio(envio.segundosEspera, "Confirmar turno")}
          </BotonEnvio>
          <p className="text-small t-muted text-center mt-2">
            Si se ocupa el horario mientras confirmás, te avisamos y no perdés lo que escribiste.
          </p>
        </div>
      </form>
    </>
  );
}

/* ---------- 3c. El horario se ocupó (409) ---------- */

function PasoTomado({
  negocio,
  estado,
  tomado,
  datos,
  tituloRef,
  onOtroDia,
  onTomado,
  onCerrado,
  onListo,
}: {
  negocio: Negocio;
  estado: EstadoReserva;
  tomado: Tomado;
  datos: Datos;
  tituloRef: React.Ref<HTMLHeadingElement>;
  onOtroDia: () => void;
  onTomado: (t: Tomado) => void;
  onCerrado: () => void;
  onListo: (turno: PublicAppointmentDto, email: string | null) => void;
}) {
  const [hora, setHora] = useState<string | null>(null);
  const [falta, setFalta] = useState(false);
  const envio = useEnvio({
    negocio,
    onTomado: (t) => {
      setHora(null);
      onTomado(t);
    },
    onCerrado,
    onListo,
    onCampos: () => undefined,
  });
  const dia = tomado.disponibilidad.days.find((d) => d.date === tomado.dia) ?? tomado.disponibilidad.days[0] ?? null;
  const horarios = (dia?.slots ?? []).filter((s) => horaDe(s.startsAt) !== tomado.hora);
  const slot = horarios.find((s) => horaDe(s.startsAt) === hora) ?? null;

  return (
    <>
      <Aviso tipo="error" role="alert" icon={CircleX}>
        <h1 ref={tituloRef} tabIndex={-1} className="aviso__titulo text-body-lg">
          Ese horario ya no está disponible
        </h1>
        <p className="mt-1">
          Alguien reservó el {diaLargo(tomado.dia)} a las {tomado.hora} hace un momento. Elegí otro: tus datos quedaron guardados.
        </p>
      </Aviso>
      <form
        className="mt-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!slot) {
            setFalta(true);
            return;
          }
          void envio.enviar(cuerpoReserva(estado, tomado.dia, hora!, datos, slot.startsAt), tomado.dia, hora!);
        }}
      >
        {horarios.length > 0 ? (
          <Horas
            dia={tomado.dia}
            horarios={horarios}
            elegida={hora}
            nombre="hora-nueva"
            titulo="Horarios actualizados"
            onHora={(h) => {
              setHora(h);
              setFalta(false);
            }}
          />
        ) : (
          <div className="tarjeta estado" role="status">
            <div className="estado__icono">
              <Icono icon={CalendarX} />
            </div>
            <h2 className="text-subheading font-medium">No quedan horarios el {diaLargo(tomado.dia)}</h2>
            <p>Elegí otro día: tus datos siguen guardados.</p>
          </div>
        )}
        {falta ? (
          <p className="msj-error mt-3" role="alert">
            <Icono icon={CircleX} />
            <span>Elegí un horario para seguir.</span>
          </p>
        ) : null}
        <div className="mt-4">
          <ProblemaEnvioAviso
            problema={envio.problema}
            segundosEspera={envio.segundosEspera}
            negocio={negocio}
            onReintentar={() => slot && void envio.enviar(cuerpoReserva(estado, tomado.dia, hora!, datos, slot.startsAt), tomado.dia, hora!)}
            onOtroHorario={onOtroDia}
          />
        </div>
        <div className="acciones-paso pila">
          {horarios.length > 0 ? (
            <BotonEnvio
              pendiente={envio.enviando}
              textoPendiente="Confirmando…"
              className="btn btn--marca btn--grande btn--bloque"
              disabled={envio.segundosEspera > 0}
            >
              {textoBotonEnvio(envio.segundosEspera, hora ? `Confirmar a las ${hora}` : "Confirmar")}
            </BotonEnvio>
          ) : null}
          <button type="button" className={`btn btn--bloque ${horarios.length > 0 ? "btn--sec" : "btn--marca btn--grande"}`} onClick={onOtroDia}>
            Elegir otro día
          </button>
        </div>
      </form>
    </>
  );
}

/* ---------- 5. Confirmación ---------- */

function Confirmacion({
  negocio,
  turno,
  email,
  nombre,
  tituloRef,
}: {
  negocio: Negocio;
  turno: PublicAppointmentDto;
  email: string | null;
  nombre: string;
  tituloRef: React.Ref<HTMLHeadingElement>;
}) {
  const dia = diaDe(turno.startsAt);
  const primerNombre = nombre.trim().split(/\s+/)[0] ?? "";
  const fecha = diaConMes(dia);
  const lugar = turno.business.address;

  const descargar = () => {
    const ics = generarIcs({
      id: turno.appointmentId,
      inicio: turno.startsAt,
      fin: turno.endsAt,
      titulo: `${turno.service.name} en ${turno.business.name}`,
      lugar,
      descripcion: `Te atiende ${turno.professional.displayName}. Reservado con BENi.`,
      creado: new Date(),
    });
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = `turno-${negocio.slug}-${dia}.ics`;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <p className="fila font-medium">
        <Icono icon={CircleCheck} />
        Turno reservado
      </p>
      <Titulo tituloRef={tituloRef} grande>
        <span className="block mt-2">Te esperamos{primerNombre ? `, ${primerNombre}` : ""}</span>
      </Titulo>
      {turno.emailSent && email ? <p className="paso__bajada">Te mandamos la confirmación a {email}.</p> : <div className="mb-5" />}

      <Talon
        como="article"
        etiqueta="Tu turno"
        arriba={
          <>
            <p className="t-caption">{fecha.charAt(0).toUpperCase() + fecha.slice(1)}</p>
            <p className="talon__hora mt-1.5">
              <time dateTime={turno.startsAt}>{horaDe(turno.startsAt)}</time>
            </p>
            <p className="text-small t-muted mt-1">Hora de Argentina · termina {horaDe(turno.endsAt)}</p>
          </>
        }
        abajo={
          <ul>
            <li className="dato">
              <Icono icon={CATEGORY_ICONS[negocio.category]} />
              <div>
                <p className="dato__et">Servicio</p>
                <p className="dato__val">
                  {turno.service.name}
                  {turno.service.priceCents !== null ? ` · ${formatPrice(turno.service.priceCents)}` : ""}
                </p>
              </div>
            </li>
            <li className="dato">
              <Icono icon={User} />
              <div>
                <p className="dato__et">Te atiende</p>
                <p className="dato__val">{turno.professional.displayName}</p>
              </div>
            </li>
            {lugar ? (
              <li className="dato">
                <Icono icon={MapPin} />
                <div>
                  <p className="dato__et">Dónde</p>
                  <p className="dato__val">{lugar}</p>
                </div>
              </li>
            ) : null}
          </ul>
        }
      />

      <div className="pila mt-5">
        <button type="button" className="btn btn--borde btn--bloque" onClick={descargar}>
          <Icono icon={CalendarPlus} />
          Agregar a mi calendario
        </button>
        <Link className="btn btn--borde btn--bloque" href={`/${negocio.slug}`}>
          Volver a {negocio.name}
        </Link>
      </div>
    </>
  );
}
