"use client";

import { ArrowLeft, RotateCw, Search, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { CreatedAppointmentDto } from "@/contracts/agenda";
import { phoneErrorMessage } from "@/domain/phone";
import { toZonedIso, zonedTime } from "@/domain/time";
import { hrefAgenda } from "@/ui/agenda";
import { api } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Formulario, Icono } from "@/ui/components";
import { formatArPhone, formatDuration, formatPrice, TIME_ZONE } from "@/ui/format";
import { diaDe, sumarDias } from "@/ui/reserva";
import { usePanel } from "../../../_componentes/panel-context";
import { Encabezado } from "../../../_componentes/panel-shell";
import { aCinco, problemaDe, quienesHacen, SelectorHora, useOpciones, type Problema } from "../turno-comun";

interface Encontrado {
  id: string;
  name: string;
  phone: string;
  email: string | null;
}

type Cliente = { modo: "buscar" } | { modo: "elegido"; cliente: Encontrado } | { modo: "nuevo" };

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pareceTelefono = (texto: string) => /^[\d\s()+.-]{6,}$/.test(texto.trim());

/**
 * Turno manual (HU-PAN-02). Saltea la anticipación y el horario; sobre un bloqueo o fuera del horario
 * pregunta y repite el pedido con la confirmación (`canConfirm`). Lo escrito se conserva ante cualquier error.
 */
