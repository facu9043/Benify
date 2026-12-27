"use client";

import { ArrowLeft, Ban, CalendarClock, CalendarDays, CircleCheck, CircleX, Link2Off, Lock, MapPin, RotateCw, Timer, User, WifiOff } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import type { ManageRescheduledDto, ManageViewDto } from "@/contracts/manage";
import type { AvailabilityDto, SlotTakenBody } from "@/contracts/public";
import { api, ApiError, waitText } from "@/ui/api";
import { brandStyle } from "@/ui/brand";
import { Aviso, BotonEnvio, Campo, Formulario, Icono } from "@/ui/components";
import { formatPrice } from "@/ui/format";
import { diaMostrado, SelectorHorario, type CargaHorarios } from "@/ui/horarios";
import { LinkParaGuardar } from "@/ui/link-gestion";
import { BotonesContacto, LogoNegocio, Talon } from "@/ui/publica-componentes";
import { diaConMes, diaDe, diaLargo, diasEntre, horaDe, inicioVentana, mensajeReserva, VENTANA } from "@/ui/reserva";
import { CATEGORY_ICONS } from "@/ui/rubro";

/**
 * Gestión del turno por link (HU-GES-01..04, contrato etapa-7 §3, §6 y §9). Sin datos en el servidor (F15):
 * la página pide la API desde el navegador, así el límite por IP y la respuesta igual para todo link
 * inválido viven solo en la ruta de la API. Todo lo que se puede hacer sale de `actions` y `reason`.
 */
type Vista = ManageViewDto;
type Carga = { tipo: "cargando" } | { tipo: "invalido" } | { tipo: "error"; error: ApiError } | { tipo: "ok"; vista: Vista };
type Pantalla = "turno" | "cancelar" | "reprogramar";
type Hecho = null | { tipo: "cancelado" } | { tipo: "reprogramado"; antes: string; manageUrl: string; emailSent: boolean };
type Problema =
  | { tipo: "red" }
  | { tipo: "espera"; hasta: number }
  | { tipo: "tomado" }
  | { tipo: "horario"; mensaje: string }
  | { tipo: "general"; mensaje: string };

const comoApiError = (error: unknown) => (error instanceof ApiError ? error : new ApiError(0, "NETWORK", ""));
const rutaApi = (token: string) => `/api/v1/manage/${encodeURIComponent(token)}`;
const tokenDe = (manageUrl: string) => manageUrl.split("/").pop() ?? "";
const capital = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const cuando = (instante: string) => `${diaLargo(diaDe(instante))} a las ${horaDe(instante)}`;

