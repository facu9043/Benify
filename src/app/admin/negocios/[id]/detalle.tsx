"use client";

import { ArrowRight, CalendarPlus, ChevronLeft, ExternalLink, History, Pause, Play, ScrollText, SearchX } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  AdminBusinessDetailDto,
  AuditChangeDto,
  ExtensionPreviewDto,
  ReactivateResultDto,
  SubscriptionChangeDto,
  SuspendResultDto,
} from "@/contracts/admin";
import { suspendSchema } from "@/contracts/admin";
import { daysLeftText, displayDay, type SubscriptionState } from "@/domain/subscription-state";
import { api, ApiError } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, Estado, Formulario, GrupoCampos, Icono, MensajeOk } from "@/ui/components";
import { addDays, formatArPhone } from "@/ui/format";
import { CATEGORY_LABELS } from "@/ui/labels";
import { check } from "@/ui/validate";
import { adminPost, Dialogo, Fecha, useAdminGet } from "../../_componentes/admin-ui";
import { salirYReingresar } from "../../_componentes/admin-root";
import {
  diaDe,
  ERROR_GUARDAR,
  ErrorConReintento,
  esVencida,
  EstadoSuscripcion,
  Instantanea,
  NO_BLOQUEA,
  quien,
  SinCargar,
  textoAccion,
  textoEstado,
} from "../../_componentes/suscripcion";
import { LISTADO_GUARDADO } from "../negocios";

type Accion = "extender" | "suspender" | "reactivar" | null;
type Resultado = { tipo: "ok"; texto: string } | null;

const DATES_CHANGED = "Las fechas cambiaron. Revisá y confirmá de nuevo.";

function listadoGuardado(): string {
  const guardado = typeof window === "undefined" ? null : sessionStorage.getItem(LISTADO_GUARDADO);
  return guardado?.startsWith("/admin/negocios") ? guardado : "/admin/negocios";
}

