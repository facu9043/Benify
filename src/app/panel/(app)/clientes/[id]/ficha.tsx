"use client";

import { ArrowLeft, Ban, Mail, MessageCircle, Pencil, Phone, Trash2, UserX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CancelFutureDto, ClientFileDto, ClientTurnDto } from "@/contracts/clients";
import { isArMobile, phoneErrorMessage } from "@/domain/phone";
import { hrefAgenda } from "@/ui/agenda";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Estado, Formulario, Icono, MensajeOk } from "@/ui/components";
import { formatArPhone, formatDateTime, formatDay } from "@/ui/format";
import { diaDe, enlaceTelefono, enlaceWhatsapp } from "@/ui/reserva";
import { EstadoTurno } from "@/ui/turnos";
import { usePanel } from "../../../_componentes/panel-context";
import { SoloDueno } from "../../../_componentes/panel-shell";

type Carga = { tipo: "cargando" } | { tipo: "error"; mensaje: string } | { tipo: "ok"; ficha: ClientFileDto };
type Panel = null | "editar" | "cancelar-futuros" | "borrar";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Ficha del cliente (HU-PAN-05, 07 y 08). Solo el dueño. Lo que se puede hacer sale de `can`. */
export function FichaCliente() {
  return (
    <SoloDueno>
      <Ficha />
    </SoloDueno>
  );
}