export function Gestion() {
  const params = useParams<{ token: string }>();
  const [token, setToken] = useState(params.token);
  const tokenVigente = useRef(params.token);
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const [pantalla, setPantalla] = useState<Pantalla>("turno");
  const [hecho, setHecho] = useState<Hecho>(null);
  const [intento, setIntento] = useState(0);
  const [cambiado, setCambiado] = useState(false);

  const pedir = useCallback((vigente: () => boolean = () => true) => {
    api
      .get<Vista>(rutaApi(tokenVigente.current))
      .then((vista) => vigente() && setCarga({ tipo: "ok", vista }))
      .catch((error: unknown) => {
        if (!vigente()) return;
        const e = comoApiError(error);
        setCarga(e.status === 404 ? { tipo: "invalido" } : { tipo: "error", error: e });
      });
  }, []);

  useEffect(() => {
    let vigente = true;
    pedir(() => vigente);
    return () => {
      vigente = false;
    };
  }, [intento, pedir]);

  const recargar = () => {
    setCarga({ tipo: "cargando" });
    setIntento((n) => n + 1);
  };

  /** El estado cambió con la página abierta (409 ACTION_NOT_ALLOWED): se vuelve a pedir y se dibuja lo nuevo. */
  const refrescar = useCallback(() => {
    setPantalla("turno");
    setHecho(null);
    pedir();
  }, [pedir]);
  /** BE-2: el negocio movió el turno mientras se elegía otro horario (409 APPOINTMENT_CHANGED). */
  const turnoCambiado = useCallback(() => {
    setCambiado(true);
    refrescar();
  }, [refrescar]);
  const invalido = useCallback(() => setCarga({ tipo: "invalido" }), []);

  const vista = carga.tipo === "ok" ? carga.vista : null;
  const clave = vista ? `${pantalla}|${hecho?.tipo ?? ""}|${vista.appointment.status}|${vista.reason ?? ""}|${vista.appointment.startsAt}` : carga.tipo;
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const claveAnterior = useRef(clave);
  useEffect(() => {
    const anterior = claveAnterior.current;
    if (anterior === clave) return;
    claveAnterior.current = clave;
    if (anterior === "cargando") return;
    window.scrollTo({ top: 0 });
    tituloRef.current?.focus();
  }, [clave]);

  if (carga.tipo === "cargando") return <GestionCargando />;
  if (carga.tipo === "invalido") return <LinkInvalido />;
  if (carga.tipo === "error" || !vista) return <ErrorGestion error={carga.tipo === "error" ? carga.error : null} onReintentar={recargar} />;

  const { appointment: turno, business: negocio, actions, reason } = vista;
  const setVista = (nueva: Vista) => setCarga({ tipo: "ok", vista: nueva });
  const comun = { vista, tituloRef, token };

  let contenido: ReactNode;
  if (turno.status === "cancelado_por_cliente" || turno.status === "cancelado_por_negocio") {
    contenido = <Cancelado {...comun} recien={hecho?.tipo === "cancelado"} />;
  } else if (hecho?.tipo === "reprogramado") {
    contenido = (
      <Reprogramado
        {...comun}
        hecho={hecho}
        onVer={() => {
          setHecho(null);
          setPantalla("turno");
        }}
      />
    );
  } else if (reason === "finished" || turno.status === "realizado") {
    contenido = <Realizado {...comun} />;
  } else if (reason === "deadline_passed") {
    contenido = <FueraDePlazo {...comun} />;
  } else if (pantalla === "cancelar" && actions.cancel) {
    contenido = (
      <Cancelar
        {...comun}
        onVolver={() => setPantalla("turno")}
        onListo={(nueva) => {
          setVista(nueva);
          setHecho({ tipo: "cancelado" });
        }}
        onRefrescar={refrescar}
        onInvalido={invalido}
      />
    );
  } else if (pantalla === "reprogramar" && actions.reschedule) {
    contenido = (
      <Reprogramar
        {...comun}
        onVolver={() => setPantalla("turno")}
        onCambiado={turnoCambiado}
        onListo={(nueva) => {
          window.history.replaceState(null, "", nueva.manageUrl);
          tokenVigente.current = tokenDe(nueva.manageUrl);
          setToken(tokenVigente.current);
          const { manageUrl, emailSent, ...resto } = nueva;
          setVista(resto);
          setHecho({ tipo: "reprogramado", antes: turno.startsAt, manageUrl, emailSent });
        }}
        onRefrescar={refrescar}
        onInvalido={invalido}
      />
    );
  } else {
    contenido = (
      <>
        {cambiado ? (
          <div className="mb-4">
            <Aviso tipo="error" role="alert" titulo="Este turno cambió mientras lo mirabas.">
              Revisá los datos y probá de nuevo.
            </Aviso>
          </div>
        ) : null}
        <Turno
          {...comun}
          onCancelar={() => {
            setCambiado(false);
            setPantalla("cancelar");
          }}
          onReprogramar={() => {
            setCambiado(false);
            setPantalla("reprogramar");
          }}
        />
      </>
    );
  }

  return (
    <div
      className="publica publica--flujo"
      style={brandStyle({ brand: negocio.brand.brandColor, brandForeground: negocio.brand.brandForeground, brandStrong: negocio.brand.brandStrong })}
    >
      <header className="flujo-cabecera">
        <div className="interior">
          <div className="flex items-center justify-between gap-3">
            <a className="flujo-negocio" href={`/${negocio.slug}`} rel="noreferrer">
              <LogoNegocio negocio={negocio} chico />
              <span>{negocio.name}</span>
            </a>
            <span className="text-small t-muted shrink-0">Gestión de tu turno</span>
          </div>
        </div>
      </header>
      <main id="contenido" className="paso paso--entrar" key={clave}>
        {contenido}
      </main>
    </div>
  );
}

interface Comun {
  vista: Vista;
  tituloRef: Ref<HTMLHeadingElement>;
  token: string;
}