export function NuevoTurno() {
  const { isOwner, readOnly, refresh } = usePanel();
  const router = useRouter();
  const search = useSearchParams();
  const [intento, setIntento] = useState(0);
  const opciones = useOpciones(intento);
  const hoy = diaDe(new Date());
  const diaPedido = search.get("dia");
  const horaPedida = search.get("hora");
  const [dia, setDia] = useState(() => (diaPedido && DIA.test(diaPedido) && diaPedido >= hoy ? diaPedido : hoy));
  const [hora, setHora] = useState(() => (horaPedida && HORA.test(horaPedida) ? aCinco(horaPedida) : "10:00"));
  const [cliente, setCliente] = useState<Cliente>({ modo: "buscar" });
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [comentario, setComentario] = useState("");
  const [servicio, setServicio] = useState("");
  const [pro, setPro] = useState(search.get("pro") ?? "");
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [confirmados, setConfirmados] = useState<{ allowOverTimeOff?: boolean; allowOutsideHours?: boolean }>({});
  const [problema, setProblema] = useState<Problema | null>(null);
  const [enviando, setEnviando] = useState(false);

  const listas = opciones.estado === "ok" ? opciones : null;
  const servicios = useMemo(() => (listas ? listas.servicios.filter((s) => s.active && quienesHacen(listas, s.id).length > 0) : []), [listas]);
  const candidatos = useMemo(() => (listas && servicio ? quienesHacen(listas, servicio) : []), [listas, servicio]);
  const servicioElegido = servicios.find((s) => s.id === servicio);
  const proElegido = candidatos.find((p) => p.id === pro);

  useEffect(() => {
    if (servicio || servicios.length === 0) return;
    const preferido = pro ? servicios.find((s) => s.professionalIds.includes(pro)) : null;
    // Al llegar las opciones se elige el primer servicio que hace el profesional pedido.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setServicio((preferido ?? servicios[0])!.id);
  }, [servicios, servicio, pro]);

  useEffect(() => {
    if (candidatos.length > 0 && !candidatos.some((p) => p.id === pro)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPro(candidatos[0]!.id);
    }
  }, [candidatos, pro]);

  const tocar = () => {
    setConfirmados({});
    setProblema(null);
  };

  const validar = () => {
    const errores: Record<string, string> = {};
    if (cliente.modo === "buscar") errores.cliente = "Elegí un cliente o cargá uno nuevo.";
    const n = nombre.trim();
    if (cliente.modo !== "buscar" && (n.length < 2 || n.length > 80)) errores.nombre = "Escribí el nombre (de 2 a 80 letras).";
    if (cliente.modo === "nuevo") {
      const t = phoneErrorMessage(telefono);
      if (!telefono.trim()) errores.telefono = "Escribí el teléfono.";
      else if (t) errores.telefono = t;
    }
    if (email.trim() && !EMAIL.test(email.trim())) errores.email = "Revisá el email: falta la @ o el dominio.";
    if (!servicio) errores.servicio = "Elegí un servicio.";
    if (!pro) errores.pro = "Elegí quién lo hace.";
    if (!DIA.test(dia) || dia < hoy || dia > sumarDias(hoy, 365)) errores.dia = "Elegí un día desde hoy y hasta dentro de un año.";
    if (comentario.length > 300) errores.comentario = "El comentario puede tener hasta 300 caracteres.";
    return errores;
  };

  const enviar = async (extra: typeof confirmados = {}) => {
    if (enviando) return;
    const errores = validar();
    setCampos(errores);
    if (Object.keys(errores).length > 0) return;
    const acumulado = { ...confirmados, ...extra };
    const startsAt = toZonedIso(zonedTime(dia, hora, TIME_ZONE), TIME_ZONE);
    const emailLimpio = email.trim() || null;
    const datosCliente =
      cliente.modo === "elegido"
        ? { id: cliente.cliente.id, name: nombre.trim(), email: emailLimpio }
        : { name: nombre.trim(), phone: telefono.trim(), email: emailLimpio };
    setEnviando(true);
    setProblema(null);
    try {
      const r = await api.post<CreatedAppointmentDto>("/api/v1/panel/appointments", {
        client: datosCliente,
        serviceId: servicio,
        professionalId: pro,
        startsAt,
        comment: comentario.trim() || null,
        ...acumulado,
      });
      const destino = hrefAgenda({ dia: diaDe(r.appointment.startsAt), turno: r.appointment.id });
      // La página queda oculta (Activity) al navegar: se deja limpia para el próximo turno.
      setCliente({ modo: "buscar" });
      setNombre("");
      setTelefono("");
      setEmail("");
      setComentario("");
      setCampos({});
      setConfirmados({});
      setEnviando(false);
      router.push(`${destino}&cargado=1${r.emailSent === null ? "&sinEmail=1" : ""}`);
    } catch (error) {
      const p = problemaDe(error, proElegido?.displayName ?? "");
      if (p.tipo === "confirmar") setConfirmados(acumulado);
      if (p.tipo === "error" && p.campos) setCampos(camposDelServidor(p.campos));
      setProblema(p.tipo === "cambiado" ? { tipo: "error", mensaje: "No pudimos guardar. Probá de nuevo." } : p);
      setEnviando(false);
      if (p.tipo === "solo-lectura") await refresh();
    }
  };

  const volver = hrefAgenda({ dia });

  if (readOnly) {
    return (
      <>
        <Encabezado titulo="Nuevo turno" />
        {problema?.tipo === "solo-lectura" ? (
          <div className="mb-4">
            <Aviso tipo="error" role="alert">
              {problema.mensaje}
            </Aviso>
          </div>
        ) : null}
        <Link className="btn btn--borde" href={volver}>
          <Icono icon={ArrowLeft} />
          Volver a la agenda
        </Link>
      </>
    );
  }

  return (
    <div className="max-w-xl">
      <Link className="enlace-acento mb-2" href={volver}>
        <Icono icon={ArrowLeft} />
        Volver a la agenda
      </Link>
      <Encabezado titulo="Nuevo turno" bajada="Para quien llama o llega sin reservar. Podés elegir cualquier hora, de 5 en 5 minutos." />
      {opciones.estado === "cargando" ? (
        <Cargando texto="Preparando el formulario…" />
      ) : opciones.estado === "error" ? (
        <ErrorCarga mensaje={opciones.mensaje} onRetry={() => setIntento((n) => n + 1)} />
      ) : servicios.length === 0 ? (
        <Aviso tipo="info" role="note">
          {isOwner ? (
            <>
              Para cargar turnos, primero creá un servicio y asignale quién lo hace.{" "}
              <Link className="enlace" href="/panel/servicios">
                Ir a Servicios
              </Link>
            </>
          ) : (
            "No tenés servicios asignados para cargar turnos. Pedíselo al dueño del negocio."
          )}
        </Aviso>
      ) : (
        <Formulario
          className="flex flex-col gap-5 campos-16"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            return enviar();
          }}
        >
          <section className="tarjeta flex flex-col gap-4" aria-labelledby="seccion-cliente">
            <h2 id="seccion-cliente" className="text-subheading font-semibold">
              Cliente
            </h2>
            {cliente.modo === "buscar" ? (
              <BuscarCliente
                error={campos.cliente ?? null}
                onElegir={(c) => {
                  setCliente({ modo: "elegido", cliente: c });
                  setNombre(c.name);
                  setEmail(c.email ?? "");
                  setCampos({});
                  tocar();
                }}
                onNuevo={(texto) => {
                  setCliente({ modo: "nuevo" });
                  if (pareceTelefono(texto)) setTelefono(texto.trim());
                  else setNombre(texto.trim());
                  setCampos({});
                  tocar();
                }}
              />
            ) : (
              <>
                {cliente.modo === "elegido" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-canvas p-3">
                    <p className="min-w-0">
                      <span className="block font-medium">{cliente.cliente.name}</span>
                      <span className="t-muted num">{formatArPhone(cliente.cliente.phone)}</span>
                    </p>
                    <button
                      type="button"
                      className="btn btn--borde"
                      onClick={() => {
                        setCliente({ modo: "buscar" });
                        setNombre("");
                        setEmail("");
                        tocar();
                      }}
                    >
                      Cambiar cliente
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="enlace-acento"
                    onClick={() => {
                      setCliente({ modo: "buscar" });
                      tocar();
                    }}
                  >
                    <Icono icon={Search} />
                    Buscar un cliente que ya vino
                  </button>
                )}
                <Campo label="Nombre" error={campos.nombre} help={cliente.modo === "elegido" ? "Así va a figurar en este turno. La ficha no cambia." : undefined}>
                  {(f) => <input {...f} className="control" autoComplete="off" maxLength={80} value={nombre} onChange={(e) => (setNombre(e.target.value), tocar())} />}
                </Campo>
                {cliente.modo === "nuevo" ? (
                  <Campo label="Teléfono" error={campos.telefono} help="Con código de área, por ejemplo 11 5555-0000.">
                    {(f) => (
                      <input
                        {...f}
                        className="control num"
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        maxLength={40}
                        value={telefono}
                        onChange={(e) => (setTelefono(e.target.value), tocar())}
                      />
                    )}
                  </Campo>
                ) : null}
                <Campo label="Email" optional error={campos.email} help="Si lo cargás, le llega la confirmación y el recordatorio.">
                  {(f) => (
                    <input {...f} className="control" type="email" inputMode="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => (setEmail(e.target.value), tocar())} />
                  )}
                </Campo>
              </>
            )}
          </section>

          <section className="tarjeta flex flex-col gap-4" aria-labelledby="seccion-turno">
            <h2 id="seccion-turno" className="text-subheading font-semibold">
              Turno
            </h2>
            <Campo label="Servicio" error={campos.servicio} help={servicioElegido ? `${formatDuration(servicioElegido.durationMin)} · ${formatPrice(servicioElegido.priceCents)}` : undefined}>
              {(f) => (
                <select {...f} className="control" value={servicio} onChange={(e) => (setServicio(e.target.value), tocar())}>
                  {servicios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            {candidatos.length > 1 || isOwner ? (
              <Campo label="Quién lo hace" error={campos.pro}>
                {(f) => (
                  <select {...f} className="control" value={pro} onChange={(e) => (setPro(e.target.value), tocar())}>
                    {candidatos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                )}
              </Campo>
            ) : null}
            <Campo label="Día" error={campos.dia}>
              {(f) => (
                <input {...f} type="date" className="control num" min={hoy} max={sumarDias(hoy, 365)} value={dia} onChange={(e) => (setDia(e.target.value), tocar())} />
              )}
            </Campo>
            <SelectorHora hora={hora} onHora={(h) => (setHora(h), tocar())} error={campos.hora} />
            <Campo label="Comentario" optional error={campos.comentario}>
              {(f) => <textarea {...f} className="control" maxLength={300} value={comentario} onChange={(e) => (setComentario(e.target.value), tocar())} />}
            </Campo>
          </section>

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
                    Sí, cargarlo igual
                  </button>
                  <button type="button" className="btn btn--borde" onClick={() => setProblema(null)}>
                    Elegir otro horario
                  </button>
                </>
              }
            />
          ) : problema && problema.tipo !== "cambiado" ? (
            <Aviso tipo="error" role="alert">
              {problema.mensaje}
            </Aviso>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <BotonEnvio pendiente={enviando} disabled={problema?.tipo === "confirmar"} className="btn btn--tinta btn--grande">
              Guardar turno
            </BotonEnvio>
            <Link className="btn btn--borde btn--grande" href={volver}>
              Volver
            </Link>
          </div>
        </Formulario>
      )}
    </div>
  );
}

