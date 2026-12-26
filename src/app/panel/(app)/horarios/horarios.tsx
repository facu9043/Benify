"use client";

import { Plus, UserCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { ProfessionalDto, WeeklyScheduleInput } from "@/contracts/professionals";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, Cargando, ErrorCarga, Estado, Icono, MensajeError, MensajeOk } from "@/ui/components";
import { WEEK_ORDER, WEEKDAYS } from "@/ui/format";
import { fromDraft, serverProblems, suggestTramo, toDraft, validateDraft, type WeekDraft } from "@/ui/schedule-editor";
import { timeOptions } from "@/ui/time-options";
import { useResource } from "@/ui/use-resource";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";

export function Horarios() {
  const { isOwner } = usePanel();
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const titulo = isOwner ? "Horarios" : "Mi horario";
  const bajada = isOwner
    ? "Los días y horas en que atiende cada profesional. Podés cargar varios tramos por día, por ejemplo de 9 a 13 y de 15 a 20."
    : "Los días y horas en que atendés. Podés cargar varios tramos por día.";

  if (pros.status === "loading") {
    return (
      <>
        <Encabezado titulo={titulo} bajada={bajada} />
        <Cargando texto="Cargando horarios…" />
      </>
    );
  }
  if (pros.status === "error") {
    return (
      <>
        <Encabezado titulo={titulo} bajada={bajada} />
        <ErrorCarga mensaje={pros.error} onRetry={pros.reload} />
      </>
    );
  }
  const list = [...pros.data].sort((a, b) => Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder);
  if (list.length === 0) {
    return (
      <>
        <Encabezado titulo={titulo} bajada={bajada} />
        <div className="tarjeta">
          <Estado
            icon={UserCheck}
            titulo="Primero sumá a alguien al equipo"
            acciones={
              isOwner ? (
                <Link className="btn btn--tinta" href="/panel/equipo">
                  Ir a Equipo
                </Link>
              ) : null
            }
          >
            Cada profesional tiene su propio horario.
          </Estado>
        </div>
      </>
    );
  }
  const selected = list.find((p) => p.id === params.get("p")) ?? list[0]!;

  return (
    <>
      <Encabezado titulo={titulo} bajada={bajada} />
      {isOwner && list.length > 1 ? (
        <div className="chips-filtro mb-4" role="group" aria-label="Profesional">
          {list.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip-filtro"
              aria-pressed={p.id === selected.id}
              onClick={() => router.replace(`${pathname}?p=${p.id}`, { scroll: false })}
            >
              {p.displayName}
              {p.active ? null : <span className="t-muted font-normal"> · inactivo</span>}
            </button>
          ))}
        </div>
      ) : null}
      <Semana key={selected.id} professional={selected} propio={!isOwner} />
    </>
  );
}

function Semana({ professional, propio }: { professional: ProfessionalDto; propio: boolean }) {
  const { readOnly } = usePanel();
  const schedule = useResource<WeeklyScheduleInput>(`/api/v1/panel/professionals/${professional.id}/schedule`);
  if (schedule.status === "loading") return <Cargando texto="Cargando el horario…" />;
  if (schedule.status === "error") return <ErrorCarga mensaje={schedule.error} onRetry={schedule.reload} />;
  return <Editor professional={professional} initial={schedule.data} readOnly={readOnly} propio={propio} />;
}

