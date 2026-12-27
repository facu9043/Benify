"use client";

import {
  Ban,
  CalendarClock,
  CalendarDays,
  CircleX,
  ClipboardList,
  History,
  Mail,
  MessageCircle,
  MessageSquareText,
  MoveRight,
  Phone,
  RotateCw,
  Send,
  User,
  UserCheck,
  UserRound,
  UserX,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AppointmentDetailDto, ChangedAppointmentDto } from "@/contracts/agenda";
import { isArMobile } from "@/domain/phone";
import { toZonedIso, zonedTime } from "@/domain/time";
import { horarioEnDia } from "@/ui/agenda";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, Formulario, Icono, MensajeOk } from "@/ui/components";
import { formatArPhone, formatDateTime, formatDuration, formatPrice, TIME_ZONE } from "@/ui/format";
import { diaConMes, diaDe, enlaceTelefono, enlaceWhatsapp, horaDe, sumarDias } from "@/ui/reserva";
import { EstadoTurno } from "@/ui/turnos";
import { usePanel } from "../../_componentes/panel-context";
import { aCinco, problemaDe, quienesHacen, SelectorHora, TURNO_CAMBIADO, useOpciones, type Problema } from "./turno-comun";

const capital = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

const TIPO_EMAIL: Record<AppointmentDetailDto["notifications"][number]["kind"], string> = {
  confirmacion: "Confirmación",
  recordatorio: "Recordatorio",
  cancelacion: "Cancelación",
  reprogramacion: "Reprogramación",
};

const MOTIVO_NO_PERMITIDO: Record<string, string> = {
  cancelled: "Este turno está cancelado.",
  finished: "Este turno ya pasó.",
  started: "Este turno ya empezó.",
  not_started: "Todavía no empezó: no se puede marcar la asistencia.",
  not_resendable: "Ese email ya no se puede reenviar.",
};

type Carga = { tipo: "cargando" } | { tipo: "error"; mensaje: string } | { tipo: "ok"; turno: AppointmentDetailDto };
type Modo = "ver" | "cancelar" | "mover";
type Mensaje = { tipo: "ok" | "error"; texto: string; extra?: string } | null;

/**
 * Detalle del turno (HU-PAN-06): hoja desde abajo en el celular y panel lateral en escritorio, con
 * `<dialog>` modal (foco atrapado; al cerrar vuelve a la tarjeta que lo abrió). Toda acción manda la
 * `version` que se está mirando; si el turno cambió, se avisa y se vuelve a pedir (E8-05).
 */