function camposDelServidor(fields: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [clave, mensaje] of Object.entries(fields)) {
    if (clave.endsWith("name")) out.nombre = mensaje;
    else if (clave.endsWith("phone")) out.telefono = mensaje;
    else if (clave.endsWith("email")) out.email = mensaje;
    else if (clave === "serviceId") out.servicio = mensaje;
    else if (clave === "professionalId") out.pro = mensaje;
    else if (clave === "startsAt") out.hora = mensaje;
    else if (clave === "comment") out.comentario = mensaje;
  }
  return out;
}

/* ---------- Buscar o crear cliente (02.1, PRF-02.2) ---------- */

function BuscarCliente({ error, onElegir, onNuevo }: { error: string | null; onElegir: (c: Encontrado) => void; onNuevo: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  const [resultado, setResultado] = useState<{ q: string; clientes: Encontrado[] } | { q: string; error: true } | null>(null);
  const [reintento, setReintento] = useState(0);
  const ultimo = useRef(0);
  const q = texto.trim();

  useEffect(() => {
    if (q.length < 2) return;
    const numero = ++ultimo.current;
    const reloj = window.setTimeout(() => {
      api
        .get<{ clients: Encontrado[] }>(`/api/v1/panel/client-lookup?${new URLSearchParams({ q })}`)
        .then((r) => numero === ultimo.current && setResultado({ q, clientes: r.clients }))
        .catch(() => numero === ultimo.current && setResultado({ q, error: true }));
    }, 250);
    return () => window.clearTimeout(reloj);
  }, [q, reintento]);

  const vigente = resultado && resultado.q === q && q.length >= 2 ? resultado : null;

  return (
    <div className="flex flex-col gap-3">
      <Campo label="Buscar por nombre o teléfono" error={error}>
        {(f) => (
          <div className="buscador">
            <Icono icon={Search} />
            <input {...f} className="control" type="search" autoComplete="off" maxLength={80} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
        )}
      </Campo>
      <div aria-live="polite">
        {q.length < 2 ? null : !vigente ? (
          <p className="t-muted">Buscando…</p>
        ) : "error" in vigente ? (
          <Aviso
            tipo="error"
            accion={
              <button type="button" className="btn btn--borde" onClick={() => setReintento((n) => n + 1)}>
                <Icono icon={RotateCw} />
                Reintentar
              </button>
            }
          >
            No pudimos buscar. Probá de nuevo.
          </Aviso>
        ) : vigente.clientes.length === 0 ? (
          <p className="t-muted">No encontramos a nadie con «{q}».</p>
        ) : (
          <ul className="tarjeta tarjeta--lista lista-filas" aria-label="Clientes encontrados">
            {vigente.clientes.map((c) => (
              <li key={c.id}>
                <button type="button" className="fila-cliente w-full border-0 bg-transparent text-left" onClick={() => onElegir(c)}>
                  <span className="min-w-0">
                    <b className="block">{c.name}</b>
                    <span className="t-muted num">{formatArPhone(c.phone)}</span>
                  </span>
                  <span className="t-muted text-small">Elegir</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="btn btn--borde self-start" onClick={() => onNuevo(texto)}>
        <Icono icon={UserPlus} />
        Cliente nuevo
      </button>
    </div>
  );
}
