"use client";

import { CalendarOff, Check, Flag, Lock, Palmtree, Trash2, type LucideIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { ProfessionalDto } from "@/contracts/professionals";
import type { TimeOffDto } from "@/contracts/time-off";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Estado, Icono, MensajeError, MensajeOk } from "@/ui/components";
import { addDays, businessDay } from "@/ui/format";
import { TIME_OFF_LABELS } from "@/ui/labels";
import { timeOptions } from "@/ui/time-options";
import { describeTimeOff, timeOffBody, type TimeOffDraft, type TimeOffMode } from "@/ui/time-off";
import { useResource } from "@/ui/use-resource";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";

const KIND_ICON: Record<TimeOffDto["kind"], LucideIcon> = { bloqueo: Lock, vacaciones: Palmtree, feriado: Flag };

const MODES: { value: TimeOffMode; label: string; ownerOnly?: boolean }[] = [
  { value: "horas", label: "Unas horas" },
  { value: "dia", label: "Un día entero" },
  { value: "vacaciones", label: "Vacaciones" },
  { value: "feriado", label: "Feriado", ownerOnly: true },
];

export function Bloqueos() {
  const { isOwner } = usePanel();
  const [today] = useState(() => businessDay(new Date()));
  const range = `from=${today}&to=${addDays(today, 365)}`;
  const items = useResource<TimeOffDto[]>(`/api/v1/panel/time-off?${range}`);
  const pros = useResource<ProfessionalDto[]>("/api/v1/panel/professionals");

  const titulo = isOwner ? "Bloqueos y feriados" : "Mis bloqueos";
  const bajada = isOwner
    ? "Horas o días en que no se toman turnos: un trámite, vacaciones o un feriado. Los turnos ya tomados no se cancelan solos."
    : "Horas o días en que no atendés. Los turnos ya tomados no se cancelan solos.";

  if (items.status === "loading" || pros.status === "loading") {
    return (
      <>
        <Encabezado titulo={titulo} bajada={bajada} />
        <Cargando texto="Cargando bloqueos…" />
      </>
    );
  }
  if (items.status === "error" || pros.status === "error") {
    return (
      <>
        <Encabezado titulo={titulo} bajada={bajada} />
        <ErrorCarga
          mensaje={items.error ?? pros.error ?? ""}
          onRetry={() => {
            items.reload();
            pros.reload();
          }}
        />
      </>
    );
  }
  const professionals = pros.data;
  const ownId = isOwner ? null : (professionals[0]?.id ?? null);

  return (
    <>
      <Encabezado titulo={titulo} bajada={bajada} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <Lista
          items={[...items.data].sort((a, b) => a.startsAt.localeCompare(b.startsAt))}
          professionals={professionals}
          ownId={ownId}
          onRemoved={(id) => items.setData((list) => list.filter((i) => i.id !== id))}
        />
        <Nuevo
          today={today}
          professionals={professionals}
          ownId={ownId}
          onCreated={(created) => items.setData((list) => [...list, created])}
        />
      </div>
    </>
  );
}

