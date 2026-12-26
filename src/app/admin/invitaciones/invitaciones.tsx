"use client";

import { MailPlus, RotateCw, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { PendingInvitationDto, PendingInvitationListDto, SentInvitationDto } from "@/contracts/owners";
import { inviteOwnerSchema, reasonSchema } from "@/contracts/owners";
import { ApiError } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, Estado, Formulario, Icono, MensajeOk } from "@/ui/components";
import { check, type Fields } from "@/ui/validate";
import {
  adminPost,
  Dialogo,
  EstadoInvitacion,
  Fecha,
  HAS_ACCOUNT_NOTE,
  INVITE_NOTE,
  invitationErrorMessage,
  RESEND_LIMIT_MESSAGE,
  useAdminGet,
  YaTieneCuenta,
} from "../_componentes/admin-ui";

type Accion = { kind: "invitar" } | { kind: "cancelar"; invitacion: PendingInvitationDto } | null;
type Resultado = { tipo: "ok"; texto: string; nota?: string } | { tipo: "error"; texto: string } | null;

/** HU-INV-06 y 07: invitar directo por email; pendientes y vencidas, con reenviar y cancelar. */
export function Invitaciones() {
  const { load, reload } = useAdminGet<PendingInvitationListDto>("/api/v1/admin/owner-invitations?status=pendiente");
  const [accion, setAccion] = useState<Accion>(null);
  const [resultado, setResultado] = useState<Resultado>(null);
  const [reenviando, setReenviando] = useState<string | null>(null);

  async function reenviar(invitacion: PendingInvitationDto) {
    setReenviando(invitacion.id);
    setResultado(null);
    try {
      const sent = await adminPost<SentInvitationDto>(`/api/v1/admin/owner-invitations/${encodeURIComponent(invitacion.id)}/resend`);
      setResultado({ tipo: "ok", texto: `Invitación enviada a ${sent.email}.`, nota: "El link anterior ya no sirve." });
      reload(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 429) setResultado({ tipo: "error", texto: RESEND_LIMIT_MESSAGE });
      else setResultado({ tipo: "error", texto: invitationErrorMessage(failure) });
      if (failure instanceof ApiError && (failure.code === "NOT_PENDING" || failure.code === "EMAIL_FAILED")) reload(true);
    } finally {
      setReenviando(null);
    }
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-heading-sm">Invitaciones</h1>
          <p className="t-muted mt-1">Invitá a un dueño por email o reenviá las que todavía no aceptaron.</p>
        </div>
        <button
          type="button"
          className="btn btn--tinta"
          onClick={() => {
            setResultado(null);
            setAccion({ kind: "invitar" });
          }}
        >
          <Icono icon={MailPlus} />
          Invitar por email
        </button>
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
          <Aviso tipo="error" role="alert">
            {resultado.texto}
          </Aviso>
        </div>
      ) : null}

      <h2 className="text-subheading mb-3 font-semibold">Invitaciones pendientes</h2>
      {load.status === "loading" ? (
        <Cargando texto="Cargando invitaciones…" />
      ) : load.status === "error" ? (
        <Aviso
          tipo="error"
          role="alert"
          titulo="No pudimos cargar las invitaciones."
          accion={
            <button type="button" className="btn btn--borde" onClick={() => reload()}>
              <Icono icon={RotateCw} />
              Reintentar
            </button>
          }
        />
      ) : load.data.items.length === 0 ? (
        <div className="tarjeta">
          <Estado icon={Send} titulo="No hay invitaciones pendientes." />
        </div>
      ) : (
        <ul className="tarjeta tarjeta--lista lista-filas" aria-label="Invitaciones pendientes">
          {load.data.items.map((invitacion) => (
            <li key={invitacion.id} className="fila-admin">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-medium break-all">{invitacion.email}</p>
                {invitacion.name ? <p className="text-small wrap-anywhere">{invitacion.name}</p> : null}
                {invitacion.hasAccount ? (
                  <div className="mt-1">
                    <YaTieneCuenta />
                  </div>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="fila-admin__dato">
                  Último envío: <Fecha iso={invitacion.lastSentAt} />
                </p>
                {invitacion.status === "pendiente" ? (
                  <p className="fila-admin__dato">
                    Vence: <Fecha iso={invitacion.expiresAt} />
                  </p>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <div>
                  <EstadoInvitacion status={invitacion.status} sendStatus={invitacion.sendStatus} />
                </div>
                <div className="fila-admin__acciones">
                  <button
                    type="button"
                    className="btn btn--tinta"
                    disabled={reenviando !== null}
                    aria-busy={reenviando === invitacion.id || undefined}
                    onClick={() => void reenviar(invitacion)}
                  >
                    {reenviando === invitacion.id ? "Reenviando…" : "Reenviar"}
                    <span className="sr-only"> a {invitacion.email}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--borde"
                    disabled={reenviando !== null}
                    onClick={() => {
                      setResultado(null);
                      setAccion({ kind: "cancelar", invitacion });
                    }}
                  >
                    Cancelar
                    <span className="sr-only"> la invitación a {invitacion.email}</span>
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {accion?.kind === "invitar" ? (
        <InvitarPorEmail
          onCerrar={() => setAccion(null)}
          onTerminado={(r) => {
            setAccion(null);
            setResultado(r);
            reload(true);
          }}
        />
      ) : null}
      {accion?.kind === "cancelar" ? (
        <CancelarInvitacion
          invitacion={accion.invitacion}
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

function InvitarPorEmail({ onCerrar, onTerminado }: { onCerrar: () => void; onTerminado: (r: Resultado) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const input = name.trim() ? { email, name } : { email };
    const result = check(inviteOwnerSchema, input, { email: "Ingresá un email válido.", name: "Escribí hasta 80 caracteres." });
    if (!result.ok) return setFields(result.fields);
    setFields({});
    setPending(true);
    try {
      const sent = await adminPost<SentInvitationDto>("/api/v1/admin/owner-invitations", result.data);
      onTerminado({ tipo: "ok", texto: `Invitación enviada a ${sent.email}.`, nota: sent.hasAccount ? HAS_ACCOUNT_NOTE : undefined });
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.code === "EMAIL_FAILED") {
        return onTerminado({ tipo: "error", texto: invitationErrorMessage(failure) });
      }
      if (failure instanceof ApiError && failure.code === "VALIDATION_ERROR" && Object.keys(failure.fields).length > 0) {
        return setFields(failure.fields.email ? { ...failure.fields, email: "Ingresá un email válido." } : failure.fields);
      }
      setGeneral(invitationErrorMessage(failure));
    }
  }

  return (
    <Dialogo titulo="Invitar por email" onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <p>{INVITE_NOTE}</p>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Email" error={fields.email}>
          {(f) => (
            <input
              {...f}
              className="control"
              type="email"
              name="email"
              autoComplete="off"
              inputMode="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          )}
        </Campo>
        <Campo label="Nombre" optional error={fields.name} help="Lo usamos para saludarlo en el email.">
          {(f) => <input {...f} className="control" name="name" autoComplete="off" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
        </Campo>
        <div className="dialogo__acciones">
          <button type="button" className="btn btn--borde" onClick={onCerrar} disabled={pending}>
            Volver
          </button>
          <BotonEnvio pendiente={pending} textoPendiente="Enviando…" className="btn btn--tinta">
            Enviar invitación
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}

function CancelarInvitacion({
  invitacion,
  onCerrar,
  onTerminado,
}: {
  invitacion: PendingInvitationDto;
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
      await adminPost(`/api/v1/admin/owner-invitations/${encodeURIComponent(invitacion.id)}/cancel`, result.data);
      onTerminado({ tipo: "ok", texto: `Cancelaste la invitación a ${invitacion.email}. Su link ya no sirve.` });
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && failure.code === "NOT_PENDING") {
        return onTerminado({ tipo: "error", texto: invitationErrorMessage(failure) });
      }
      if (failure instanceof ApiError && failure.fields.reason) return setError(failure.fields.reason);
      setGeneral(invitationErrorMessage(failure));
    }
  }

  return (
    <Dialogo titulo="Cancelar la invitación" onCerrar={onCerrar}>
      <Formulario className="flex flex-col gap-4" onSubmit={onSubmit}>
        <p>
          La invitación a <b className="font-medium break-all">{invitacion.email}</b> deja de funcionar en este momento. No
          le avisamos nada.
        </p>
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
          <BotonEnvio pendiente={pending} textoPendiente="Cancelando…" className="btn btn--peligro">
            Cancelar invitación
          </BotonEnvio>
        </div>
      </Formulario>
    </Dialogo>
  );
}