export function DetalleTurno({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: () => void }) {
  const { isOwner, refresh } = usePanel();
  const search = useSearchParams();
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const [modo, setModo] = useState<Modo>("ver");
  const [mensaje, setMensaje] = useState<Mensaje>(() =>
    search.get("cargado") === "1"
      ? { tipo: "ok", texto: "Turno cargado.", extra: search.get("sinEmail") === "1" ? "Sin email: avisale vos." : undefined }
      : null,
  );
  const [pendiente, setPendiente] = useState<string | null>(null);
  const cerrarRef = useRef(onCerrar);
  useEffect(() => {
    cerrarRef.current = onCerrar;
  }, [onCerrar]);

  const pedir = useCallback(async () => {
    try {
      const turno = await api.get<AppointmentDetailDto>(`/api/v1/panel/appointments/${id}`);
      setCarga({ tipo: "ok", turno });
    } catch (error) {
      const texto =
        error instanceof ApiError && (error.status === 404 || error.status === 403)
          ? "No encontramos este turno. Puede que ya no exista o que no sea tuyo."
          : generalMessage(error);
      setCarga({ tipo: "error", mensaje: texto });
    }
  }, [id]);

  // Con cacheComponents la ruta que se deja queda oculta (Activity): el modal se cierra al ocultarse,
  // sin avisar a la agenda, y se vuelve a abrir si se regresa a la misma URL. El evento `close` llega
  // en diferido: si el efecto se vuelve a montar antes (StrictMode en desarrollo, Activity), el `close`
  // que dejó la limpieza encuentra el diálogo otra vez abierto y se ignora (QA8-01).
  useLayoutEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) d.showModal();
    const alCerrar = () => {
      if (d.open) return;
      const tarjeta = document.querySelector<HTMLElement>(`[data-turno="${id}"]`);
      (opener && document.contains(opener) ? opener : tarjeta)?.focus();
      cerrarRef.current();
    };
    d.addEventListener("close", alCerrar);
    return () => {
      d.removeEventListener("close", alCerrar);
      if (d.open) d.close();
    };
  }, [id]);

  useEffect(() => {
    void pedir();
  }, [pedir]);

  const irAEmails = useRef(search.get("seccion") === "emails");
  useEffect(() => {
    if (carga.tipo !== "ok" || !irAEmails.current) return;
    irAEmails.current = false;
    const seccion = dialogo.current?.querySelector<HTMLElement>("#emails-turno");
    seccion?.scrollIntoView({ block: "start" });
    seccion?.focus({ preventScroll: true });
  }, [carga.tipo]);

  const volverAVer = () => {
    setModo("ver");
    titulo.current?.focus();
  };

  /** Errores de cualquier acción: turno cambiado, solo lectura o el texto que corresponda. */
  const fallo = async (error: unknown, porDefecto?: (p: Problema) => string | null) => {
    if (error instanceof ApiError && error.code === "APPOINTMENT_CHANGED") {
      setMensaje({ tipo: "error", texto: TURNO_CAMBIADO });
      setModo("ver");
      await pedir();
      onCambio();
      return;
    }
    if (error instanceof ApiError && error.code === "READ_ONLY") {
      setMensaje({ tipo: "error", texto: generalMessage(error) });
      setModo("ver");
      await refresh();
      await pedir();
      return;
    }
    if (error instanceof ApiError && error.code === "ACTION_NOT_ALLOWED") {
      const motivo = (error.body as { reason?: string } | null)?.reason ?? "";
      setMensaje({ tipo: "error", texto: MOTIVO_NO_PERMITIDO[motivo] ?? "Ya no se puede hacer esto con este turno." });
      setModo("ver");
      await pedir();
      onCambio();
      return;
    }
    const texto = porDefecto?.(problemaDe(error, "")) ?? (error instanceof ApiError && error.code === "NETWORK" ? "No pudimos guardar. Probá de nuevo." : generalMessage(error));
    setMensaje({ tipo: "error", texto });
  };

  const aplicar = (resultado: ChangedAppointmentDto, texto: string, extra?: string) => {
    setCarga({ tipo: "ok", turno: resultado.appointment });
    setMensaje({ tipo: "ok", texto, extra });
    setModo("ver");
    onCambio();
    window.setTimeout(() => titulo.current?.focus(), 0);
  };

  const asistencia = async (turno: AppointmentDetailDto, value: "asistio" | "no_vino" | null) => {
    if (pendiente) return;
    setPendiente(`asistencia-${value}`);
    setMensaje(null);
    try {
      const r = await api.post<ChangedAppointmentDto>(`/api/v1/panel/appointments/${turno.id}/attendance`, { version: turno.version, value });
      aplicar(r, value === "asistio" ? "Marcado: vino." : value === "no_vino" ? "Marcado: no vino." : "Marca quitada.");
    } catch (error) {
      await fallo(error, (p) => (p.tipo === "error" && error instanceof ApiError && error.code === "SLOT_TAKEN" ? "En ese horario ya cargaste otro turno." : null));
    } finally {
      setPendiente(null);
    }
  };

  const reenviar = async (turno: AppointmentDetailDto, notificacion: string) => {
    if (pendiente) return;
    setPendiente(`email-${notificacion}`);
    setMensaje(null);
    try {
      await api.post(`/api/v1/panel/notifications/${notificacion}/resend`, { version: turno.version });
      setMensaje({ tipo: "ok", texto: "Lo estamos enviando." });
      await pedir();
      onCambio();
    } catch (error) {
      await fallo(error);
    } finally {
      setPendiente(null);
    }
  };

  const turno = carga.tipo === "ok" ? carga.turno : null;

  return (
    <dialog ref={dialogo} className="hoja" aria-labelledby="detalle-titulo">
      <div className="hoja__cab">
        <h2 id="detalle-titulo" ref={titulo} tabIndex={-1} className="outline-none">
          {turno ? turno.client.name : "Turno"}
        </h2>
        <button type="button" className="btn btn--icono btn--sec" aria-label="Cerrar" onClick={() => dialogo.current?.close()}>
          <Icono icon={X} />
        </button>
      </div>
      <div className="hoja__cuerpo">
        {mensaje ? (
          mensaje.tipo === "ok" ? (
            <div className="flex flex-col gap-1">
              <MensajeOk>{mensaje.texto}</MensajeOk>
              {mensaje.extra ? <p className="font-medium">{mensaje.extra}</p> : null}
            </div>
          ) : (
            <Aviso tipo="error" role="alert">
              {mensaje.texto}
            </Aviso>
          )
        ) : null}
        {carga.tipo === "cargando" ? (
          <Cargando texto="Cargando el turno…" filas={3} />
        ) : carga.tipo === "error" ? (
          <Aviso
            tipo="error"
            role="alert"
            titulo="No pudimos abrir el turno"
            accion={
              <button type="button" className="btn btn--borde" onClick={() => void pedir()}>
                <Icono icon={RotateCw} />
                Reintentar
              </button>
            }
          >
            {carga.mensaje}
          </Aviso>
        ) : modo === "cancelar" ? (
          <CancelarTurno
            turno={carga.turno}
            onVolver={volverAVer}
            onListo={(r) => aplicar(r, "Turno cancelado.", r.emailSent === null && !r.appointment.client.email ? "No tiene email: avisale vos." : undefined)}
            onFallo={fallo}
          />
        ) : modo === "mover" ? (
          <MoverTurno
            turno={carga.turno}
            onVolver={volverAVer}
            onListo={(r) => aplicar(r, r.changed ? "Turno movido." : "No hubo cambios.", r.changed && r.emailSent === null ? "Avisale vos del cambio." : undefined)}
            onFallo={fallo}
          />
        ) : (
          <VerTurno
            turno={carga.turno}
            isOwner={isOwner}
            pendiente={pendiente}
            onAsistencia={(v) => void asistencia(carga.turno, v)}
            onReenviar={(n) => void reenviar(carga.turno, n)}
            onCancelar={() => {
              setMensaje(null);
              setModo("cancelar");
            }}
            onMover={() => {
              setMensaje(null);
              setModo("mover");
            }}
          />
        )}
      </div>
    </dialog>
  );
}