function Ficha() {
  const { id } = useParams<{ id: string }>();
  const { refresh } = usePanel();
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const [panel, setPanel] = useState<Panel>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string; detalle?: string[] } | null>(null);
  const [masHistorial, setMasHistorial] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);

  const pedir = useCallback(async () => {
    try {
      setCarga({ tipo: "ok", ficha: await api.get<ClientFileDto>(`/api/v1/panel/clients/${id}`) });
    } catch (e) {
      setCarga({ tipo: "error", mensaje: e instanceof ApiError && e.status === 404 ? "No encontramos este cliente." : generalMessage(e) });
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void pedir();
  }, [pedir]);

  const cerrarPanel = () => {
    setPanel(null);
    titulo.current?.focus();
  };

  const fallo = async (e: unknown) => {
    if (e instanceof ApiError && e.code === "READ_ONLY") await refresh();
    setMensaje({ tipo: "error", texto: e instanceof ApiError && e.code === "NETWORK" ? "No pudimos guardar. Probá de nuevo." : generalMessage(e) });
    await pedir();
  };

  if (carga.tipo === "cargando") return <Cargando texto="Cargando la ficha…" />;
  if (carga.tipo === "error") return <ErrorCarga mensaje={carga.mensaje} onRetry={() => void pedir()} />;
  const { ficha } = carga;
  const c = ficha.client;

  const volver = (
    <Link className="enlace-acento mb-2" href="/panel/clientes">
      <Icono icon={ArrowLeft} />
      Clientes
    </Link>
  );

  if (c.anonymizedAt) {
    return (
      <>
        {volver}
        <div className="tarjeta max-w-xl">
          <Estado icon={UserX} titulo="Cliente eliminado" tituloNivel={1}>
            Datos borrados el {formatDay(new Date(c.anonymizedAt), true)}.
          </Estado>
        </div>
      </>
    );
  }

  const cancelables = ficha.upcoming.filter((t) => t.cancellable);

  const verMasHistorial = async () => {
    if (!ficha.nextHistoryCursor || masHistorial) return;
    setMasHistorial(true);
    try {
      const mas = await api.get<ClientFileDto>(`/api/v1/panel/clients/${id}?${new URLSearchParams({ historyCursor: ficha.nextHistoryCursor })}`);
      setCarga({ tipo: "ok", ficha: { ...ficha, history: [...ficha.history, ...mas.history], nextHistoryCursor: mas.nextHistoryCursor } });
    } catch (e) {
      setMensaje({ tipo: "error", texto: generalMessage(e) });
    } finally {
      setMasHistorial(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        {volver}
        <div className="mb-0 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 ref={titulo} tabIndex={-1} className="text-heading-sm outline-none [overflow-wrap:anywhere]">
              {c.name}
            </h1>
            <p className="t-muted mt-1">Cliente desde el {formatDay(new Date(c.createdAt), true)}</p>
          </div>
          {ficha.can.edit && panel !== "editar" ? (
            <button type="button" className="btn btn--borde" onClick={() => (setMensaje(null), setPanel("editar"))}>
              <Icono icon={Pencil} />
              Editar datos
            </button>
          ) : null}
        </div>
      </div>

      {mensaje ? (
        mensaje.tipo === "ok" ? (
          <div className="flex flex-col gap-1">
            <MensajeOk>{mensaje.texto}</MensajeOk>
            {mensaje.detalle?.map((d) => (
              <p key={d} className="text-small">
                {d}
              </p>
            ))}
          </div>
        ) : (
          <Aviso tipo="error" role="alert">
            {mensaje.texto}
          </Aviso>
        )
      ) : null}

      {panel === "editar" ? (
        <EditarDatos
          ficha={ficha}
          onVolver={cerrarPanel}
          onListo={(nueva) => {
            setCarga({ tipo: "ok", ficha: nueva });
            setMensaje({ tipo: "ok", texto: "Datos guardados." });
            cerrarPanel();
          }}
          onFallo={fallo}
        />
      ) : (
        <section className="tarjeta" aria-label="Contacto">
          <div className="dato">
            <Icono icon={Phone} />
            <div className="min-w-0">
              <p className="dato__et">Teléfono</p>
              <p className="dato__val num">{formatArPhone(c.phone)}</p>
              {c.phone ? (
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
              ) : null}
            </div>
          </div>
          <div className="dato">
            <Icono icon={Mail} />
            <div className="min-w-0">
              <p className="dato__et">Email</p>
              <p className="dato__val">{c.email ?? <span className="t-muted">Sin email</span>}</p>
            </div>
          </div>
        </section>
      )}

      {ficha.counts ? (
        <section aria-labelledby="contadores">
          <h2 id="contadores" className="sr-only">
            Resumen de turnos
          </h2>
          <dl className="contadores tarjeta">
            {(
              [
                ["Turnos", ficha.counts.total],
                ["Vino", ficha.counts.attended],
                ["No vino", ficha.counts.noShow],
                ["Canceló el cliente", ficha.counts.cancelledByClient],
                ["Cancelados por el negocio", ficha.counts.cancelledByBusiness],
              ] as const
            ).map(([et, n]) => (
              <div key={et} className="min-w-0">
                <dt>{et}</dt>
                <dd>{n}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <Nota ficha={ficha} onGuardada={(nueva) => setCarga({ tipo: "ok", ficha: nueva })} onFallo={fallo} />

      <section aria-labelledby="proximos">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="proximos" className="text-subheading font-semibold">
            Próximos
          </h2>
          {ficha.can.cancelFuture && panel !== "cancelar-futuros" ? (
            <button type="button" className="btn btn--texto-peligro" onClick={() => (setMensaje(null), setPanel("cancelar-futuros"))}>
              <Icono icon={Ban} />
              Cancelar turnos futuros
            </button>
          ) : null}
        </div>
        {panel === "cancelar-futuros" && cancelables.length > 0 ? (
          <CancelarFuturos
            clienteId={c.id}
            turnos={cancelables}
            onVolver={cerrarPanel}
            onListo={(r, total) => {
              const omitidos = r.skipped.map((s) => {
                const t = cancelables.find((x) => x.id === s.id);
                return t ? `No se canceló el del ${formatDateTime(new Date(t.startsAt))}: ${MOTIVO_OMITIDO[s.reason]}` : "";
              });
              setMensaje({ tipo: "ok", texto: r.cancelled === total ? (total === 1 ? "Cancelamos 1 turno." : `Cancelamos ${total} turnos.`) : `Cancelamos ${r.cancelled} de ${total}.`, detalle: omitidos.filter(Boolean) });
              cerrarPanel();
              void pedir();
            }}
            onFallo={fallo}
          />
        ) : null}
        <ListaTurnos turnos={ficha.upcoming} vacio="No tiene turnos próximos." />
      </section>

      <section aria-labelledby="historial">
        <h2 id="historial" className="mb-3 text-subheading font-semibold">
          Historial
        </h2>
        <ListaTurnos turnos={ficha.history} vacio="Todavía no tiene turnos pasados." />
        {ficha.nextHistoryCursor ? (
          <button type="button" className="btn btn--borde mt-3" disabled={masHistorial} aria-busy={masHistorial || undefined} onClick={() => void verMasHistorial()}>
            {masHistorial ? "Cargando…" : "Ver más"}
          </button>
        ) : null}
      </section>

      {ficha.can.edit ? (
        <section aria-labelledby="borrar-datos" className="tarjeta flex flex-col gap-3">
          <h2 id="borrar-datos" className="text-subheading font-semibold">
            Borrar datos del cliente
          </h2>
          {!ficha.can.anonymize ? (
            <>
              <p>Primero cancelá sus turnos futuros.</p>
              {ficha.can.cancelFuture && panel !== "cancelar-futuros" ? (
                <button type="button" className="btn btn--borde self-start" onClick={() => (setMensaje(null), setPanel("cancelar-futuros"))}>
                  Cancelar turnos futuros
                </button>
              ) : null}
            </>
          ) : panel === "borrar" ? (
            <BorrarDatos
              clienteId={c.id}
              onVolver={cerrarPanel}
              onListo={() => {
                setPanel(null);
                setMensaje(null);
                void pedir();
              }}
              onFallo={fallo}
            />
          ) : (
            <>
              <p className="t-muted">
                Se borran su nombre, teléfono, email, nota y comentarios. Los turnos quedan sin datos personales para tus estadísticas. No se puede
                deshacer.
              </p>
              <button type="button" className="btn btn--texto-peligro self-start" onClick={() => (setMensaje(null), setPanel("borrar"))}>
                <Icono icon={Trash2} />
                Borrar datos del cliente
              </button>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}

const MOTIVO_OMITIDO: Record<CancelFutureDto["skipped"][number]["reason"], string> = {
  cancelled: "ya estaba cancelado",
  started: "ya empezó",
  finished: "ya pasó",
  changed: "cambió mientras tanto",
};

function ListaTurnos({ turnos, vacio }: { turnos: ClientTurnDto[]; vacio: string }) {
  if (turnos.length === 0) return <p className="t-muted">{vacio}</p>;
  return (
    <ul className="tarjeta tarjeta--lista lista-filas">
      {turnos.map((t) => (
        <li key={t.id}>
          <Link className="fila-turno fila-cliente" href={hrefAgenda({ dia: diaDe(t.startsAt), turno: t.id })}>
            <span className="min-w-0">
              <span className="block font-medium">{formatDateTime(new Date(t.startsAt))}</span>
              <span className="t-muted block [overflow-wrap:anywhere]">
                {t.serviceName} · con {t.professionalName}
              </span>
            </span>
            <EstadoTurno status={t.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Nota interna (05.4) ---------- */

function Nota({ ficha, onGuardada, onFallo }: { ficha: ClientFileDto; onGuardada: (f: ClientFileDto) => void; onFallo: (e: unknown) => Promise<void> }) {
  const [texto, setTexto] = useState(ficha.client.internalNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const editable = ficha.can.edit;

  const guardar = async (valor: string | null) => {
    if (enviando) return;
    if ((valor ?? "").length > 500) return setError("La nota puede tener hasta 500 caracteres.");
    setError(null);
    setOk(null);
    setEnviando(true);
    try {
      const nueva = await api.patch<ClientFileDto>(`/api/v1/panel/clients/${ficha.client.id}`, { internalNote: valor });
      onGuardada(nueva);
      setTexto(nueva.client.internalNote ?? "");
      setOk(valor ? "Nota guardada." : "Nota borrada.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_ERROR") setError("Revisá la nota: hasta 500 caracteres, sin símbolos especiales.");
      else await onFallo(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section aria-labelledby="nota" className="tarjeta flex flex-col gap-3">
      <h2 id="nota" className="text-subheading font-semibold">
        Nota interna
      </h2>
      {editable ? (
        <Formulario
          className="flex flex-col gap-3 campos-16"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            return guardar(texto.trim() || null);
          }}
        >
          <Campo label="Solo la ve el dueño" error={error} help={<span className="num">{texto.length}/500</span>}>
            {(f) => <textarea {...f} className="control" maxLength={500} value={texto} onChange={(e) => (setTexto(e.target.value), setOk(null))} />}
          </Campo>
          <div className="flex flex-wrap gap-2">
            <BotonEnvio pendiente={enviando}>Guardar nota</BotonEnvio>
            {ficha.client.internalNote ? (
              <button type="button" className="btn btn--borde" disabled={enviando} onClick={() => void guardar(null)}>
                Borrar nota
              </button>
            ) : null}
          </div>
          {ok ? <MensajeOk>{ok}</MensajeOk> : null}
        </Formulario>
      ) : (
        <p className={ficha.client.internalNote ? "whitespace-pre-line [overflow-wrap:anywhere]" : "t-muted"}>{ficha.client.internalNote ?? "Sin nota."}</p>
      )}
    </section>
  );
}

/* ---------- Editar datos (05.5, 05.6) ---------- */

function EditarDatos({
  ficha,
  onVolver,
  onListo,
  onFallo,
}: {
  ficha: ClientFileDto;
  onVolver: () => void;
  onListo: (f: ClientFileDto) => void;
  onFallo: (e: unknown) => Promise<void>;
}) {
  const c = ficha.client;
  const [nombre, setNombre] = useState(c.name);
  const [telefono, setTelefono] = useState(formatArPhone(c.phone));
  const [email, setEmail] = useState(c.email ?? "");
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);

  const enviar = async (event: FormEvent) => {
    event.preventDefault();
    if (enviando) return;
    const errores: Record<string, string> = {};
    if (nombre.trim().length < 2 || nombre.trim().length > 80) errores.nombre = "Escribí el nombre (de 2 a 80 letras).";
    const t = phoneErrorMessage(telefono);
    if (!telefono.trim()) errores.telefono = "Escribí el teléfono.";
    else if (t) errores.telefono = t;
    if (email.trim() && !EMAIL.test(email.trim())) errores.email = "Revisá el email: falta la @ o el dominio.";
    setCampos(errores);
    setOcupado(null);
    if (Object.keys(errores).length > 0) return;
    setEnviando(true);
    try {
      onListo(await api.patch<ClientFileDto>(`/api/v1/panel/clients/${c.id}`, { name: nombre.trim(), phone: telefono.trim(), email: email.trim() || null }));
    } catch (e) {
      if (e instanceof ApiError && e.code === "PHONE_TAKEN") {
        setCampos({ telefono: "Ya hay un cliente con ese teléfono." });
        setOcupado((e.body as { clientId?: string } | null)?.clientId ?? null);
      } else if (e instanceof ApiError && e.code === "VALIDATION_ERROR") {
        const f = e.fields;
        setCampos({
          ...(f.name ? { nombre: f.name } : {}),
          ...(f.phone ? { telefono: f.phone } : {}),
          ...(f.email ? { email: "Revisá el email: falta la @ o el dominio." } : {}),
        });
      } else {
        await onFallo(e);
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Formulario className="tarjeta flex flex-col gap-4 campos-16" onSubmit={enviar}>
      <h2 ref={titulo} tabIndex={-1} className="text-subheading font-semibold outline-none">
        Editar datos
      </h2>
      <p className="t-muted">Los turnos ya cargados conservan el nombre y el email con que se cargaron.</p>
      <Campo label="Nombre" error={campos.nombre}>
        {(f) => <input {...f} className="control" autoComplete="off" maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} />}
      </Campo>
      <Campo label="Teléfono" error={campos.telefono}>
        {(f) => <input {...f} className="control num" type="tel" inputMode="tel" autoComplete="off" maxLength={40} value={telefono} onChange={(e) => setTelefono(e.target.value)} />}
      </Campo>
      {ocupado ? (
        <Link className="enlace self-start" href={`/panel/clientes/${ocupado}`}>
          Ver la ficha de ese cliente
        </Link>
      ) : null}
      <Campo label="Email" optional error={campos.email}>
        {(f) => <input {...f} className="control" type="email" inputMode="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Campo>
      <div className="flex flex-wrap gap-2">
        <BotonEnvio pendiente={enviando}>Guardar datos</BotonEnvio>
        <button type="button" className="btn btn--borde" onClick={onVolver}>
          Volver
        </button>
      </div>
    </Formulario>
  );
}

/* ---------- Cancelar en lote (HU-PAN-07) ---------- */

function CancelarFuturos({
  clienteId,
  turnos,
  onVolver,
  onListo,
  onFallo,
}: {
  clienteId: string;
  turnos: ClientTurnDto[];
  onVolver: () => void;
  onListo: (r: CancelFutureDto, total: number) => void;
  onFallo: (e: unknown) => Promise<void>;
}) {
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(turnos.map((t) => t.id)));
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  const n = marcados.size;

  const enviar = async (event: FormEvent) => {
    event.preventDefault();
    if (enviando) return;
    if (n === 0) return setError("Marcá al menos un turno.");
    if (motivo.length > 200) return setError("El motivo puede tener hasta 200 caracteres.");
    setError(null);
    setEnviando(true);
    try {
      const elegidos = turnos.filter((t) => marcados.has(t.id)).map((t) => ({ id: t.id, version: t.version }));
      const r = await api.post<CancelFutureDto>(`/api/v1/panel/clients/${clienteId}/cancel-future`, { appointments: elegidos, reason: motivo.trim() || null });
      onListo(r, elegidos.length);
    } catch (e) {
      await onFallo(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Formulario className="tarjeta mb-4 flex flex-col gap-4 campos-16" onSubmit={enviar}>
      <h3 ref={titulo} tabIndex={-1} className="text-subheading font-semibold outline-none">
        Cancelar turnos futuros
      </h3>
      <p className="t-muted">Desmarcá los que sí son de este cliente. Cada cliente recibe un email por cada turno cancelado.</p>
      <fieldset className="grupo-campos" aria-invalid={error && n === 0 ? true : undefined}>
        <legend className="sr-only">Turnos a cancelar</legend>
        <ul className="lista-filas rounded-[18px] border border-hairline">
          {turnos.map((t) => (
            <li key={t.id}>
              <label className="casilla casilla--turno">
                <input
                  type="checkbox"
                  checked={marcados.has(t.id)}
                  onChange={(e) =>
                    setMarcados((prev) => {
                      const sig = new Set(prev);
                      if (e.target.checked) sig.add(t.id);
                      else sig.delete(t.id);
                      return sig;
                    })
                  }
                />
                <span className="min-w-0">
                  <span className="block font-medium">{formatDateTime(new Date(t.startsAt))}</span>
                  <span className="block [overflow-wrap:anywhere]">
                    {t.serviceName} · con {t.professionalName}
                  </span>
                  <span className="t-muted block text-small [overflow-wrap:anywhere]">
                    {t.clientName} · {t.clientEmail ?? "Sin email"}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <Campo label="Motivo (opcional, solo lo ve tu equipo)" error={error && n > 0 ? error : null}>
        {(f) => <textarea {...f} className="control" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
      </Campo>
      {error && n === 0 ? (
        <p className="msj-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <BotonEnvio pendiente={enviando} textoPendiente="Cancelando…" className="btn btn--peligro" disabled={n === 0}>
          {n === 1 ? "Cancelar 1 turno" : `Cancelar ${n} turnos`}
        </BotonEnvio>
        <button type="button" className="btn btn--borde" onClick={onVolver}>
          Volver
        </button>
      </div>
    </Formulario>
  );
}

/* ---------- Borrar datos (HU-PAN-08, D-67) ---------- */

function BorrarDatos({ clienteId, onVolver, onListo, onFallo }: { clienteId: string; onVolver: () => void; onListo: () => void; onFallo: (e: unknown) => Promise<void> }) {
  const [entiendo, setEntiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const casilla = useRef<HTMLInputElement>(null);
  useEffect(() => casilla.current?.focus(), []);

  const enviar = async (event: FormEvent) => {
    event.preventDefault();
    if (enviando) return;
    if (!entiendo) return setError("Marcá la casilla para confirmar.");
    setError(null);
    setEnviando(true);
    try {
      await api.post(`/api/v1/panel/clients/${clienteId}/anonymize`, { confirm: true });
      onListo();
    } catch (e) {
      if (e instanceof ApiError && e.code === "HAS_FUTURE_APPOINTMENTS") setError("Primero cancelá sus turnos futuros.");
      else await onFallo(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Formulario className="flex flex-col gap-3" onSubmit={enviar}>
      <p>Se borran su nombre, teléfono, email, nota y comentarios. Los turnos quedan sin datos personales para tus estadísticas. No se puede deshacer.</p>
      <p className="t-muted">Los emails que ya se enviaron siguen en las casillas de quienes los recibieron.</p>
      <label className="casilla">
        <input
          ref={casilla}
          type="checkbox"
          checked={entiendo}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "borrar-error" : undefined}
          onChange={(e) => (setEntiendo(e.target.checked), setError(null))}
        />
        <span>Entiendo que no se puede deshacer</span>
      </label>
      {error ? (
        <p id="borrar-error" className="msj-error">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <BotonEnvio pendiente={enviando} textoPendiente="Borrando…" className="btn btn--peligro">
          Borrar datos del cliente
        </BotonEnvio>
        <button type="button" className="btn btn--borde" onClick={onVolver}>
          Volver
        </button>
      </div>
    </Formulario>
  );
}
