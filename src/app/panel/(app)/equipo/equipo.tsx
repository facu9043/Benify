"use client";

import { ChevronRight, KeyRound, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createProfessionalSchema, type ProfessionalDto } from "@/contracts/professionals";
import { api, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Estado, Formulario, Icono } from "@/ui/components";
import { useResource } from "@/ui/use-resource";
import { check, serverFields } from "@/ui/validate";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";
import { AvatarProfesional } from "./avatar-profesional";

export function Equipo() {
  const { readOnly } = usePanel();
  const router = useRouter();
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const result = check(createProfessionalSchema, { displayName: name }, { displayName: "Escribí el nombre, de 1 a 60 caracteres." });
    if (!result.ok) return setError(result.fields.displayName ?? "Revisá el nombre.");
    setError(null);
    setPending(true);
    try {
      const created = await api.post<ProfessionalDto>("/api/v1/panel/professionals", result.data);
      router.push(`/panel/equipo/${created.id}?nuevo=1`);
    } catch (e) {
      setPending(false);
      const fields = serverFields(e);
      if (fields.displayName) setError(fields.displayName);
      else setGeneral(generalMessage(e));
    }
  }

  return (
    <>
      <Encabezado titulo="Equipo" bajada="Quiénes atienden. Cada profesional tiene sus servicios, su horario y, si querés, su propia cuenta." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0">
          {pros.status === "loading" ? (
            <Cargando texto="Cargando el equipo…" />
          ) : pros.status === "error" ? (
            <ErrorCarga mensaje={pros.error} onRetry={pros.reload} />
          ) : pros.data.length === 0 ? (
            <div className="tarjeta">
              <Estado icon={Users} titulo="Todavía no hay nadie en el equipo">
                Sumá a quienes atienden para poder asignarles servicios y horarios.
              </Estado>
            </div>
          ) : (
            <ul className="tarjeta tarjeta--lista lista-filas">
              {[...pros.data]
                .sort((a, b) => Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder)
                .map((pro) => (
                  <li key={pro.id}>
                    <Link href={`/panel/equipo/${pro.id}`} className="flex min-h-[72px] items-center gap-3 px-5 py-3 hover:bg-surface-alt">
                      <AvatarProfesional pro={pro} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <b className={`text-body-lg font-medium ${pro.active ? "" : "t-muted"}`}>{pro.displayName}</b>
                          {pro.active ? null : <span className="badge badge--borde">Inactivo</span>}
                          {pro.hasLogin ? (
                            <span className="badge badge--suave">
                              <Icono icon={KeyRound} />
                              Tiene cuenta
                            </span>
                          ) : null}
                        </span>
                        <span className="text-small t-muted">
                          {pro.serviceIds.length === 0
                            ? "Sin servicios asignados"
                            : pro.serviceIds.length === 1
                              ? "Hace 1 servicio"
                              : `Hace ${pro.serviceIds.length} servicios`}
                        </span>
                      </span>
                      <Icono icon={ChevronRight} className="t-muted" />
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </div>
        {readOnly ? null : (
          <section aria-labelledby="sumar" className="tarjeta">
            <h2 id="sumar" className="text-subheading font-semibold">
              Sumar a alguien
            </h2>
            <Formulario className="mt-4 flex flex-col gap-4" onSubmit={add}>
              {general ? (
                <Aviso tipo="error" role="alert">
                  {general}
                </Aviso>
              ) : null}
              <Campo label="Nombre que ven tus clientes" error={error} help="Por ejemplo: Caro o Juli M.">
                {(f) => <input {...f} className="control" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required />}
              </Campo>
              <BotonEnvio pendiente={pending} textoPendiente="Sumando…" className="btn btn--tinta self-start">
                <Icono icon={UserPlus} />
                Sumar al equipo
              </BotonEnvio>
            </Formulario>
          </section>
        )}
      </div>
    </>
  );
}
