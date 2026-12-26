"use client";

import { ArrowLeft, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { ProfessionalDto } from "@/contracts/professionals";
import { createServiceSchema, updateServiceSchema, type ServiceDto } from "@/contracts/services";
import { api, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Icono, MensajeError } from "@/ui/components";
import { formatPrice, parsePriceInput, priceInputValue } from "@/ui/format";
import { useResource } from "@/ui/use-resource";
import { check, serverFields, type Fields } from "@/ui/validate";
import { usePanel } from "../../_componentes/panel-context";

const FRIENDLY: Fields = {
  name: "Escribí el nombre del servicio, de 2 a 80 caracteres.",
  description: "La descripción puede tener hasta 300 caracteres.",
  durationMin: "La duración va de 5 a 480 minutos, de 5 en 5.",
  priceCents: "Escribí el precio en pesos, por ejemplo 16.000. Con 0 se muestra “Consultar”.",
};

export function ServicioEditor({ editar = false }: { editar?: boolean }) {
  const params = useParams<{ id?: string }>();
  const services = useResource<ServiceDto[]>(editar ? "/api/v1/panel/services" : null);
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");

  const volver = (
    <Link className="enlace inline-flex min-h-[44px] items-center gap-1.5 no-underline" href="/panel/servicios">
      <Icono icon={ArrowLeft} small />
      Servicios
    </Link>
  );

  if (pros.status === "loading" || (editar && services.status === "loading")) return <Cargando texto="Cargando el servicio…" />;
  if (pros.status === "error" || (editar && services.status === "error")) {
    return <ErrorCarga mensaje={pros.error ?? services.error ?? ""} onRetry={() => window.location.reload()} />;
  }
  const service = editar ? services.data?.find((s) => s.id === params.id) : undefined;
  if (editar && !service) {
    return (
      <>
        {volver}
        <Aviso tipo="error" role="alert" titulo="No encontramos este servicio">
          Puede que lo hayan borrado. Volvé a la lista de servicios.
        </Aviso>
      </>
    );
  }
  return <Formulario key={service?.id ?? "nuevo"} service={service} professionals={pros.data!} volver={volver} />;
}

function Formulario({ service, professionals, volver }: { service?: ServiceDto; professionals: ProfessionalDto[]; volver: ReactNode }) {
  const router = useRouter();
  const { readOnly } = usePanel();
  const [name, setName] = useState(service?.name ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [duration, setDuration] = useState(service ? String(service.durationMin) : "");
  const [price, setPrice] = useState(service ? priceInputValue(service.priceCents) : "");
  const [active, setActive] = useState(service?.active ?? true);
  const [proIds, setProIds] = useState<string[]>(service?.professionalIds ?? professionals.filter((p) => p.active).map((p) => p.id));
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const cents = parsePriceInput(price);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const durationMin = duration.trim() === "" ? Number.NaN : Number(duration);
    const input = {
      name,
      description: description.trim() || null,
      durationMin,
      priceCents: cents ?? Number.NaN,
      active,
      professionalIds: proIds,
    };
    const result = check(service ? updateServiceSchema : createServiceSchema, input, FRIENDLY);
    if (!result.ok) {
      const problems = { ...result.fields };
      if (cents === null) problems.priceCents = FRIENDLY.priceCents!;
      if (Number.isNaN(durationMin)) problems.durationMin = FRIENDLY.durationMin!;
      setFields(problems);
      return;
    }
    setFields({});
    setPending(true);
    try {
      if (service) await api.patch<ServiceDto>(`/api/v1/panel/services/${service.id}`, input);
      else await api.post<ServiceDto>("/api/v1/panel/services", input);
      router.push("/panel/servicios");
    } catch (error) {
      setPending(false);
      const server = serverFields(error, FRIENDLY);
      if (Object.keys(server).length > 0) setFields(server);
      else setGeneral(generalMessage(error));
    }
  }

  async function remove() {
    if (!service) return;
    setDeleting(true);
    setGeneral(null);
    try {
      const result = await api.del<{ deactivated: true } | null>(`/api/v1/panel/services/${service.id}`);
      router.push(result?.deactivated ? "/panel/servicios?pausado=1" : "/panel/servicios");
    } catch (error) {
      setDeleting(false);
      setGeneral(generalMessage(error));
    }
  }

  const sinProfesional = proIds.filter((id) => professionals.some((p) => p.id === id && p.active)).length === 0;

  return (
    <>
      {volver}
      <h1 className="text-heading-sm mt-1 mb-6">{service ? service.name : "Nuevo servicio"}</h1>
      <form className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start" onSubmit={onSubmit} noValidate>
        <fieldset disabled={readOnly || pending} className="tarjeta flex min-w-0 flex-col gap-5">
          <legend className="sr-only">Datos del servicio</legend>
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          <Campo label="Nombre" error={fields.name}>
            {(f) => <input {...f} className="control" name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />}
          </Campo>
          <div className="grid gap-5 sm:grid-cols-2">
            <Campo label="Duración" error={fields.durationMin} help="En minutos, de 5 en 5. Por ejemplo 45.">
              {(f) => (
                <div className="flex items-center gap-2">
                  <input
                    {...f}
                    className="control num"
                    type="number"
                    inputMode="numeric"
                    name="durationMin"
                    min={5}
                    max={480}
                    step={5}
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    required
                  />
                  <span className="t-muted" aria-hidden="true">
                    min
                  </span>
                </div>
              )}
            </Campo>
            <Campo
              label="Precio"
              error={fields.priceCents}
              help={cents !== null ? <>Se ve así: <span className="num">{formatPrice(cents)}</span></> : "En pesos. Con 0 se muestra “Consultar”."}
            >
              {(f) => (
                <div className="flex items-center gap-2">
                  <span className="t-muted" aria-hidden="true">
                    $
                  </span>
                  <input {...f} className="control num" inputMode="decimal" name="price" value={price} onChange={(e) => setPrice(e.target.value)} required />
                </div>
              )}
            </Campo>
          </div>
          <Campo label="Descripción" optional error={fields.description} help={`${description.length}/300`}>
            {(f) => <textarea {...f} className="control" name="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />}
          </Campo>
          <label className="interruptor self-start">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>{active ? "Visible en tu página" : "Pausado: no se puede reservar"}</span>
          </label>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-4">
          <fieldset disabled={readOnly || pending} className="tarjeta grupo-campos" aria-describedby={fields.professionalIds ? "pros-error" : undefined}>
            <legend className="float-left mb-1 w-full text-body-lg font-semibold">¿Quiénes lo hacen?</legend>
            {professionals.length === 0 ? (
              <p className="t-muted clear-both">
                Todavía no hay profesionales.{" "}
                <Link className="enlace" href="/panel/equipo">
                  Cargá tu equipo
                </Link>
                .
              </p>
            ) : (
              <ul className="clear-both">
                {professionals.map((p) => (
                  <li key={p.id}>
                    <label className="casilla">
                      <input
                        type="checkbox"
                        checked={proIds.includes(p.id)}
                        onChange={(e) => setProIds((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id)))}
                      />
                      <span>
                        {p.displayName}
                        {p.active ? null : <span className="t-muted"> · inactivo</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {fields.professionalIds ? <MensajeError id="pros-error">{fields.professionalIds}</MensajeError> : null}
            {sinProfesional ? (
              <p className="text-small mt-2 flex gap-1.5">
                <Icono icon={TriangleAlert} small className="mt-0.5" />
                Sin nadie que lo haga, no se puede reservar.
              </p>
            ) : null}
          </fieldset>
          {readOnly ? null : (
            <BotonEnvio pendiente={pending} className="btn btn--tinta btn--grande">
              {service ? "Guardar cambios" : "Crear servicio"}
            </BotonEnvio>
          )}
        </div>
      </form>

      {service && !readOnly ? (
        <section aria-labelledby="borrar" className="tarjeta mt-8 max-w-xl">
          <h2 id="borrar" className="text-body-lg font-semibold">
            Borrar servicio
          </h2>
          <p className="t-muted mt-1">Si ya tiene turnos, lo pausamos en lugar de borrarlo para no perder el historial.</p>
          {confirmDelete ? (
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Confirmar borrado">
              <button type="button" className="btn btn--peligro" onClick={remove} disabled={deleting} aria-busy={deleting || undefined}>
                {deleting ? "Borrando…" : `Sí, borrar ${service.name}`}
              </button>
              <button type="button" className="btn btn--sec" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                No, dejarlo
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn--texto-peligro mt-4" onClick={() => setConfirmDelete(true)}>
              <Icono icon={Trash2} />
              Borrar servicio
            </button>
          )}
        </section>
      ) : null}
    </>
  );
}