/** HU-ADM-05: todo lo de un negocio, con extender, suspender y reactivar (HU-ADM-02, 03 y 06). */
export function DetalleNegocio() {
  const { id } = useParams<{ id: string }>();
  const { load, reload } = useAdminGet<AdminBusinessDetailDto>(`/api/v1/admin/businesses/${encodeURIComponent(id)}`);
  const [accion, setAccion] = useState<Accion>(null);
  const [resultado, setResultado] = useState<Resultado>(null);
  const [volver] = useState(listadoGuardado);

  function terminar(texto: string) {
    setAccion(null);
    setResultado({ tipo: "ok", texto });
    reload(true);
  }

  const enlaceVolver = (
    <Link className="volver" href={volver}>
      <Icono icon={ChevronLeft} />
      Negocios
    </Link>
  );

  if (load.status === "loading") {
    return (
      <>
        {enlaceVolver}
        <Cargando texto="Cargando el negocio…" />
      </>
    );
  }
  if (load.status === "error") {
    if (load.httpStatus === 404) {
      return (
        <div className="tarjeta">
          <Estado
            icon={SearchX}
            tituloNivel={1}
            titulo="No encontramos ese negocio."
            acciones={
              <Link className="btn btn--borde" href="/admin/negocios">
                Ver todos los negocios
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <>
        {enlaceVolver}
        <h1 className="sr-only">Negocio</h1>
        <ErrorConReintento titulo="No pudimos cargar el negocio." onRetry={() => reload()} />
      </>
    );
  }

  const { business: b, owner, subscription: s, activity, history } = load.data;
  const suspendida = s.state === "suspendida";

  return (
    <>
      {enlaceVolver}
      <div className="mb-5 mt-1 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-heading-sm [overflow-wrap:anywhere]">{b.name}</h1>
          <p className="t-muted mt-1">
            {b.publicUrl} · {CATEGORY_LABELS[b.category]}
          </p>
        </div>
        <Link className="btn btn--borde" href={`/admin/auditoria?negocio=${encodeURIComponent(b.id)}`}>
          <Icono icon={ScrollText} />
          Ver en auditoría
        </Link>
      </div>

      <div aria-live="polite" className="mb-4 empty:hidden">
        {resultado ? (
          <div className="tarjeta py-4">
            <MensajeOk>{resultado.texto}</MensajeOk>
          </div>
        ) : null}
      </div>

      <div className="detalle-negocio">
        <section className="tarjeta bloque-admin" aria-labelledby="bloque-suscripcion">
          <h2 id="bloque-suscripcion">Suscripción</h2>
          <div className="flex flex-wrap items-center gap-2">
            <EstadoSuscripcion state={s.state} />
            <span className="t-muted">{s.plan}</span>
          </div>
          <p className="cifra mt-3">{daysLeftText(s.daysLeft)}</p>
          {esVencida(s.state) ? <p className="t-muted mt-1">{NO_BLOQUEA}</p> : null}
          <dl className="lista-datos mt-4">
            <div>
              <dt>Inicio</dt>
              <dd>{diaDe(s.startedAt)}</dd>
            </div>
            <div>
              <dt>Fin de la prueba</dt>
              <dd>{displayDay(s.trialEndsOn)}</dd>
            </div>
            <div>
              <dt>Vencimiento vigente</dt>
              <dd>{displayDay(s.currentEnd)}</dd>
            </div>
          </dl>
          <div className="acciones-admin">
            <button
              type="button"
              className="btn btn--tinta"
              onClick={() => {
                setResultado(null);
                setAccion("extender");
              }}
            >
              <Icono icon={CalendarPlus} />
              Extender gratis
            </button>
            <button
              type="button"
              className={suspendida ? "btn btn--borde" : "btn btn--texto-peligro"}
              onClick={() => {
                setResultado(null);
                setAccion(suspendida ? "reactivar" : "suspender");
              }}
            >
              <Icono icon={suspendida ? Play : Pause} />
              {suspendida ? "Reactivar" : "Suspender"}
            </button>
          </div>
        </section>

        <section className="tarjeta bloque-admin" aria-labelledby="bloque-actividad">
          <h2 id="bloque-actividad">Actividad</h2>
          <ul className="flex flex-col gap-2">
            <li>Profesionales activos: {activity.activeProfessionals}</li>
            <li>Turnos en los últimos 30 días: {activity.appointmentsLast30Days}</li>
            <li>
              {activity.lastAppointmentCreatedAt ? (
                <>
                  Último turno cargado: <Fecha iso={activity.lastAppointmentCreatedAt} />
                </>
              ) : (
                "Todavía no cargó turnos"
              )}
            </li>
          </ul>
        </section>

        <section className="tarjeta bloque-admin" aria-labelledby="bloque-negocio">
          <h2 id="bloque-negocio">Negocio</h2>
          <dl className="lista-datos">
            <div>
              <dt>Nombre</dt>
              <dd>{b.name}</dd>
            </div>
            <div>
              <dt>Página</dt>
              <dd>
                <a className="enlace inline-flex min-h-11 items-center gap-1" href={b.publicUrl} target="_blank" rel="noopener noreferrer">
                  {b.publicUrl}
                  <Icono icon={ExternalLink} className="icono--s" />
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              </dd>
            </div>
            <div>
              <dt>Rubro</dt>
              <dd>{CATEGORY_LABELS[b.category]}</dd>
            </div>
            <div>
              <dt>Dirección</dt>
              <dd>
                <SinCargar valor={b.address} />
              </dd>
            </div>
            <div>
              <dt>Teléfono</dt>
              <dd>
                <SinCargar valor={b.phone}>{formatArPhone(b.phone)}</SinCargar>
              </dd>
            </div>
            <div>
              <dt>WhatsApp</dt>
              <dd>
                <SinCargar valor={b.whatsapp}>{formatArPhone(b.whatsapp)}</SinCargar>
              </dd>
            </div>
            <div>
              <dt>Instagram</dt>
              <dd>
                <SinCargar valor={b.instagram}>@{b.instagram?.replace(/^@/, "")}</SinCargar>
              </dd>
            </div>
            <div>
              <dt>Alta</dt>
              <dd>{diaDe(b.createdAt)}</dd>
            </div>
          </dl>
        </section>

        <section className="tarjeta bloque-admin" aria-labelledby="bloque-dueno">
          <h2 id="bloque-dueno">Dueño</h2>
          <dl className="lista-datos">
            <div>
              <dt>Nombre</dt>
              <dd>
                <SinCargar valor={owner.name} />
              </dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                <SinCargar valor={owner.email} />
              </dd>
            </div>
          </dl>
        </section>

        <section className="tarjeta tarjeta--lista bloque-admin bloque-ancho" aria-labelledby="bloque-historial">
          <h2 id="bloque-historial" className="px-5 pt-5">
            Historial
          </h2>
          {history.length === 0 ? (
            <Estado icon={History} titulo="Todavía no hiciste cambios en este negocio." tituloNivel={3} />
          ) : (
            <ul className="lista-filas" aria-label="Historial">
              {history.map((h) => (
                <FilaHistorial key={h.id} cambio={h} />
              ))}
            </ul>
          )}
        </section>
      </div>

      {accion === "extender" ? <Extender detalle={load.data} onCerrar={() => setAccion(null)} onTerminado={terminar} /> : null}
      {accion === "suspender" ? <Suspender detalle={load.data} onCerrar={() => setAccion(null)} onTerminado={terminar} /> : null}
      {accion === "reactivar" ? <Reactivar detalle={load.data} onCerrar={() => setAccion(null)} onTerminado={terminar} /> : null}
    </>
  );
}

function FilaHistorial({ cambio }: { cambio: AuditChangeDto }) {
  return (
    <li className="movimiento">
      <p className="text-small t-muted">
        <Fecha iso={cambio.at} />
      </p>
      <div className="min-w-0">
        <p className="movimiento__que">{textoAccion(cambio.action)}</p>
        <p className="text-small t-muted [overflow-wrap:anywhere]">{quien(cambio.actor)}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="cambio">
          <Instantanea valor={cambio.before} />
          <Icono icon={ArrowRight} />
          <span className="sr-only">pasó a</span>
          <Instantanea valor={cambio.after} />
        </p>
        {cambio.reason ? <p className="movimiento__motivo text-small">Motivo: {cambio.reason}</p> : null}
      </div>
    </li>
  );
}

type Modo = "days" | "months" | "date";
type Previa = { status: "vacia" } | { status: "cargando" } | { status: "ok"; data: ExtensionPreviewDto } | { status: "error"; message: string };

const MODOS: { modo: Modo; label: string; campo: string; vacio: string }[] = [
  { modo: "days", label: "Sumar días", campo: "Días", vacio: "Ingresá un número entero de 1 a 365." },
  { modo: "months", label: "Sumar meses", campo: "Meses", vacio: "Ingresá un número entero de 1 a 24." },
  { modo: "date", label: "Elegir fecha", campo: "Fecha nueva", vacio: "Elegí una fecha." },
];

const textoPrevia = (p: ExtensionPreviewDto) =>
  `Va a pasar de ${displayDay(p.currentEnd)} a ${displayDay(p.newEnd)} (${daysLeftText(p.newDaysLeft)}).`;

interface DialogoProps {
  detalle: AdminBusinessDetailDto;
  onCerrar: () => void;
  onTerminado: (texto: string) => void;
}

/** 06.1 a 06.11: la vista previa la calcula el servidor y se confirma con esas mismas fechas (D-75). */
function Extender({ detalle, onCerrar, onTerminado }: DialogoProps) {
  const pathname = usePathname();
  const { business: b, subscription: s } = detalle;
  const [modo, setModo] = useState<Modo>("days");
  const [valor, setValor] = useState("");
  const [fecha, setFecha] = useState("");
  const [reason, setReason] = useState("");
  const [previa, setPrevia] = useState<Previa>({ status: "vacia" });
  const [version, setVersion] = useState(0);
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pedido = useRef(0);
  const actual = MODOS.find((m) => m.modo === modo)!;
  const entrada = modo === "date" ? fecha : valor.trim();
  const hoy = addDays(s.currentEnd, -s.daysLeft);
  const minimo = addDays(s.currentEnd > hoy ? s.currentEnd : hoy, 1);

  useEffect(() => {
    const n = ++pedido.current;
    if (!entrada) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPrevia({ status: "vacia" });
      return;
    }
    setPrevia({ status: "cargando" });
    const query = new URLSearchParams(modo === "date" ? { mode: modo, date: entrada } : { mode: modo, value: entrada });
    const timer = window.setTimeout(() => {
      api
        .get<ExtensionPreviewDto>(`/api/v1/admin/businesses/${encodeURIComponent(b.id)}/extension-preview?${query.toString()}`)
        .then((data) => {
          if (n !== pedido.current) return;
          setPrevia({ status: "ok", data });
          setErrorCampo(null);
        })
        .catch((error) => {
          if (n !== pedido.current) return;
          if (error instanceof ApiError && error.status === 401) return void salirYReingresar(pathname);
          const message =
            error instanceof ApiError && error.code === "VALIDATION_ERROR"
              ? (error.fields.value ?? error.fields.date ?? error.message)
              : "No pudimos calcular la fecha nueva. Probá de nuevo.";
          setPrevia({ status: "error", message });
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [b.id, modo, entrada, version, pathname]);

  const mensajeCampo = errorCampo ?? (previa.status === "error" ? previa.message : null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const motivo = check(suspendSchema, { reason });
    setErrorMotivo(motivo.ok ? null : (motivo.fields.reason ?? null));
    if (previa.status === "vacia") setErrorCampo(actual.vacio);
    if (!motivo.ok || previa.status !== "ok") return;
    const { currentEnd, newEnd } = previa.data;
    setPending(true);
    try {
      const body =
        modo === "date"
          ? { mode: modo, date: fecha, reason: motivo.data.reason, expectedCurrentEnd: currentEnd, expectedNewEnd: newEnd }
          : { mode: modo, value: Number(entrada), reason: motivo.data.reason, expectedCurrentEnd: currentEnd, expectedNewEnd: newEnd };
      const hecho = await adminPost<SubscriptionChangeDto>(`/api/v1/admin/businesses/${encodeURIComponent(b.id)}/extend`, body);
      onTerminado(`Listo: ahora vence el ${displayDay(hecho.currentEnd)}.`);
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.code === "DATES_CHANGED") {
        setGeneral(DATES_CHANGED);
        setVersion((v) => v + 1);
        return;
      }
      if (failure instanceof ApiError && failure.code === "VALIDATION_ERROR" && Object.keys(failure.fields).length > 0) {
        const campo = failure.fields.value ?? failure.fields.date;
        if (campo) setErrorCampo(campo);
        if (failure.fields.reason) setErrorMotivo(failure.fields.reason);
        if (campo || failure.fields.reason) return;
      }
      setGeneral(ERROR_GUARDAR);
    }
  }

  return (
    <Dialogo titulo="Extender gratis" onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <p>
          <b className="font-medium [overflow-wrap:anywhere]">{b.name}</b> vence el {displayDay(s.currentEnd)} ({daysLeftText(s.daysLeft)}).
        </p>
        {s.state === "suspendida" ? (
          <Aviso role="note" tipo="info">
            Sigue suspendido: extender no lo reactiva.
          </Aviso>
        ) : null}
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <GrupoCampos legend="Cómo extender" legendClassName="etiqueta mb-2">
          <div className="opciones-chip">
            {MODOS.map((m) => (
              <label key={m.modo} className="opcion-chip">
                <input
                  type="radio"
                  name="modo"
                  value={m.modo}
                  checked={modo === m.modo}
                  onChange={() => {
                    setModo(m.modo);
                    setErrorCampo(null);
                  }}
                />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        </GrupoCampos>
        <Campo key={modo} label={actual.campo} error={mensajeCampo}>
          {(f) =>
            modo === "date" ? (
              <input
                {...f}
                className="control"
                type="date"
                name="date"
                min={minimo}
                value={fecha}
                onChange={(e) => {
                  setFecha(e.target.value);
                  setErrorCampo(null);
                }}
                required
              />
            ) : (
              <input
                {...f}
                className="control"
                type="text"
                name="value"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={valor}
                onChange={(e) => {
                  setValor(e.target.value);
                  setErrorCampo(null);
                }}
                required
              />
            )
          }
        </Campo>
        <div className="vista-previa" aria-live="polite">
          {previa.status === "ok" ? (
            <p>{textoPrevia(previa.data)}</p>
          ) : previa.status === "cargando" ? (
            <p className="t-muted">Calculando…</p>
          ) : (
            <p className="t-muted">Acá vas a ver la fecha nueva antes de confirmar.</p>
          )}
        </div>
        <Campo label="Motivo" error={errorMotivo} help="Solo lo ves vos.">
          {(f) => (
            <textarea {...f} className="control" name="reason" maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value); setErrorMotivo(null); }} required />
          )}
        </Campo>
        <div className="dialogo__acciones">
          <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
            Volver
          </button>
          <BotonEnvio pendiente={pending} textoPendiente="Guardando…" disabled={previa.status === "cargando"} className="btn btn--tinta">
            Extender
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}

/** 03.1 a 03.3: los efectos se leen antes de confirmar; el motivo es obligatorio. */
function Suspender({ detalle, onCerrar, onTerminado }: DialogoProps) {
  const { business: b, activity } = detalle;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const result = check(suspendSchema, { reason });
    if (!result.ok) return setError(result.fields.reason ?? null);
    setError(null);
    setPending(true);
    try {
      const hecho = await adminPost<SuspendResultDto>(`/api/v1/admin/businesses/${encodeURIComponent(b.id)}/suspend`, result.data);
      onTerminado(hecho.changed ? `Listo: ${b.name} quedó suspendido.` : "Este negocio ya estaba suspendido.");
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.fields.reason) return setError(failure.fields.reason);
      setGeneral(ERROR_GUARDAR);
    }
  }

  return (
    <Dialogo titulo={`Suspender ${b.name}`} onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <ul className="efectos">
          <li>La página de {b.name} sigue visible, pero no toma reservas nuevas.</li>
          <li>El dueño y su equipo pueden ver el panel, pero no hacer cambios.</li>
          <li>
            Los turnos ya reservados siguen en pie ({activity.upcomingConfirmed} confirmados de hoy en adelante) y salen sus recordatorios.
          </li>
          <li>Los clientes pueden cancelar con su link, pero no cambiar el horario.</li>
          <li>El dueño no va a poder crear otro negocio.</li>
          <li>No le mandamos ningún aviso por email.</li>
        </ul>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Motivo" error={error} help="Solo lo ves vos: no aparece en la página pública ni en el panel del dueño.">
          {(f) => (
            <textarea {...f} className="control" name="reason" maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} required />
          )}
        </Campo>
        <div className="dialogo__acciones">
          <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
            Volver
          </button>
          <BotonEnvio pendiente={pending} textoPendiente="Suspendiendo…" className="btn btn--peligro">
            Suspender negocio
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}

/** Estado por fechas con los días que calculó el servidor (D-72): no se usa el reloj del navegador. */
function estadoAlReactivar(s: AdminBusinessDetailDto["subscription"]): SubscriptionState {
  if (s.periodEndsOn) return s.daysLeft >= 0 ? "activa" : "vencida";
  return s.daysLeft >= 0 ? "prueba" : "prueba_vencida";
}

/** 03.6 a 03.8: motivo opcional; el estado queda según las fechas. */
function Reactivar({ detalle, onCerrar, onTerminado }: DialogoProps) {
  const { business: b, subscription: s } = detalle;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const estado = textoEstado(estadoAlReactivar(s));
  const dias = daysLeftText(s.daysLeft);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const motivo = reason.trim();
    if (motivo !== "") {
      const result = check(suspendSchema, { reason });
      if (!result.ok) return setError(result.fields.reason ?? null);
    }
    setError(null);
    setPending(true);
    try {
      const hecho = await adminPost<ReactivateResultDto>(
        `/api/v1/admin/businesses/${encodeURIComponent(b.id)}/reactivate`,
        motivo ? { reason: motivo } : {},
      );
      onTerminado(hecho.changed ? `Listo: ${b.name} vuelve a tomar reservas.` : "Este negocio no está suspendido.");
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.fields.reason) return setError(failure.fields.reason);
      setGeneral(ERROR_GUARDAR);
    }
  }

  return (
    <Dialogo titulo={`Reactivar ${b.name}`} onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <p>
          {b.name} vuelve a tomar reservas y el panel vuelve a la normalidad. Estado: {estado}, {dias.charAt(0).toLowerCase() + dias.slice(1)}.
        </p>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Motivo" optional error={error} help="Solo lo ves vos.">
          {(f) => <textarea {...f} className="control" name="reason" maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} />}
        </Campo>
        <div className="dialogo__acciones">
          <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
            Volver
          </button>
          <BotonEnvio pendiente={pending} textoPendiente="Reactivando…" className="btn btn--tinta">
            Reactivar negocio
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}