function Lista({
  items,
  professionals,
  ownId,
  onRemoved,
}: {
  items: TimeOffDto[];
  professionals: ProfessionalDto[];
  ownId: string | null;
  onRemoved: (id: string) => void;
}) {
  const { isOwner, readOnly } = usePanel();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: string) {
    setBusy(id);
    setError(null);
    try {
      await api.del(`/api/v1/panel/time-off/${id}`);
      onRemoved(id);
      setConfirm(null);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? "Ese bloqueo ya no existe." : generalMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const who = (item: TimeOffDto) =>
    item.professionalId === null
      ? "Todo el negocio"
      : (professionals.find((p) => p.id === item.professionalId)?.displayName ?? (isOwner ? "Profesional" : "Vos"));

  return (
    <section aria-labelledby="proximos" className="min-w-0">
      <h2 id="proximos" className="text-subheading mb-3 font-semibold">
        Próximos
      </h2>
      {error ? (
        <div className="mb-3">
          <Aviso tipo="error" role="alert">
            {error}
          </Aviso>
        </div>
      ) : null}
      {items.length === 0 ? (
        <div className="tarjeta">
          <Estado icon={CalendarOff} titulo="No hay bloqueos cargados" tituloNivel={3}>
            Todo el horario está disponible para reservar.
          </Estado>
        </div>
      ) : (
        <ul className="tarjeta tarjeta--lista lista-filas">
          {items.map((item) => {
            const canDelete = !readOnly && (isOwner || (item.professionalId !== null && item.professionalId === ownId));
            const when = describeTimeOff(item);
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="estado__icono m-0 h-10 w-10 rounded-[12px]" aria-hidden="true">
                  <Icono icon={KIND_ICON[item.kind]} />
                </span>
                <div className="min-w-0 flex-[1_1_200px]">
                  <p className="font-medium first-letter:uppercase">{when}</p>
                  <p className="text-small t-muted">
                    {TIME_OFF_LABELS[item.kind]} · {who(item)}
                    {item.reason ? ` · ${item.reason}` : ""}
                  </p>
                </div>
                {canDelete ? (
                  confirm === item.id ? (
                    <div className="flex flex-wrap gap-2" role="group" aria-label={`Quitar bloqueo del ${when}`}>
                      <button type="button" className="btn btn--peligro" disabled={busy === item.id} onClick={() => remove(item.id)}>
                        {busy === item.id ? "Quitando…" : "Sí, quitar"}
                      </button>
                      <button type="button" className="btn btn--sec" disabled={busy === item.id} onClick={() => setConfirm(null)}>
                        No
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn btn--icono btn--borde" aria-label={`Quitar bloqueo del ${when}`} onClick={() => setConfirm(item.id)}>
                      <Icono icon={Trash2} small />
                    </button>
                  )
                ) : !readOnly && !isOwner ? (
                  <span className="text-small t-muted">Lo cargó el negocio</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Nuevo({
  today,
  professionals,
  ownId,
  onCreated,
}: {
  today: string;
  professionals: ProfessionalDto[];
  ownId: string | null;
  onCreated: (item: TimeOffDto) => void;
}) {
  const { isOwner, readOnly } = usePanel();
  const initial: TimeOffDraft = {
    mode: "horas",
    professionalId: isOwner ? (professionals.find((p) => p.active)?.id ?? null) : ownId,
    date: today,
    start: "13:00",
    end: "14:00",
    to: today,
    reason: "",
  };
  const [draft, setDraft] = useState<TimeOffDraft>(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const set = (patch: Partial<TimeOffDraft>) => {
    setOk(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    setOk(null);
    const problems: Record<string, string> = {};
    if (!draft.date) problems.date = "Elegí la fecha.";
    if (draft.mode === "horas" && draft.start >= draft.end) problems.end = "La hora de fin tiene que ser después de la de inicio.";
    if (draft.mode === "vacaciones" && (!draft.to || draft.to < draft.date)) problems.to = "El último día no puede ser antes del primero.";
    if (draft.reason.length > 120) problems.reason = "El motivo puede tener hasta 120 caracteres.";
    setFields(problems);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      const created = await api.post<TimeOffDto>("/api/v1/panel/time-off", timeOffBody(draft));
      onCreated(created);
      setOk(`Listo: ${describeTimeOff(created)} queda bloqueado.`);
      setDraft((d) => ({ ...d, reason: "" }));
    } catch (error) {
      if (error instanceof ApiError && error.code === "VALIDATION_ERROR" && Object.keys(error.fields).length > 0) {
        const mapped: Record<string, string> = {};
        for (const [path, message] of Object.entries(error.fields)) {
          const key = path === "endsAt" ? (draft.mode === "vacaciones" ? "to" : "end") : path === "startsAt" ? "date" : path;
          mapped[key] = message;
        }
        setFields(mapped);
      } else {
        setGeneral(generalMessage(error));
      }
    } finally {
      setPending(false);
    }
  }

  if (readOnly) return null;
  const modes = MODES.filter((m) => isOwner || !m.ownerOnly);
  const ofWhom = draft.mode !== "feriado" && isOwner;

  return (
    <section aria-labelledby="nuevo-bloqueo" className="tarjeta">
      <h2 id="nuevo-bloqueo" className="text-subheading font-semibold">
        Nuevo bloqueo
      </h2>
      <form className="mt-4 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <fieldset className="grupo-campos">
          <legend>¿Qué querés bloquear?</legend>
          <div className="opciones-chip">
            {modes.map((m) => (
              <label key={m.value} className="opcion-chip">
                <input type="radio" name="modo" value={m.value} checked={draft.mode === m.value} onChange={() => set({ mode: m.value })} />
                <span>
                  <Icono icon={Check} small />
                  {m.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {draft.mode === "feriado" ? <p className="ayuda -mt-2">Un feriado cierra el negocio entero ese día.</p> : null}

        {ofWhom ? (
          <Campo label="¿De quién?" error={fields.professionalId}>
            {(f) => (
              <select
                {...f}
                className="control"
                value={draft.professionalId ?? ""}
                onChange={(e) => set({ professionalId: e.target.value === "" ? null : e.target.value })}
              >
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                    {p.active ? "" : " (inactivo)"}
                  </option>
                ))}
                <option value="">Todo el negocio</option>
              </select>
            )}
          </Campo>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <Campo label={draft.mode === "vacaciones" ? "Primer día" : "Fecha"} error={fields.date ?? fields.body}>
            {(f) => <input {...f} className="control num" type="date" min={today} value={draft.date} onChange={(e) => set({ date: e.target.value })} required />}
          </Campo>
          {draft.mode === "vacaciones" ? (
            <Campo label="Último día" error={fields.to}>
              {(f) => <input {...f} className="control num" type="date" min={draft.date || today} value={draft.to} onChange={(e) => set({ to: e.target.value })} required />}
            </Campo>
          ) : null}
        </div>
        {draft.mode === "horas" ? (
          <div className="grid grid-cols-2 gap-4">
            <Campo label="Desde">
              {(f) => (
                <select {...f} className="control num" value={draft.start} onChange={(e) => set({ start: e.target.value })}>
                  {timeOptions(draft.start).map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
            </Campo>
            <Campo label="Hasta" error={fields.end}>
              {(f) => (
                <select {...f} className="control num" value={draft.end} onChange={(e) => set({ end: e.target.value })}>
                  {timeOptions(draft.end, true).map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
            </Campo>
          </div>
        ) : null}
        <Campo label="Motivo" optional error={fields.reason} help="No lo ven tus clientes. Por ejemplo: turno médico.">
          {(f) => <input {...f} className="control" value={draft.reason} maxLength={120} onChange={(e) => set({ reason: e.target.value })} />}
        </Campo>
        {fields.kind ? <MensajeError>{fields.kind}</MensajeError> : null}
        {ok ? <MensajeOk>{ok}</MensajeOk> : null}
        <BotonEnvio pendiente={pending} className="btn btn--tinta self-start">
          Bloquear
        </BotonEnvio>
      </form>
    </section>
  );
}