function Titulo({ tituloRef, children, className = "" }: { tituloRef: Ref<HTMLHeadingElement>; children: ReactNode; className?: string }) {
  return (
    <h1 ref={tituloRef} tabIndex={-1} className={`text-heading-sm paso__titulo ${className}`}>
      {children}
    </h1>
  );
}

function Volver({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="enlace-acento" onClick={onClick}>
      <Icono icon={ArrowLeft} />
      Tu turno
    </button>
  );
}

/* ---------- Sin marca: cargando, link inválido y error ---------- */

export function GestionCargando() {
  return (
    <main className="paso" id="contenido">
      <div role="status" className="pila">
        <span className="sr-only">Cargando tu turno…</span>
        <div className="esqueleto esqueleto--linea w-40" aria-hidden="true" />
        <div className="talon mt-4" aria-hidden="true">
          <div className="talon__arriba pila">
            <div className="esqueleto esqueleto--linea w-32" />
            <div className="esqueleto w-28" />
          </div>
          <div className="talon__corte" />
          <div className="talon__abajo pila">
            <div className="esqueleto esqueleto--linea" />
            <div className="esqueleto esqueleto--linea w-2/3" />
          </div>
        </div>
      </div>
    </main>
  );
}

/** HU-GES-01: igual para inexistente, revocado o vencido, sin color de marca ni datos del negocio (decisión 21). */
function LinkInvalido() {
  return (
    <main className="publica-contenedor publica-contenedor--centro" id="contenido">
      <div className="tarjeta estado">
        <div className="estado__icono">
          <Icono icon={Link2Off} />
        </div>
        <h1 className="text-subheading font-medium">Este link no es válido</h1>
        <p>Puede que haya vencido o que esté incompleto. Si te llegó más de un email, usá el link del más reciente.</p>
      </div>
      <p className="pie-publico">Turnos online con BENi</p>
    </main>
  );
}

function ErrorGestion({ error, onReintentar }: { error: ApiError | null; onReintentar: () => void }) {
  const espera = error?.code === "RATE_LIMITED";
  return (
    <main className="publica-contenedor publica-contenedor--centro" id="contenido">
      <div className="tarjeta estado" role="alert">
        <div className="estado__icono">
          <Icono icon={espera ? Timer : WifiOff} />
        </div>
        <h1 className="text-subheading font-medium">{espera ? "Muchas consultas seguidas" : "No pudimos cargar tu turno"}</h1>
        <p>
          {espera
            ? `Esperá ${waitText(error?.retryAfter ?? 60)} y probá de nuevo.`
            : "Puede ser la conexión. Probá de nuevo en unos segundos."}
        </p>
        <div className="mt-5">
          <button type="button" className="btn btn--borde btn--bloque" onClick={onReintentar}>
            <Icono icon={RotateCw} />
            Reintentar
          </button>
        </div>
      </div>
      <p className="pie-publico">Turnos online con BENi</p>
    </main>
  );
}

/* ---------- Talón del turno ---------- */

function TalonTurno({ vista }: { vista: Vista }) {
  const { appointment: turno, business: negocio } = vista;
  const fecha = capital(diaConMes(diaDe(turno.startsAt)));
  return (
    <Talon
      como="article"
      etiqueta="Tu turno"
      arriba={
        <>
          <p className="t-caption">{fecha}</p>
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
          {negocio.address ? (
            <li className="dato">
              <Icono icon={MapPin} />
              <div>
                <p className="dato__et">Dónde</p>
                <p className="dato__val">{negocio.address}</p>
              </div>
            </li>
          ) : null}
        </ul>
      }
    />
  );
}

/** F6: reservar de nuevo solo si el negocio toma turnos online; si no, el contacto. */
function OtroTurno({ vista, contactoSiempre = false }: { vista: Vista; contactoSiempre?: boolean }) {
  const { business: negocio } = vista;
  return (
    <div className="pila mt-5 sobre-canvas">
      {negocio.bookingOpen ? (
        <a className="btn btn--marca btn--grande btn--bloque" href={`/${negocio.slug}`} rel="noreferrer">
          Reservar otro turno
        </a>
      ) : null}
      {!negocio.bookingOpen || contactoSiempre ? <BotonesContacto negocio={negocio} principal={!negocio.bookingOpen} /> : null}
    </div>
  );
}

const servicioCon = (vista: Vista) =>
  vista.appointment.professionalAuto
    ? vista.appointment.service.name
    : `${vista.appointment.service.name} con ${vista.appointment.professional.displayName}`;

