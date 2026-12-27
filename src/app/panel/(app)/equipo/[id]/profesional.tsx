"use client";

import { ArrowLeft, Clock, KeyRound, Send } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { inviteSchema, updateProfessionalSchema, type ProfessionalDto } from "@/contracts/professionals";
import type { ServiceDto } from "@/contracts/services";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Formulario, Icono, MensajeOk } from "@/ui/components";
import { formatDay } from "@/ui/format";
import { ImageUpload } from "@/ui/image-upload";
import { useResource } from "@/ui/use-resource";
import { check, serverFields } from "@/ui/validate";
import { usePanel } from "../../../_componentes/panel-context";
import { AvatarProfesional } from "../avatar-profesional";

export function Profesional() {
  const { id } = useParams<{ id: string }>();
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");
  const services = useResource<ServiceDto[]>("/api/v1/panel/services");
  const nuevo = useSearchParams().get("nuevo") === "1";

  const volver = (
    <Link className="enlace inline-flex min-h-[44px] items-center gap-1.5 no-underline" href="/panel/equipo">
      <Icono icon={ArrowLeft} small />
      Equipo
    </Link>
  );

  if (pros.status === "loading" || services.status === "loading") return <Cargando texto="Cargando…" />;
  if (pros.status === "error" || services.status === "error") {
    return (
      <ErrorCarga
        mensaje={pros.error ?? services.error ?? ""}
        onRetry={() => {
          pros.reload();
          services.reload();
        }}
      />
    );
  }
  const pro = pros.data.find((p) => p.id === id);
  if (!pro) {
    return (
      <>
        {volver}
        <Aviso tipo="error" role="alert" titulo="No encontramos a esta persona">
          Volvé a la lista del equipo.
        </Aviso>
      </>
    );
  }
  const update = (next: ProfessionalDto) => pros.setData((list) => list.map((p) => (p.id === next.id ? next : p)));

  return (
    <>
      {volver}
      <div className="mt-1 mb-6 flex flex-wrap items-center gap-4">
        <AvatarProfesional pro={pro} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="text-heading-sm">{pro.displayName}</h1>
          <p className="t-muted">{pro.active ? "Aparece en tu página" : "Inactivo: no aparece en tu página"}</p>
        </div>
        <Link className="btn btn--borde" href={`/panel/horarios?p=${pro.id}`}>
          <Icono icon={Clock} />
          Ver su horario
        </Link>
      </div>
      {nuevo ? (
        <div className="mb-5">
          <MensajeOk>Sumamos a {pro.displayName}. Elegí qué servicios hace y cargá su horario.</MensajeOk>
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Datos pro={pro} onSaved={update} />
          <Servicios pro={pro} services={services.data} onSaved={update} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="foto" className="tarjeta">
            <h2 id="foto" className="text-subheading mb-3 font-semibold">
              Foto <span className="opcional text-body">(opcional)</span>
            </h2>
            <FotoProfesional pro={pro} onChange={(photoUrl) => update({ ...pro, photoUrl })} />
          </section>
          <Cuenta pro={pro} />
        </div>
      </div>
    </>
  );
}

function FotoProfesional({ pro, onChange }: { pro: ProfessionalDto; onChange: (url: string | null) => void }) {
  const { readOnly } = usePanel();
  return (
    <ImageUpload
      endpoint={`/api/v1/panel/professionals/${pro.id}/photo`}
      url={pro.photoUrl}
      onChange={onChange}
      label="foto"
      help="JPG, PNG o WebP de hasta 2 MB. Se muestra en círculo. Sin foto, va la inicial."
      disabled={readOnly}
      preview={(url) => <AvatarProfesional pro={{ ...pro, photoUrl: url }} size={64} />}
    />
  );
}

function Datos({ pro, onSaved }: { pro: ProfessionalDto; onSaved: (p: ProfessionalDto) => void }) {
  const { readOnly } = usePanel();
  const [name, setName] = useState(pro.displayName);
  const [active, setActive] = useState(pro.active);
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setOk(false);
    setGeneral(null);
    const result = check(updateProfessionalSchema, { displayName: name, active }, { displayName: "Escribí el nombre, de 1 a 60 caracteres." });
    if (!result.ok) return setError(result.fields.displayName ?? "Revisá el nombre.");
    setError(null);
    setPending(true);
    try {
      onSaved(await api.patch<ProfessionalDto>(`/api/v1/panel/professionals/${pro.id}`, result.data));
      setOk(true);
    } catch (e) {
      const fields = serverFields(e);
      if (fields.displayName) setError(fields.displayName);
      else setGeneral(generalMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="datos" className="tarjeta">
      <h2 id="datos" className="text-subheading font-semibold">
        Datos
      </h2>
      <Formulario className="mt-4 flex flex-col gap-4" onSubmit={onSubmit}>
        <fieldset disabled={readOnly || pending} className="flex min-w-0 flex-col gap-4">
          <legend className="sr-only">Datos de {pro.displayName}</legend>
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          <Campo label="Nombre que ven tus clientes" error={error}>
            {(f) => <input {...f} className="control" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required />}
          </Campo>
          <label className="interruptor self-start">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>{active ? "Activo: se puede reservar con esta persona" : "Inactivo: no se puede reservar"}</span>
          </label>
          {ok ? <MensajeOk>Guardamos los cambios.</MensajeOk> : null}
          {readOnly ? null : (
            <BotonEnvio pendiente={pending} className="btn btn--tinta self-start">
              Guardar
            </BotonEnvio>
          )}
        </fieldset>
      </Formulario>
    </section>
  );
}

function Servicios({ pro, services, onSaved }: { pro: ProfessionalDto; services: ServiceDto[]; onSaved: (p: ProfessionalDto) => void }) {
  const { readOnly } = usePanel();
  const [ids, setIds] = useState<string[]>(pro.serviceIds);
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setOk(false);
    setGeneral(null);
    setPending(true);
    try {
      onSaved(await api.put<ProfessionalDto>(`/api/v1/panel/professionals/${pro.id}/services`, { serviceIds: ids }));
      setOk(true);
    } catch (e) {
      setGeneral(generalMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="servicios" className="tarjeta">
      <Formulario onSubmit={onSubmit}>
        <fieldset disabled={readOnly || pending} className="grupo-campos">
          <legend id="servicios" className="text-subheading font-semibold">
            ¿Qué servicios hace?
          </legend>
          {services.length === 0 ? (
            <p className="t-muted mt-2">
              Todavía no cargaste servicios.{" "}
              <Link className="enlace" href="/panel/servicios/nuevo">
                Cargá el primero
              </Link>
              .
            </p>
          ) : (
            <ul className="mt-2">
              {services.map((s) => (
                <li key={s.id}>
                  <label className="casilla">
                    <input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((list) => (e.target.checked ? [...list, s.id] : list.filter((x) => x !== s.id)))} />
                    <span>
                      {s.name}
                      {s.active ? null : <span className="t-muted"> · pausado</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {general ? (
            <div className="mt-3">
              <Aviso tipo="error" role="alert">
                {general}
              </Aviso>
            </div>
          ) : null}
          {ok ? (
            <div className="mt-3">
              <MensajeOk>Guardamos sus servicios.</MensajeOk>
            </div>
          ) : null}
          {readOnly || services.length === 0 ? null : (
            <BotonEnvio pendiente={pending} className="btn btn--tinta mt-4">
              Guardar servicios
            </BotonEnvio>
          )}
        </fieldset>
      </Formulario>
    </section>
  );
}

function Cuenta({ pro }: { pro: ProfessionalDto }) {
  const { readOnly } = usePanel();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; expiresAt: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const result = check(inviteSchema, { email: email.trim() }, { email: "Escribí un email válido, por ejemplo nombre@gmail.com." });
    if (!result.ok) return setError(result.fields.email ?? "Revisá el email.");
    setError(null);
    setPending(true);
    try {
      setSent(await api.post<{ email: string; expiresAt: string }>(`/api/v1/panel/professionals/${pro.id}/invite`, result.data));
      setEmail("");
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_ERROR" && !e.fields.email && e.message) setGeneral(e.message);
      else if (serverFields(e).email) setError("Escribí un email válido, por ejemplo nombre@gmail.com.");
      else setGeneral(generalMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="cuenta" className="tarjeta">
      <h2 id="cuenta" className="text-subheading flex items-center gap-2 font-semibold">
        <Icono icon={KeyRound} />
        Cuenta propia
      </h2>
      {pro.hasLogin ? (
        <p className="t-muted mt-2">{pro.displayName} ya tiene su cuenta: ve su agenda y maneja su horario y sus días libres.</p>
      ) : (
        <>
          <p className="t-muted mt-2">
            Mandale una invitación por email para que vea su agenda y maneje su horario. No puede tocar precios, servicios ni tu página.
          </p>
          {readOnly ? null : (
            <Formulario className="mt-4 flex flex-col gap-4" onSubmit={onSubmit}>
              {general ? (
                <Aviso tipo="error" role="alert">
                  {general}
                </Aviso>
              ) : null}
              {sent ? (
                <MensajeOk>
                  Le mandamos la invitación a {sent.email}. Vence el {formatDay(new Date(sent.expiresAt))}.
                </MensajeOk>
              ) : null}
              <Campo label="Email" error={error}>
                {(f) => (
                  <input {...f} className="control" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
                )}
              </Campo>
              <BotonEnvio pendiente={pending} textoPendiente="Mandando…" className="btn btn--borde self-start">
                <Icono icon={Send} />
                Mandar invitación
              </BotonEnvio>
            </Formulario>
          )}
        </>
      )}
    </section>
  );
}
