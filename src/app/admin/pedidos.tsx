"use client";

import { Inbox, RotateCw } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { AccessRequestDto, AccessRequestListDto, AccessRequestStatus, SentInvitationDto } from "@/contracts/owners";
import { reasonSchema } from "@/contracts/owners";
import { ApiError } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, Estado, Formulario, Icono, MensajeOk } from "@/ui/components";
import { CATEGORY_LABELS } from "@/ui/labels";
import { check } from "@/ui/validate";
import {
  adminPost,
  Dialogo,
  EstadoInvitacion,
  Fecha,
  HAS_ACCOUNT_NOTE,
  INVITE_NOTE,
  invitationErrorMessage,
  useAdminGet,
  YaTieneCuenta,
} from "./_componentes/admin-ui";

const FILTROS: { status: AccessRequestStatus; label: string; vacio: string; bajada?: string }[] = [
  { status: "nuevo", label: "Nuevos", vacio: "No hay pedidos nuevos.", bajada: "Cuando alguien complete el formulario, lo vas a ver acá." },
  { status: "invitado", label: "Invitados", vacio: "Todavía no invitaste a nadie desde un pedido." },
  { status: "descartado", label: "Descartados", vacio: "No descartaste ningún pedido." },
];

const ESTADO_PEDIDO: Record<AccessRequestStatus, string> = { nuevo: "Nuevo", invitado: "Invitado", descartado: "Descartado" };

type Accion = { kind: "invitar" | "descartar"; pedido: AccessRequestDto } | null;
type Resultado = { tipo: "ok"; texto: string; nota?: string } | { tipo: "error"; texto: string; aInvitaciones?: boolean } | null;

/** HU-INV-04 y 05: pedidos de acceso con sus filtros, invitar y descartar. */
export function Pedidos() {
  const [status, setStatus] = useState<AccessRequestStatus>("nuevo");
  const { load, reload } = useAdminGet<AccessRequestListDto>(`/api/v1/admin/access-requests?status=${status}`);
  const [accion, setAccion] = useState<Accion>(null);
  const [resultado, setResultado] = useState<Resultado>(null);
  const counts = load.status === "ready" ? load.data.counts : null;
  const filtro = FILTROS.find((f) => f.status === status)!;

  return (
    <>
      <div className="mb-5">
        <h1 className="text-heading-sm">Pedidos de acceso</h1>
        <p className="t-muted mt-1">Gente que completó el formulario de Solicitar acceso.</p>
      </div>

      <div className="chips-filtro mb-4" role="group" aria-label="Filtrar pedidos">
        {FILTROS.map((f) => (
          <button
            key={f.status}
            type="button"
            className="chip-filtro"
            aria-pressed={status === f.status}
            onClick={() => {
              setStatus(f.status);
              setResultado(null);
            }}
          >
            {f.label}
            {counts ? <span className="contador-filtro"> {counts[f.status]}</span> : null}
          </button>
        ))}
      </div>

      <div aria-live="polite" className="mb-4 empty:hidden">
        {resultado?.tipo === "ok" ? (
          <div className="tarjeta flex flex-col gap-2 py-4">
            <MensajeOk>{resultado.texto}</MensajeOk>
            {resultado.nota ? <p className="text-small t-muted">{resultado.nota}</p> : null}
          </div>
        ) : null}
      </div>
      {resultado?.tipo === "error" ? (
        <div className="mb-4">
          <Aviso
            tipo="error"
            role="alert"
            accion={
              resultado.aInvitaciones ? (
                <Link className="btn btn--borde" href="/admin/invitaciones">
                  Ir a Invitaciones
                </Link>
              ) : null
            }
          >
            {resultado.texto}
          </Aviso>
        </div>
      ) : null}

      {load.status === "loading" ? (
        <Cargando texto="Cargando pedidos…" />
      ) : load.status === "error" ? (
        <Aviso
          tipo="error"
          role="alert"
          titulo="No pudimos cargar los pedidos."
          accion={
            <button type="button" className="btn btn--borde" onClick={() => reload()}>
              <Icono icon={RotateCw} />
              Reintentar
            </button>
          }
        />
      ) : load.data.items.length === 0 ? (
        <div className="tarjeta">
          <Estado icon={Inbox} titulo={filtro.vacio}>
            {filtro.bajada}
          </Estado>
        </div>
      ) : (
        <ul className="tarjeta tarjeta--lista lista-filas" aria-label={`Pedidos ${filtro.label.toLowerCase()}`}>
          {load.data.items.map((pedido) => (
            <FilaPedido
              key={pedido.id}
              pedido={pedido}
              onInvitar={() => {
                setResultado(null);
                setAccion({ kind: "invitar", pedido });
              }}
              onDescartar={() => {
                setResultado(null);
                setAccion({ kind: "descartar", pedido });
              }}
            />
          ))}
        </ul>
      )}

      {accion?.kind === "invitar" ? (
        <InvitarPedido
          pedido={accion.pedido}
          onCerrar={() => setAccion(null)}
          onTerminado={(r) => {
            setAccion(null);
            setResultado(r);
            reload(true);
          }}
        />
      ) : null}
      {accion?.kind === "descartar" ? (
        <DescartarPedido
          pedido={accion.pedido}
          onCerrar={() => setAccion(null)}
          onTerminado={(r) => {
            setAccion(null);
            setResultado(r);
            reload(true);
          }}
        />
      ) : null}
    </>
  );
}