function Editor({
  professional,
  initial,
  readOnly,
  propio,
}: {
  professional: ProfessionalDto;
  initial: WeeklyScheduleInput;
  readOnly: boolean;
  propio: boolean;
}) {
  const [saved, setSaved] = useState<WeekDraft>(() => toDraft(initial.weekly));
  const [draft, setDraft] = useState<WeekDraft>(() => toDraft(initial.weekly));
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);

  const dirty = useMemo(() => JSON.stringify(fromDraft(draft).weekly) !== JSON.stringify(fromDraft(saved).weekly), [draft, saved]);
  const nombre = propio ? "tu horario" : `el horario de ${professional.displayName}`;

  function update(day: number, change: (tramos: WeekDraft[number]) => WeekDraft[number]) {
    setOk(false);
    setDraft((week) => ({ ...week, [day]: change(week[day] ?? []) }));
  }

  async function save() {
    setGeneral(null);
    setOk(false);
    const local = validateDraft(draft);
    setProblems(local);
    if (Object.keys(local).length > 0) {
      setGeneral("Hay tramos para revisar. Están marcados en rojo.");
      return;
    }
    const { weekly, keys } = fromDraft(draft);
    setPending(true);
    try {
      const result = await api.put<WeeklyScheduleInput>(`/api/v1/panel/professionals/${professional.id}/schedule`, { weekly });
      const next = toDraft(result.weekly);
      setSaved(next);
      setDraft(next);
      setOk(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
        const mapped = serverProblems(error.fields, keys);
        setProblems(mapped);
        setGeneral(Object.keys(mapped).length > 0 ? "Hay tramos para revisar. Están marcados en rojo." : generalMessage(error));
      } else {
        setGeneral(generalMessage(error));
      }
    } finally {
      setPending(false);
    }
  }

  const disabled = readOnly || pending;

  return (
    <section aria-label={`Horario semanal de ${professional.displayName}`} className="tarjeta tarjeta--lista">
      <ul className="lista-filas">
        {WEEK_ORDER.map((day) => {
          const tramos = draft[day] ?? [];
          const dayName = WEEKDAYS[day];
          return (
            <li key={day} className="flex flex-col gap-2 px-5 py-3.5 lg:flex-row lg:items-start lg:gap-4">
              <p className="pt-0 font-medium lg:w-28 lg:flex-none lg:pt-3">{dayName}</p>
              <div className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-start lg:gap-x-4">
                {tramos.length === 0 ? <p className="t-muted lg:pt-3">No atiende</p> : null}
                {tramos.map((tramo, index) => {
                  const error = problems[tramo.key];
                  const base = `${professional.id}-${day}-${tramo.key}`;
                  const label = `${dayName}, tramo ${index + 1}`;
                  return (
                    <div key={tramo.key} className="flex flex-col gap-1.5" role="group" aria-label={label}>
                      <div className="tramo">
                        <label className="sr-only" htmlFor={`${base}-desde`}>
                          {label}: desde
                        </label>
                        <select
                          id={`${base}-desde`}
                          className="control"
                          value={tramo.start}
                          disabled={disabled}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${base}-error` : undefined}
                          onChange={(e) => update(day, (list) => list.map((t) => (t.key === tramo.key ? { ...t, start: e.target.value } : t)))}
                        >
                          {timeOptions(tramo.start).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <span className="t-muted" aria-hidden="true">
                          a
                        </span>
                        <label className="sr-only" htmlFor={`${base}-hasta`}>
                          {label}: hasta
                        </label>
                        <select
                          id={`${base}-hasta`}
                          className="control"
                          value={tramo.end}
                          disabled={disabled}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${base}-error` : undefined}
                          onChange={(e) => update(day, (list) => list.map((t) => (t.key === tramo.key ? { ...t, end: e.target.value } : t)))}
                        >
                          {timeOptions(tramo.end, true).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        {readOnly ? null : (
                          <button
                            type="button"
                            className="btn btn--icono btn--sec"
                            aria-label={`Quitar ${label.toLowerCase()}`}
                            disabled={disabled}
                            onClick={() => update(day, (list) => list.filter((t) => t.key !== tramo.key))}
                          >
                            <Icono icon={X} small />
                          </button>
                        )}
                      </div>
                      {error ? <MensajeError id={`${base}-error`}>{error}</MensajeError> : null}
                    </div>
                  );
                })}
                {readOnly ? null : (
                  <button
                    type="button"
                    className="btn btn--sec self-start px-3.5"
                    disabled={disabled}
                    onClick={() => update(day, (list) => [...list, suggestTramo(list)])}
                    aria-label={`Agregar tramo el ${dayName.toLowerCase()}`}
                  >
                    <Icono icon={Plus} small />
                    Tramo
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {readOnly ? null : (
        <div className="flex flex-col gap-3 border-t border-hairline bg-surface-alt px-5 py-4">
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          {ok ? <MensajeOk>Guardamos {nombre}. Los turnos ya tomados no cambian.</MensajeOk> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn--tinta" onClick={save} disabled={pending || !dirty} aria-busy={pending || undefined}>
              {pending ? "Guardando…" : propio ? "Guardar mi horario" : `Guardar horario de ${professional.displayName}`}
            </button>
            {dirty ? (
              <button
                type="button"
                className="btn btn--sec"
                disabled={pending}
                onClick={() => {
                  setDraft(saved);
                  setProblems({});
                  setGeneral(null);
                }}
              >
                Descartar cambios
              </button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
