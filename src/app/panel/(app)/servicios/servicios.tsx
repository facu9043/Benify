"use client";

import { ClipboardList, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { ProfessionalDto } from "@/contracts/professionals";
import type { ServiceDto } from "@/contracts/services";
import { api, generalMessage } from "@/ui/api";
import { Aviso, Cargando, ErrorCarga, Estado, Icono, MensajeOk } from "@/ui/components";
import { formatDuration, formatPrice } from "@/ui/format";
import { useResource } from "@/ui/use-resource";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";

export function Servicios() {
  const { readOnly } = usePanel();
  const services = useResource<ServiceDto[]>("/api/v1/panel/services");
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pausado = useSearchParams().get("pausado") === "1";

  async function toggle(service: ServiceDto) {
    setBusy(service.id);
    setError(null);
    try {
      const updated = await api.patch<ServiceDto>(`/api/v1/panel/services/${service.id}`, { active: !service.active });
      services.setData((list) => list.map((s) => (s.id === updated.id ? updated : s)));
    } catch (e) {
      setError(generalMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const nuevo = readOnly ? null : (
    <Link className="btn btn--tinta" href="/panel/servicios/nuevo">
      <Icono icon={Plus} />
      Nuevo servicio
    </Link>
  );

  return (
    <>
      <Encabezado titulo="Servicios" bajada="Lo que ves acá es lo que tus clientes pueden reservar." acciones={nuevo} />
      {pausado ? (
        <div className="mb-4">
          <MensajeOk>Ese servicio ya tenía turnos, así que lo pausamos en lugar de borrarlo.</MensajeOk>
        </div>
      ) : null}
      {error ? (
        <div className="mb-4">
          <Aviso tipo="error" role="alert">
            {error}
          </Aviso>
        </div>
      ) : null}
      {services.status === "loading" || pros.status === "loading" ? (
        <Cargando texto="Cargando servicios…" />
      ) : services.status === "error" || pros.status === "error" ? (
        <ErrorCarga
          mensaje={services.error ?? pros.error ?? ""}
          onRetry={() => {
            services.reload();
            pros.reload();
          }}
        />
      ) : services.data.length === 0 ? (
        <div className="tarjeta">
          <Estado icon={ClipboardList} titulo="Todavía no cargaste servicios" acciones={nuevo}>
            Cargá lo que hacés, cuánto dura y cuánto sale. Sin servicios, tu página no puede tomar turnos.
          </Estado>
        </div>
      ) : (
        <ul className="tarjeta tarjeta--lista lista-filas">
          {services.data.map((service) => {
            const names = pros.data.filter((p) => p.active && service.professionalIds.includes(p.id)).map((p) => p.displayName);
            return (
              <li key={service.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-[1_1_220px]">
                  <p className="flex flex-wrap items-center gap-2 text-body-lg font-medium">
                    <span className={service.active ? undefined : "t-muted"}>{service.name}</span>
                    {service.active ? null : <span className="badge badge--borde">Pausado</span>}
                  </p>
                  <p className="text-small mt-0.5 flex flex-wrap gap-x-2.5 gap-y-1">
                    <span className="num">
                      {formatDuration(service.durationMin)} · {formatPrice(service.priceCents)}
                    </span>
                    {names.length > 0 ? (
                      <span className="t-muted">{names.join(", ")}</span>
                    ) : (
                      <span className="badge badge--alerta">
                        <Icono icon={TriangleAlert} />
                        Sin profesional: no se puede reservar
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="interruptor">
                    <input
                      type="checkbox"
                      checked={service.active}
                      disabled={readOnly || busy === service.id}
                      onChange={() => toggle(service)}
                      aria-label={`${service.name}: visible en tu página`}
                    />
                    <span className="text-small solo-escritorio" aria-hidden="true">
                      {service.active ? "Visible" : "Oculto"}
                    </span>
                  </label>
                  <Link className="btn btn--borde" href={`/panel/servicios/${service.id}`} aria-label={`${readOnly ? "Ver" : "Editar"} ${service.name}`}>
                    {readOnly ? "Ver" : "Editar"}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