/* ---------- Ver ---------- */

function Dato({ icon, etiqueta, children }: { icon: typeof User; etiqueta: string; children: ReactNode }) {
  return (
    <div className="dato">
      <Icono icon={icon} />
      <div className="min-w-0">
        <p className="dato__et">{etiqueta}</p>
        <div className="dato__val">{children}</div>
      </div>
    </div>
  );
}

function VerTurno({
  turno,
  isOwner,
  pendiente,
  onAsistencia,
  onReenviar,
  onCancelar,
  onMover,
}: {
  turno: AppointmentDetailDto;
  isOwner: boolean;
  pendiente: string | null;
  onAsistencia: (value: "asistio" | "no_vino" | null) => void;
  onReenviar: (id: string) => void;
  onCancelar: () => void;
  onMover: () => void;
}) {
  const dia = diaDe(turno.startsAt);
  const c = turno.client;
  const borrado = c.anonymizedAt !== null;
  const cancelado = turno.status.startsWith("cancelado_");
  const { can } = turno;
  const hayAcciones = can.attendance || can.cancel || can.move;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <EstadoTurno status={turno.status} />
      </div>

      <div>
        <Dato icon={CalendarDays} etiqueta="Día y hora">
          {capital(diaConMes(dia))}, {horarioEnDia(dia, turno).replace(" – ", " a ")}
        </Dato>
        <Dato icon={ClipboardList} etiqueta="Servicio">
          {turno.service.name}
          <span className="t-muted block text-body">
            {formatDuration(turno.durationMin)} · {formatPrice(turno.priceCents)}
          </span>
        </Dato>
        <Dato icon={User} etiqueta="Profesional">
          {turno.professional.displayName}
          {turno.professional.active ? null : <span className="t-muted"> (inactivo)</span>}
        </Dato>
        <Dato icon={UserRound} etiqueta="Cliente">
          {c.name}
          {c.fileName ? <span className="t-muted block text-body">En la ficha: {c.fileName}</span> : null}
          {isOwner ? (
            <Link className="enlace-dato flex w-fit text-body" href={`/panel/clientes/${c.id}`}>
              Ver ficha del cliente
            </Link>
          ) : null}
        </Dato>
        {!borrado && c.phone ? (
          <Dato icon={Phone} etiqueta="Teléfono">
            <span className="num">{formatArPhone(c.phone)}</span>
            <span className="mt-2 flex flex-wrap gap-2">
              <a className="btn btn--borde" href={enlaceTelefono(c.phone)}>
                <Icono icon={Phone} />
                Llamar
              </a>
              {isArMobile(c.phone) ? (
                <a className="btn btn--borde" href={enlaceWhatsapp(c.phone)} target="_blank" rel="noopener noreferrer">
                  <Icono icon={MessageCircle} />
                  WhatsApp
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              ) : null}
            </span>
          </Dato>
        ) : null}
        {!borrado ? (
          <Dato icon={Mail} etiqueta="Email">
            {c.email ?? <span className="t-muted">Sin email</span>}
          </Dato>
        ) : null}
        {c.comment ? (
          <Dato icon={MessageSquareText} etiqueta="Comentario del cliente">
            <span className="whitespace-pre-line">{c.comment}</span>
          </Dato>
        ) : null}
        <Dato icon={CalendarClock} etiqueta="Origen">
          {turno.source === "online" ? "Reservó online" : "Cargado a mano"}
          <span className="t-muted block text-body">{formatDateTime(new Date(turno.createdAt))}</span>
        </Dato>
        {cancelado ? (
          <Dato icon={Ban} etiqueta="Cancelación">
            {turno.status === "cancelado_por_negocio" ? "Cancelado por el negocio" : "Canceló el cliente"}
            {turno.cancelledAt ? ` el ${formatDateTime(new Date(turno.cancelledAt))}` : ""}
            {turno.cancelReason ? (
              <span className="t-muted block text-body whitespace-pre-line">Motivo: {turno.cancelReason}</span>
            ) : null}
          </Dato>
        ) : null}
        {turno.changes.map((cambio) => (
          <Dato key={cambio.changedAt} icon={History} etiqueta="Cambio de horario">
            Antes: {formatDateTime(new Date(cambio.oldStartsAt))} con {cambio.oldProfessional}
            <span className="t-muted block text-body">
              Lo movió {cambio.changedBy === "negocio" ? "el negocio" : "el cliente"} el {formatDateTime(new Date(cambio.changedAt))}
            </span>
          </Dato>
        ))}
      </div>

      {hayAcciones ? (
        <section className="hoja__seccion" aria-labelledby="acciones-turno">
          <h3 id="acciones-turno">Acciones</h3>
          <div className="acciones-turno mt-2">
            {can.attendance && turno.status !== "asistio" ? (
              <button type="button" className="btn btn--tinta" disabled={!!pendiente} onClick={() => onAsistencia("asistio")}>
                <Icono icon={UserCheck} />
                Vino
              </button>
            ) : null}
            {can.attendance && turno.status !== "no_vino" ? (
              <button type="button" className="btn btn--borde" disabled={!!pendiente} onClick={() => onAsistencia("no_vino")}>
                <Icono icon={UserX} />
                No vino
              </button>
            ) : null}
            {can.attendance && turno.status !== "confirmado" ? (
              <button type="button" className="btn btn--sec" disabled={!!pendiente} onClick={() => onAsistencia(null)}>
                Quitar la marca
              </button>
            ) : null}
            {can.move ? (
              <button type="button" className="btn btn--borde" onClick={onMover}>
                <Icono icon={MoveRight} />
                Mover
              </button>
            ) : null}
            {can.cancel ? (
              <button type="button" className="btn btn--texto-peligro" onClick={onCancelar}>
                <Icono icon={Ban} />
                Cancelar turno
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="hoja__seccion" aria-labelledby="emails-turno">
        <h3 id="emails-turno" tabIndex={-1} className="outline-none">
          Emails al cliente
        </h3>
        {turno.notifications.length === 0 ? (
          <p className="t-muted mt-1">{!c.email && !borrado ? "Sin email: avisale vos." : "No hay emails para este turno."}</p>
        ) : (
          <ul className="lista-emails">
            {turno.notifications.map((n) =>
              n.status === "no_enviado" ? (
                <li key={n.id} className="email-fallido">
                  <Icono icon={CircleX} />
                  <div className="min-w-0">
                    <p className="font-semibold">No enviado: {TIPO_EMAIL[n.kind]}.</p>
                    <p className="t-muted num">{formatDateTime(new Date(n.at))}</p>
                    <p>Avisale al cliente por teléfono o WhatsApp.</p>
                    {n.canResend ? (
                      <button
                        type="button"
                        className="btn btn--borde mt-2"
                        disabled={!!pendiente}
                        aria-busy={pendiente === `email-${n.id}` || undefined}
                        onClick={() => onReenviar(n.id)}
                      >
                        <Icono icon={Send} />
                        {pendiente === `email-${n.id}` ? "Reenviando…" : "Reenviar"}
                      </button>
                    ) : null}
                  </div>
                </li>
              ) : (
                <li key={n.id}>
                  <Icono icon={Mail} className="t-muted" />
                  <div className="min-w-0">
                    <p className="font-medium">{TIPO_EMAIL[n.kind]}</p>
                    <p className="t-muted">
                      {n.status === "enviado" ? "Enviado" : "Pendiente"} · {formatDateTime(new Date(n.at))}
                    </p>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      {turno.clientHistory ? (
        <section className="hoja__seccion" aria-labelledby="historial-turno">
          <h3 id="historial-turno">Turnos de este cliente con vos</h3>
          {turno.clientHistory.length === 0 ? (
            <p className="t-muted mt-1">Es el primero.</p>
          ) : (
            <ul className="lista-filas">
              {turno.clientHistory.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block">{formatDateTime(new Date(h.startsAt))}</span>
                    <span className="t-muted text-body">{h.serviceName}</span>
                  </span>
                  <EstadoTurno status={h.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}

/* ---------- Cancelar (HU-PAN-03, 03.1 a 03.6) ---------- */

function CancelarTurno({
  turno,
  onVolver,
  onListo,
  onFallo,
}: {
  turno: AppointmentDetailDto;
  onVolver: () => void;
  onListo: (r: ChangedAppointmentDto) => void;
  onFallo: (error: unknown) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);

  const enviar = async (event: FormEvent) => {
    event.preventDefault();
    if (enviando) return;
    if (motivo.length > 200) return setError("El motivo puede tener hasta 200 caracteres.");
    setError(null);
    setEnviando(true);
    try {
      onListo(await api.post<ChangedAppointmentDto>(`/api/v1/panel/appointments/${turno.id}/cancel`, { version: turno.version, reason: motivo.trim() || null }));
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_ERROR" && e.fields.reason) setError("Revisá el motivo: hasta 200 caracteres, sin símbolos especiales.");
      else await onFallo(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Formulario className="flex flex-col gap-4 campos-16" onSubmit={enviar}>
      <h3 ref={titulo} tabIndex={-1} className="text-subheading font-semibold outline-none">
        ¿Cancelar el turno de {turno.client.name} del {diaConMes(diaDe(turno.startsAt))} a las {horaDe(turno.startsAt)}?
      </h3>
      <Campo label="Motivo (opcional, solo lo ve tu equipo)" error={error}>
        {(f) => <textarea {...f} className="control" name="motivo" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
      </Campo>
      <div className="flex flex-wrap gap-2">
        <BotonEnvio pendiente={enviando} textoPendiente="Cancelando…" className="btn btn--peligro">
          Cancelar turno
        </BotonEnvio>
        <button type="button" className="btn btn--borde" onClick={onVolver}>
          Volver
        </button>
      </div>
    </Formulario>
  );
}

/* ---------- Mover (solo dueño, 03.7 a 03.11) ---------- */

function MoverTurno({
  turno,
  onVolver,
  onListo,
  onFallo,
}: {
  turno: AppointmentDetailDto;
  onVolver: () => void;
  onListo: (r: ChangedAppointmentDto) => void;
  onFallo: (error: unknown) => Promise<void>;
}) {
  const [intento, setIntento] = useState(0);
  const opciones = useOpciones(intento);
  const hoy = diaDe(new Date());
  const [dia, setDia] = useState(() => diaDe(turno.startsAt));
  const [hora, setHora] = useState(() => aCinco(horaDe(turno.startsAt)));
  const [pro, setPro] = useState(turno.professional.id);
  const [confirmados, setConfirmados] = useState<{ allowOverTimeOff?: boolean; allowOutsideHours?: boolean }>({});
  const [problema, setProblema] = useState<Problema | null>(null);
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);

  const candidatos =
    opciones.estado === "ok"
      ? (() => {
          const lista = quienesHacen(opciones, turno.service.id);
          return lista.some((p) => p.id === turno.professional.id) ? lista : [{ id: turno.professional.id, displayName: turno.professional.displayName }, ...lista];
        })()
      : [{ id: turno.professional.id, displayName: turno.professional.displayName }];
  const nombrePro = candidatos.find((p) => p.id === pro)?.displayName ?? turno.professional.displayName;
  const nuevoInicio = toZonedIso(zonedTime(dia, hora, TIME_ZONE), TIME_ZONE);
  const igual = Date.parse(nuevoInicio) === Date.parse(turno.startsAt) && pro === turno.professional.id;
  const anterior = `${formatDateTime(new Date(turno.startsAt))}${pro !== turno.professional.id ? ` con ${turno.professional.displayName}` : ""}`;
  const nuevo = `${formatDateTime(new Date(nuevoInicio))}${pro !== turno.professional.id ? ` con ${nombrePro}` : ""}`;

  const cambiar = (f: () => void) => {
    f();
    setConfirmados({});
    setProblema(null);
  };

  const enviar = async (extra: typeof confirmados = {}) => {
    if (enviando || igual) return;
    const acumulado = { ...confirmados, ...extra };
    setEnviando(true);
    setProblema(null);
    try {
      onListo(
        await api.post<ChangedAppointmentDto>(`/api/v1/panel/appointments/${turno.id}/move`, {
          version: turno.version,
          startsAt: nuevoInicio,
          professionalId: pro,
          ...acumulado,
        }),
      );
    } catch (error) {
      const p = problemaDe(error, nombrePro);
      if (p.tipo === "confirmar") {
        setConfirmados(acumulado);
        setProblema({ ...p, mensaje: p.mensaje.replace("¿Cargarlo igual?", "¿Moverlo igual?") });
      } else if (p.tipo === "error") {
        setProblema(p);
      } else {
        await onFallo(error);
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Formulario
      className="flex flex-col gap-4 campos-16"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        return enviar();
      }}
    >
      <h3 ref={titulo} tabIndex={-1} className="text-subheading font-semibold outline-none">
        Mover el turno de {turno.client.name}
      </h3>
      {opciones.estado === "error" ? (
        <Aviso
          tipo="error"
          role="alert"
          accion={
            <button type="button" className="btn btn--borde" onClick={() => setIntento((n) => n + 1)}>
              <Icono icon={RotateCw} />
              Reintentar
            </button>
          }
        >
          {opciones.mensaje}
        </Aviso>
      ) : null}
      <Campo label="Fecha">
        {(f) => (
          <input
            {...f}
            type="date"
            className="control num"
            min={hoy}
            max={sumarDias(hoy, 365)}
            value={dia}
            onChange={(e) => e.target.value && cambiar(() => setDia(e.target.value))}
          />
        )}
      </Campo>
      <SelectorHora hora={hora} onHora={(h) => cambiar(() => setHora(h))} />
      <Campo label="Profesional">
        {(f) => (
          <select {...f} className="control" value={pro} onChange={(e) => cambiar(() => setPro(e.target.value))}>
            {candidatos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        )}
      </Campo>
      {!igual ? (
        <p className="font-medium" aria-live="polite">
          Mover de {anterior} a {nuevo}
        </p>
      ) : null}
      {problema?.tipo === "confirmar" ? (
        <Aviso
          role="alert"
          titulo={problema.mensaje}
          accion={
            <>
              <button
                type="button"
                className="btn btn--tinta"
                disabled={enviando}
                onClick={() => void enviar(problema.codigo === "OVER_TIME_OFF" ? { allowOverTimeOff: true } : { allowOutsideHours: true })}
              >
                Sí, moverlo igual
              </button>
              <button type="button" className="btn btn--borde" onClick={() => setProblema(null)}>
                Elegir otro horario
              </button>
            </>
          }
        />
      ) : problema?.tipo === "error" ? (
        <Aviso tipo="error" role="alert">
          {problema.mensaje}
        </Aviso>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <BotonEnvio pendiente={enviando} disabled={igual || problema?.tipo === "confirmar"}>
          Guardar cambio
        </BotonEnvio>
        <button type="button" className="btn btn--borde" onClick={onVolver}>
          Volver
        </button>
      </div>
    </Formulario>
  );
}