/* ---------- Turno ---------- */

function Turno({ vista, tituloRef, onCancelar, onReprogramar }: Comun & { onCancelar: () => void; onReprogramar: () => void }) {
  const { appointment: turno, actions, reason } = vista;
  const limite = cuando(turno.cancelDeadline);
  const bajada = actions.reschedule
    ? `Este es tu turno. Podés cambiarlo o cancelarlo hasta el ${limite}.`
    : actions.cancel
      ? `Este es tu turno. Podés cancelarlo hasta el ${limite}.`
      : "Este es tu turno.";
  return (
    <>
      <Titulo tituloRef={tituloRef}>{turno.clientFirstName ? `Hola, ${turno.clientFirstName}` : "Tu turno"}</Titulo>
      <p className="paso__bajada">{bajada}</p>
      <TalonTurno vista={vista} />
      {reason === "unavailable" ? (
        <div className="mt-5">
          <Aviso tipo="info" role="note" icon={CalendarClock}>
            <p>Por ahora no se puede cambiar el horario desde acá. Si necesitás otro día, comunicate con el negocio.</p>
            <div className="mt-3 sobre-canvas">
              <BotonesContacto negocio={vista.business} />
            </div>
          </Aviso>
        </div>
      ) : null}
      {actions.reschedule || actions.cancel ? (
        <div className="pila mt-5">
          {actions.reschedule ? (
            <button type="button" className="btn btn--marca btn--grande btn--bloque" onClick={onReprogramar}>
              <Icono icon={CalendarClock} />
              Cambiar día u hora
            </button>
          ) : null}
          {actions.cancel ? (
            <button type="button" className="btn btn--texto-peligro btn--bloque" onClick={onCancelar}>
              <Icono icon={CircleX} />
              Cancelar turno
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/* ---------- Fuera de plazo (HU-GES-02, P10) ---------- */

function FueraDePlazo({ vista, tituloRef }: Comun) {
  const { appointment: turno, business: negocio } = vista;
  const dia = diaDe(turno.startsAt);
  const distancia = diasEntre(diaDe(new Date()), dia);
  const cuandoEs = distancia <= 0 ? "hoy" : distancia === 1 ? "mañana" : `el ${diaLargo(dia)}`;
  const horas = Math.round((Date.parse(turno.startsAt) - Date.parse(turno.cancelDeadline)) / 3_600_000);
  const plazo = horas <= 0 ? "hasta el horario del turno" : `hasta ${horas} ${horas === 1 ? "hora" : "horas"} antes`;
  return (
    <>
      <Titulo tituloRef={tituloRef}>
        Tu turno es {cuandoEs} a las {horaDe(turno.startsAt)}
      </Titulo>
      <p className="paso__bajada">
        {servicioCon(vista)}
        {negocio.address ? ` · ${negocio.address}` : ""}.
      </p>
      <Aviso icon={Lock} titulo="Ya no se puede cambiar desde acá">
        <p>
          {negocio.name} acepta cambios {plazo}. Para cancelar, comunicate con el negocio.
        </p>
      </Aviso>
      <div className="mt-5 sobre-canvas">
        <BotonesContacto negocio={negocio} principal />
      </div>
    </>
  );
}

/* ---------- Realizado (HU-GES-04) ---------- */

function Realizado({ vista, tituloRef }: Comun) {
  return (
    <>
      <span className="badge badge--suave">
        <Icono icon={CircleCheck} />
        Turno realizado
      </span>
      <Titulo tituloRef={tituloRef} className="mt-3">
        Este turno ya pasó
      </Titulo>
      <div className="mt-4">
        <TalonTurno vista={vista} />
      </div>
      <OtroTurno vista={vista} />
    </>
  );
}

/* ---------- Cancelado ---------- */

function Cancelado({ vista, tituloRef, recien }: Comun & { recien: boolean }) {
  const { appointment: turno, business: negocio } = vista;
  const porNegocio = turno.status === "cancelado_por_negocio";
  return (
    <div className="tarjeta estado">
      <div className="estado__icono">
        <Icono icon={Ban} />
      </div>
      <span className="badge badge--borde">
        <Icono icon={Ban} />
        {porNegocio ? "Cancelado por el negocio" : "Cancelado por vos"}
      </span>
      <h1 ref={tituloRef} tabIndex={-1} className="text-heading-sm paso__titulo mt-3">
        {recien ? "Listo, cancelamos tu turno" : "Este turno está cancelado"}
      </h1>
      <p>
        Era el {cuando(turno.startsAt)}, {servicioCon(vista)}.{recien && turno.hasEmail ? " Te mandamos un email con el detalle." : ""}
      </p>
      {porNegocio ? <p>{negocio.name} canceló este turno. Si querés, reservá otro horario o escribiles.</p> : null}
      <OtroTurno vista={vista} contactoSiempre={porNegocio} />
    </div>
  );
}

/* ---------- Avisos de las acciones ---------- */

function useEspera(problema: Problema | null) {
  const hasta = problema?.tipo === "espera" ? problema.hasta : 0;
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!hasta) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setAhora(t);
      if (t >= hasta) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasta]);
  return { segundos: hasta ? Math.max(0, Math.ceil((hasta - ahora) / 1000)) : 0, sincronizar: () => setAhora(Date.now()) };
}

function AvisoProblema({
  problema,
  segundos,
  tituloRed,
  turno,
  onReintentar,
}: {
  problema: Problema | null;
  segundos: number;
  tituloRed: string;
  turno: Vista["appointment"];
  onReintentar: () => void;
}) {
  if (!problema) return null;
  if (problema.tipo === "espera") {
    return (
      <Aviso tipo="error" role="alert" icon={Timer} titulo="Muchos intentos seguidos">
        {segundos > 0 ? `Por seguridad, esperá ${waitText(segundos)} y probá de nuevo.` : "Ya podés probar de nuevo."}
      </Aviso>
    );
  }
  if (problema.tipo === "red") {
    return (
      <Aviso
        tipo="error"
        role="alert"
        titulo={tituloRed}
        accion={
          <button type="button" className="btn btn--borde" onClick={onReintentar}>
            <Icono icon={RotateCw} />
            Reintentar
          </button>
        }
      >
        Revisá tu conexión y probá de nuevo. Si ya se había hecho, no se repite.
      </Aviso>
    );
  }
  if (problema.tipo === "tomado" || problema.tipo === "horario") {
    return (
      <Aviso tipo="error" role="alert" titulo={problema.tipo === "tomado" ? "Ese horario se acaba de ocupar." : problema.mensaje}>
        Tu turno sigue el {cuando(turno.startsAt)}.
      </Aviso>
    );
  }
  return <Aviso tipo="error" role="alert" titulo={problema.mensaje} />;
}

function textoEspera(segundos: number, texto: string) {
  if (segundos <= 0) return texto;
  return `Probá de nuevo en ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;
}

/** Traduce el error de una acción. Devuelve null si ya lo resolvió (refrescar o link inválido). */
function problemaDe(error: ApiError, onRefrescar: () => void, onInvalido: () => void): Problema | null {
  if (error.code === "NETWORK") return { tipo: "red" };
  if (error.code === "RATE_LIMITED") return { tipo: "espera", hasta: Date.now() + (error.retryAfter ?? 60) * 1000 };
  if (error.code === "ACTION_NOT_ALLOWED") {
    onRefrescar();
    return null;
  }
  if (error.status === 404) {
    onInvalido();
    return null;
  }
  const mensaje = mensajeReserva(error.code);
  if (mensaje) return { tipo: "horario", mensaje };
  return { tipo: "general", mensaje: "Algo salió mal. Probá de nuevo." };
}

/* ---------- Cancelar (HU-GES-02) ---------- */

function Cancelar({
  vista,
  tituloRef,
  token,
  onVolver,
  onListo,
  onRefrescar,
  onInvalido,
}: Comun & { onVolver: () => void; onListo: (vista: Vista) => void; onRefrescar: () => void; onInvalido: () => void }) {
  const { appointment: turno } = vista;
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [problema, setProblema] = useState<Problema | null>(null);
  const espera = useEspera(problema);

  const enviar = async (event?: FormEvent) => {
    event?.preventDefault();
    if (enviando || espera.segundos > 0) return;
    setEnviando(true);
    setProblema(null);
    try {
      const nueva = await api.post<Vista>(`${rutaApi(token)}/cancel`, { reason: motivo.trim() || null });
      onListo(nueva);
    } catch (error) {
      const e = comoApiError(error);
      if (e.code === "VALIDATION_ERROR" && e.fields.reason) {
        setErrorMotivo("Revisá el motivo: puede tener hasta 200 caracteres, sin símbolos especiales.");
      } else {
        espera.sincronizar();
        setProblema(problemaDe(e, onRefrescar, onInvalido));
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <Volver onClick={onVolver} />
      <Titulo tituloRef={tituloRef}>¿Cancelás el turno del {cuando(turno.startsAt)}?</Titulo>
      <p className="paso__bajada">{servicioCon(vista)}. El horario queda libre para otra persona.</p>
      <Formulario className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo label="Motivo" optional error={errorMotivo}>
          {(props) => (
            <textarea
              {...props}
              className="control"
              name="motivo"
              maxLength={200}
              placeholder="Ej.: me surgió un viaje"
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                setErrorMotivo(null);
              }}
            />
          )}
        </Campo>
        <AvisoProblema problema={problema} segundos={espera.segundos} tituloRed="No pudimos cancelar el turno" turno={turno} onReintentar={() => enviar()} />
        <div className="pila">
          <BotonEnvio
            pendiente={enviando}
            textoPendiente="Cancelando…"
            className="btn btn--peligro btn--grande btn--bloque"
            disabled={espera.segundos > 0}
          >
            {textoEspera(espera.segundos, "Sí, cancelar el turno")}
          </BotonEnvio>
          <button type="button" className="btn btn--borde btn--bloque" onClick={onVolver}>
            No, mantenerlo
          </button>
        </div>
      </Formulario>
    </>
  );
}

/* ---------- Reprogramar (HU-GES-03) ---------- */

function Reprogramar({
  vista,
  tituloRef,
  token,
  onVolver,
  onListo,
  onCambiado,
  onRefrescar,
  onInvalido,
}: Comun & {
  onVolver: () => void;
  onCambiado: () => void;
  onListo: (nueva: ManageRescheduledDto) => void;
  onRefrescar: () => void;
  onInvalido: () => void;
}) {
  const { appointment: turno, business: negocio } = vista;
  const [hoy] = useState(() => diaDe(new Date()));
  const [diaPedido, setDiaPedido] = useState<string | null>(() => diaDe(turno.startsAt));
  const [hora, setHora] = useState<string | null>(null);
  const [falta, setFalta] = useState(false);
  const [cargas, setCargas] = useState<Record<string, CargaHorarios>>({});
  const [enviando, setEnviando] = useState(false);
  const [problema, setProblema] = useState<Problema | null>(null);
  const espera = useEspera(problema);

  const desde = inicioVentana(hoy, diaPedido);
  const carga = cargas[desde];
  const dia = diaMostrado(carga, diaPedido);

  useEffect(() => {
    if (cargas[desde]) return;
    let vigente = true;
    api
      .get<AvailabilityDto>(`${rutaApi(token)}/availability?${new URLSearchParams({ from: desde, days: String(VENTANA) })}`)
      .then((datos): CargaHorarios => ({ estado: "ok", datos }))
      .catch((error: unknown): CargaHorarios => ({ estado: "error", error: comoApiError(error) }))
      .then((resultado) => {
        if (!vigente) return;
        if (resultado.estado === "error" && resultado.error.code === "ACTION_NOT_ALLOWED") onRefrescar();
        else if (resultado.estado === "error" && resultado.error.status === 404) onInvalido();
        else setCargas((previas) => ({ ...previas, [desde]: resultado }));
      });
    return () => {
      vigente = false;
    };
  }, [cargas, desde, token, onRefrescar, onInvalido]);

  const olvidarCarga = () =>
    setCargas((previas) => {
      const resto = { ...previas };
      delete resto[desde];
      return resto;
    });

  const elegirDia = (nuevo: string) => {
    setHora(null);
    setFalta(false);
    setDiaPedido(nuevo);
  };

  const slot = carga?.estado === "ok" && dia && hora ? (carga.datos.days.find((d) => d.date === dia)?.slots.find((s) => horaDe(s.startsAt) === hora) ?? null) : null;

  const enviar = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!slot || !dia || !hora) {
      setFalta(true);
      return;
    }
    if (enviando || espera.segundos > 0) return;
    setEnviando(true);
    setProblema(null);
    try {
      const nueva = await api.post<ManageRescheduledDto>(`${rutaApi(token)}/reschedule`, {
        startsAt: slot.startsAt,
        professionalId: turno.professionalAuto ? "any" : turno.professional.id,
        expectedStartsAt: turno.startsAt,
      });
      onListo(nueva);
    } catch (error) {
      const e = comoApiError(error);
      if (e.code === "APPOINTMENT_CHANGED") {
        onCambiado();
      } else if (e.code === "SLOT_TAKEN") {
        const actualizada = (e.body as SlotTakenBody | null)?.availability;
        if (actualizada && carga?.estado === "ok") {
          const nuevos = new Map(actualizada.days.map((d) => [d.date, d]));
          const datos = { ...carga.datos, days: carga.datos.days.map((d) => nuevos.get(d.date) ?? d) };
          setCargas((previas) => ({ ...previas, [desde]: { estado: "ok", datos } }));
        } else {
          olvidarCarga();
        }
        setHora(null);
        setProblema({ tipo: "tomado" });
      } else {
        espera.sincronizar();
        const traducido = problemaDe(e, onRefrescar, onInvalido);
        if (traducido?.tipo === "horario") {
          setHora(null);
          olvidarCarga();
        }
        setProblema(traducido);
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <Volver onClick={onVolver} />
      <Titulo tituloRef={tituloRef}>Elegí el nuevo horario</Titulo>
      <p className="paso__bajada">{servicioCon(vista)}. Hasta que confirmes, tu turno actual sigue en pie.</p>
      <Aviso tipo="info" icon={CalendarDays}>
        <p>
          Ahora: <s>{cuando(turno.startsAt)}</s>
        </p>
      </Aviso>
      {problema ? (
        <div className="mt-4">
          <AvisoProblema problema={problema} segundos={espera.segundos} tituloRed="No pudimos cambiar el turno" turno={turno} onReintentar={() => enviar()} />
        </div>
      ) : null}
      <Formulario className="mt-4" onSubmit={enviar}>
        <SelectorHorario
          carga={carga}
          hoy={hoy}
          desde={desde}
          dia={dia}
          hora={hora}
          onDia={elegirDia}
          onHora={(h) => {
            setHora(h);
            setFalta(false);
          }}
          onReintentar={olvidarCarga}
          negocio={negocio}
          profesional={turno.professionalAuto ? null : turno.professional.displayName}
          onOtro={null}
          actual={turno.startsAt}
          pie={
            <>
              {falta ? (
                <p id="hora-error" className="msj-error mt-3" role="alert">
                  <Icono icon={CircleX} />
                  <span>Elegí un horario para seguir.</span>
                </p>
              ) : null}
              <div className="acciones-paso">
                <BotonEnvio
                  pendiente={enviando}
                  textoPendiente="Cambiando…"
                  className="btn btn--marca btn--grande btn--bloque"
                  disabled={espera.segundos > 0}
                >
                  {textoEspera(espera.segundos, hora && dia ? `Pasar al ${diaLargo(dia)} a las ${hora}` : "Cambiar el horario")}
                </BotonEnvio>
              </div>
            </>
          }
        />
      </Formulario>
    </>
  );
}

/* ---------- Reprogramado ---------- */

function Reprogramado({
  vista,
  tituloRef,
  hecho,
  onVer,
}: Comun & { hecho: Extract<Hecho, { tipo: "reprogramado" }>; onVer: () => void }) {
  const { appointment: turno } = vista;
  const guardar = !turno.hasEmail || !hecho.emailSent;
  return (
    <>
      <p className="fila font-medium">
        <Icono icon={CircleCheck} className="text-brand-strong" />
        Turno cambiado
      </p>
      <Titulo tituloRef={tituloRef} className="mt-2">
        Nuevo horario: {cuando(turno.startsAt)}
      </Titulo>
      <p className="paso__bajada">
        Antes era el {cuando(hecho.antes)}.{guardar ? "" : " Te mandamos un email con el link nuevo."}
      </p>
      {guardar ? (
        <div className="mb-5">
          <LinkParaGuardar manageUrl={hecho.manageUrl} titulo="Guardá este link para volver a tu turno" conEnlace={false} />
        </div>
      ) : null}
      <button type="button" className="btn btn--borde btn--bloque" onClick={onVer}>
        Ver mi turno
      </button>
    </>
  );
}