function FilaPedido({ pedido, onInvitar, onDescartar }: { pedido: AccessRequestDto; onInvitar: () => void; onDescartar: () => void }) {
  return (
    <li className="fila-admin">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-medium wrap-anywhere">{pedido.name}</p>
        <p className="text-small break-all">{pedido.email}</p>
        {pedido.hasAccount ? (
          <div className="mt-1">
            <YaTieneCuenta />
          </div>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="wrap-anywhere">{pedido.businessName}</p>
        <p className="fila-admin__dato">
          {CATEGORY_LABELS[pedido.category]} · <Fecha iso={pedido.createdAt} />
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="fila-admin__dato">
          <span className="sr-only">Estado: </span>
          {ESTADO_PEDIDO[pedido.status]}
          {pedido.resolvedAt ? (
            <>
              {" "}
              el <Fecha iso={pedido.resolvedAt} />
            </>
          ) : null}
        </p>
        {pedido.status === "invitado" && pedido.invitation ? (
          <div>
            <EstadoInvitacion status={pedido.invitation.status} sendStatus={pedido.invitation.sendStatus} />
          </div>
        ) : null}
        {pedido.status === "descartado" && pedido.discardReason ? (
          <p className="text-small fila-admin__motivo">
            <span className="t-muted">Motivo: </span>
            {pedido.discardReason}
          </p>
        ) : null}
        {pedido.status === "nuevo" ? (
          <div className="fila-admin__acciones">
            <button type="button" className="btn btn--tinta" onClick={onInvitar}>
              Invitar
              <span className="sr-only"> a {pedido.name}</span>
            </button>
            <button type="button" className="btn btn--borde" onClick={onDescartar}>
              Descartar
              <span className="sr-only"> el pedido de {pedido.name}</span>
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function DatosPedido({ pedido }: { pedido: AccessRequestDto }) {
  return (
    <dl className="vista-previa grid gap-2 text-small">
      <div>
        <dt className="t-muted">Nombre</dt>
        <dd className="font-medium wrap-anywhere">{pedido.name}</dd>
      </div>
      <div>
        <dt className="t-muted">Email</dt>
        <dd className="font-medium break-all">{pedido.email}</dd>
      </div>
      <div>
        <dt className="t-muted">Negocio</dt>
        <dd className="wrap-anywhere">
          {pedido.businessName} · {CATEGORY_LABELS[pedido.category]}
        </dd>
      </div>
    </dl>
  );
}

function InvitarPedido({
  pedido,
  onCerrar,
  onTerminado,
}: {
  pedido: AccessRequestDto;
  onCerrar: () => void;
  onTerminado: (r: Resultado) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function invitar() {
    setPending(true);
    setError(null);
    try {
      const sent = await adminPost<SentInvitationDto>(`/api/v1/admin/access-requests/${encodeURIComponent(pedido.id)}/invite`);
      onTerminado({ tipo: "ok", texto: `Invitación enviada a ${sent.email}.`, nota: sent.hasAccount ? HAS_ACCOUNT_NOTE : undefined });
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.code === "EMAIL_FAILED") {
        return onTerminado({ tipo: "error", texto: invitationErrorMessage(failure), aInvitaciones: true });
      }
      if (failure instanceof ApiError && failure.code === "ALREADY_RESOLVED") {
        return onTerminado({ tipo: "error", texto: invitationErrorMessage(failure) });
      }
      setError(invitationErrorMessage(failure));
    }
  }

  return (
    <Dialogo titulo="Invitar a BENi" onCerrar={onCerrar}>
      <DatosPedido pedido={pedido} />
      <p>{INVITE_NOTE}</p>
      {error ? (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      ) : null}
      <div className="dialogo__acciones">
        <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
          Volver
        </button>
        <button type="button" className="btn btn--tinta" onClick={invitar} disabled={pending} aria-busy={pending || undefined}>
          {pending ? "Enviando…" : "Enviar invitación"}
        </button>
      </div>
    </Dialogo>
  );
}

function DescartarPedido({
  pedido,
  onCerrar,
  onTerminado,
}: {
  pedido: AccessRequestDto;
  onCerrar: () => void;
  onTerminado: (r: Resultado) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const result = check(reasonSchema, { reason }, { reason: "Escribí el motivo, de 5 a 1000 caracteres." });
    if (!result.ok) return setError(result.fields.reason ?? "Escribí el motivo, de 5 a 1000 caracteres.");
    setError(null);
    setPending(true);
    try {
      await adminPost(`/api/v1/admin/access-requests/${encodeURIComponent(pedido.id)}/discard`, result.data);
      onTerminado({ tipo: "ok", texto: `Descartaste el pedido de ${pedido.email}.` });
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.code === "ALREADY_RESOLVED") {
        return onTerminado({ tipo: "error", texto: invitationErrorMessage(failure) });
      }
      if (failure instanceof ApiError && failure.fields.reason) return setError(failure.fields.reason);
      setGeneral(invitationErrorMessage(failure));
    }
  }

  return (
    <Dialogo titulo="Descartar el pedido" onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <DatosPedido pedido={pedido} />
        <p>No le avisamos nada.</p>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Motivo" error={error} help="De 5 a 1000 caracteres.">
          {(f) => (
            <textarea {...f} className="control" name="reason" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} required />
          )}
        </Campo>
        <div className="dialogo__acciones">
          <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
            Volver
          </button>
          <BotonEnvio pendiente={pending} textoPendiente="Descartando…" className="btn btn--peligro">
            Descartar pedido
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}
