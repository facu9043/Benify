"use client";

import { Check, Lock } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { businessCategories, updateBusinessSchema, type BusinessDto } from "@/contracts/business";
import { api, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Formulario, Icono, MensajeError, MensajeOk } from "@/ui/components";
import { formatArPhone } from "@/ui/format";
import { CATEGORY_LABELS } from "@/ui/labels";
import { useResource } from "@/ui/use-resource";
import { check, serverFields, type Fields } from "@/ui/validate";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";

type Category = (typeof businessCategories)[number];
type Settings = BusinessDto["settings"];

const DATA_FRIENDLY: Fields = {
  name: "Escribí el nombre del negocio, de 2 a 80 caracteres.",
  description: "La descripción puede tener hasta 500 caracteres.",
  address: "La dirección puede tener hasta 200 caracteres.",
  instagram: "Escribí solo tu usuario, por ejemplo @barberiapulgar.",
  contactEmail: "Escribí un email válido, por ejemplo hola@tunegocio.com.",
};

const SETTINGS_FRIENDLY: Fields = {
  bufferMin: "Entre 0 y 120 minutos.",
  maxAdvanceDays: "Entre 1 y 365 días.",
  cancelLimitHours: "Entre 0 y 72 horas.",
  reminderHoursBefore: "Entre 1 y 72 horas.",
  maxFuturePerPhone: "Entre 1 y 20 turnos.",
};

const ADVANCE_OPTIONS = [0, 30, 60, 120, 180, 360, 720, 1440, 2880];

function advanceLabel(minutes: number) {
  if (minutes === 0) return "Sin mínimo";
  if (minutes < 60) return `${minutes} minutos antes`;
  const hours = minutes / 60;
  if (hours === 24) return "1 día antes";
  if (hours === 48) return "2 días antes";
  return Number.isInteger(hours) ? `${hours} ${hours === 1 ? "hora" : "horas"} antes` : `${minutes} minutos antes`;
}

export function Configuracion() {
  const business = useResource<BusinessDto>("/api/v1/panel/business");
  return (
    <>
      <Encabezado titulo="Configuración" bajada="Los datos de tu negocio y cómo se toman los turnos." />
      {business.status === "loading" ? (
        <Cargando texto="Cargando la configuración…" />
      ) : business.status === "error" ? (
        <ErrorCarga mensaje={business.error} onRetry={business.reload} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
          <Datos business={business.data} onSaved={business.setData} />
          <Reservas business={business.data} onSaved={business.setData} />
        </div>
      )}
    </>
  );
}

function Seccion({ id, titulo, bajada, children }: { id: string; titulo: string; bajada?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="tarjeta min-w-0">
      <h2 id={id} className="text-subheading font-semibold">
        {titulo}
      </h2>
      {bajada ? <p className="t-muted mt-1">{bajada}</p> : null}
      {children}
    </section>
  );
}

function Datos({ business, onSaved }: { business: BusinessDto; onSaved: (b: BusinessDto) => void }) {
  const { readOnly } = usePanel();
  const [form, setForm] = useState({
    name: business.name,
    category: business.category as Category,
    description: business.description ?? "",
    address: business.address ?? "",
    whatsapp: formatArPhone(business.whatsapp),
    phone: formatArPhone(business.phone),
    instagram: business.instagram ? `@${business.instagram}` : "",
    contactEmail: business.contactEmail ?? "",
  });
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setOk(false);
    setForm((f) => ({ ...f, ...patch }));
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    setOk(false);
    const input = {
      name: form.name,
      category: form.category,
      description: form.description,
      address: form.address,
      whatsapp: form.whatsapp.trim() || null,
      phone: form.phone.trim() || null,
      instagram: form.instagram.trim(),
      contactEmail: form.contactEmail.trim(),
    };
    const result = check(updateBusinessSchema, input, DATA_FRIENDLY);
    const problems: Fields = result.ok ? {} : { ...result.fields };
    if (!input.whatsapp && !input.phone) problems.phone = "Cargá un teléfono o un WhatsApp: es como te contactan tus clientes.";
    setFields(problems);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      const saved = await api.patch<BusinessDto>("/api/v1/panel/business", input);
      onSaved(saved);
      setOk(true);
    } catch (error) {
      const server = serverFields(error, DATA_FRIENDLY);
      if (Object.keys(server).length > 0) setFields(server);
      else setGeneral(generalMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <Seccion id="datos" titulo="Datos del negocio" bajada="Lo que ven tus clientes en tu página.">
      <Formulario className="mt-5" onSubmit={onSubmit}>
        <fieldset disabled={readOnly || pending} className="flex min-w-0 flex-col gap-5">
          <legend className="sr-only">Datos del negocio</legend>
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          <Campo label="Nombre" error={fields.name}>
            {(f) => <input {...f} className="control" value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />}
          </Campo>
          <div className="campo">
            <span className="etiqueta" id="slug-etiqueta">
              Dirección de tu página
            </span>
            <p className="control num flex items-center gap-2 border-dashed" aria-labelledby="slug-etiqueta">
              <Icono icon={Lock} small className="t-muted" />/{business.slug}
            </p>
            <p className="ayuda">La dirección no se puede cambiar, para que no se rompan los links que ya compartiste.</p>
          </div>
          <fieldset className="grupo-campos">
            <legend>Rubro</legend>
            <div className="opciones-chip">
              {businessCategories.map((value) => (
                <label key={value} className="opcion-chip">
                  <input type="radio" name="category" value={value} checked={form.category === value} onChange={() => set({ category: value })} />
                  <span>
                    <Icono icon={Check} small />
                    {CATEGORY_LABELS[value]}
                  </span>
                </label>
              ))}
            </div>
            {fields.category ? <MensajeError>{fields.category}</MensajeError> : null}
          </fieldset>
          <Campo label="Descripción" optional error={fields.description} help={`${form.description.length}/500. Contá en pocas palabras qué hacés.`}>
            {(f) => <textarea {...f} className="control" value={form.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />}
          </Campo>
          <Campo label="Dirección" optional error={fields.address} help="Calle, número y barrio. Se muestra como texto.">
            {(f) => <input {...f} className="control" autoComplete="street-address" value={form.address} maxLength={200} onChange={(e) => set({ address: e.target.value })} />}
          </Campo>
          <div className="grid gap-5 sm:grid-cols-2">
            <Campo label="WhatsApp" optional error={fields.whatsapp} help="Un celular, por ejemplo 11 5555-0000.">
              {(f) => <input {...f} className="control num" type="tel" inputMode="tel" value={form.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} />}
            </Campo>
            <Campo label="Teléfono" optional error={fields.phone} help="Puede ser un fijo, con código de área.">
              {(f) => <input {...f} className="control num" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />}
            </Campo>
            <Campo label="Instagram" optional error={fields.instagram}>
              {(f) => <input {...f} className="control" autoCapitalize="none" spellCheck={false} value={form.instagram} placeholder="@tunegocio" onChange={(e) => set({ instagram: e.target.value })} />}
            </Campo>
            <Campo label="Email de contacto" optional error={fields.contactEmail}>
              {(f) => <input {...f} className="control" type="email" inputMode="email" value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />}
            </Campo>
          </div>
          {ok ? <MensajeOk>Guardamos los datos.</MensajeOk> : null}
          {readOnly ? null : (
            <BotonEnvio pendiente={pending} className="btn btn--tinta self-start">
              Guardar datos
            </BotonEnvio>
          )}
        </fieldset>
      </Formulario>
    </Seccion>
  );
}

function NumberField({
  label,
  help,
  suffix,
  value,
  error,
  min,
  max,
  onChange,
}: {
  label: string;
  help?: string;
  suffix: string;
  value: string;
  error?: string;
  min: number;
  max: number;
  onChange: (v: string) => void;
}) {
  return (
    <Campo label={label} help={help} error={error}>
      {(f) => (
        <div className="flex items-center gap-2">
          <input {...f} className="control num max-w-[6rem]" type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
          <span className="t-muted whitespace-nowrap">{suffix}</span>
        </div>
      )}
    </Campo>
  );
}

function Reservas({ business, onSaved }: { business: BusinessDto; onSaved: (b: BusinessDto) => void }) {
  const { readOnly } = usePanel();
  const s = business.settings;
  const [form, setForm] = useState({
    onlineBookingEnabled: s.onlineBookingEnabled,
    showPrices: s.showPrices,
    slotIntervalMin: s.slotIntervalMin,
    bufferMin: String(s.bufferMin),
    minAdvanceMin: s.minAdvanceMin,
    maxAdvanceDays: String(s.maxAdvanceDays),
    cancelLimitHours: String(s.cancelLimitHours),
    reminderEnabled: s.reminderEnabled,
    reminderHoursBefore: String(s.reminderHoursBefore),
    maxFuturePerPhone: String(s.maxFuturePerPhone),
  });
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setOk(false);
    setForm((f) => ({ ...f, ...patch }));
  };
  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    setOk(false);
    const input: Partial<Settings> = {
      onlineBookingEnabled: form.onlineBookingEnabled,
      showPrices: form.showPrices,
      slotIntervalMin: form.slotIntervalMin,
      bufferMin: num(form.bufferMin),
      minAdvanceMin: form.minAdvanceMin,
      maxAdvanceDays: num(form.maxAdvanceDays),
      cancelLimitHours: num(form.cancelLimitHours),
      reminderEnabled: form.reminderEnabled,
      reminderHoursBefore: num(form.reminderHoursBefore),
      maxFuturePerPhone: num(form.maxFuturePerPhone),
    };
    const result = check(updateBusinessSchema, input, SETTINGS_FRIENDLY);
    if (!result.ok) {
      const friendly: Fields = {};
      for (const key of Object.keys(result.fields)) friendly[key] = SETTINGS_FRIENDLY[key] ?? result.fields[key]!;
      setFields(friendly);
      return;
    }
    setFields({});
    setPending(true);
    try {
      onSaved(await api.patch<BusinessDto>("/api/v1/panel/business", input));
      setOk(true);
    } catch (error) {
      const server = serverFields(error, SETTINGS_FRIENDLY);
      if (Object.keys(server).length > 0) setFields(server);
      else setGeneral(generalMessage(error));
    } finally {
      setPending(false);
    }
  }

  const advance = ADVANCE_OPTIONS.includes(form.minAdvanceMin) ? ADVANCE_OPTIONS : [...ADVANCE_OPTIONS, form.minAdvanceMin].sort((a, b) => a - b);

  return (
    <Seccion id="reservas" titulo="Reservas" bajada="Cómo y cuándo pueden sacar turno tus clientes.">
      <Formulario className="mt-5" onSubmit={onSubmit}>
        <fieldset disabled={readOnly || pending} className="flex min-w-0 flex-col gap-5">
          <legend className="sr-only">Ajustes de reserva</legend>
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          <div className="flex flex-col gap-1">
            <label className="interruptor self-start">
              <input type="checkbox" checked={form.onlineBookingEnabled} onChange={(e) => set({ onlineBookingEnabled: e.target.checked })} />
              <span className="font-medium">Tomar turnos online</span>
            </label>
            <p className="ayuda">
              {form.onlineBookingEnabled
                ? "Tu página muestra horarios y tus clientes reservan solos."
                : "Tu página sigue visible, pero dice que por ahora no tomás turnos online."}
            </p>
          </div>
          <label className="interruptor self-start">
            <input type="checkbox" checked={form.showPrices} onChange={(e) => set({ showPrices: e.target.checked })} />
            <span>Mostrar precios en tu página</span>
          </label>

          <div className="grid gap-5 sm:grid-cols-2">
            <Campo label="Los turnos empiezan cada" help="Por ejemplo, cada 30 minutos: 10:00, 10:30, 11:00.">
              {(f) => (
                <select {...f} className="control" value={form.slotIntervalMin} onChange={(e) => set({ slotIntervalMin: Number(e.target.value) })}>
                  {[10, 15, 20, 30, 60].map((m) => (
                    <option key={m} value={m}>
                      {m === 60 ? "1 hora" : `${m} minutos`}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            <NumberField
              label="Descanso entre turnos"
              help="Para limpiar o preparar. 0 si no hace falta."
              suffix="min"
              min={0}
              max={120}
              value={form.bufferMin}
              error={fields.bufferMin}
              onChange={(v) => set({ bufferMin: v })}
            />
            <Campo label="Anticipación mínima" help="Cuánto antes como mínimo se puede reservar.">
              {(f) => (
                <select {...f} className="control" value={form.minAdvanceMin} onChange={(e) => set({ minAdvanceMin: Number(e.target.value) })}>
                  {advance.map((m) => (
                    <option key={m} value={m}>
                      {advanceLabel(m)}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            <NumberField
              label="Hasta cuántos días adelante"
              help="Más lejos que eso, no se puede reservar."
              suffix="días"
              min={1}
              max={365}
              value={form.maxAdvanceDays}
              error={fields.maxAdvanceDays}
              onChange={(v) => set({ maxAdvanceDays: v })}
            />
            <NumberField
              label="Cancelar o cambiar, hasta"
              help="Horas antes del turno. Después, tienen que escribirte."
              suffix="horas antes"
              min={0}
              max={72}
              value={form.cancelLimitHours}
              error={fields.cancelLimitHours}
              onChange={(v) => set({ cancelLimitHours: v })}
            />
            <NumberField
              label="Turnos futuros por persona"
              help="Cuántos turnos pendientes puede tener un mismo teléfono."
              suffix="turnos"
              min={1}
              max={20}
              value={form.maxFuturePerPhone}
              error={fields.maxFuturePerPhone}
              onChange={(v) => set({ maxFuturePerPhone: v })}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-[18px] bg-surface-alt p-4">
            <label className="interruptor self-start">
              <input type="checkbox" checked={form.reminderEnabled} onChange={(e) => set({ reminderEnabled: e.target.checked })} />
              <span>Mandar recordatorio por email</span>
            </label>
            {form.reminderEnabled ? (
              <NumberField
                label="¿Cuánto antes?"
                suffix="horas antes"
                min={1}
                max={72}
                value={form.reminderHoursBefore}
                error={fields.reminderHoursBefore}
                onChange={(v) => set({ reminderHoursBefore: v })}
              />
            ) : null}
            <p className="ayuda">Solo les llega a quienes dejaron su email al reservar.</p>
          </div>

          {ok ? <MensajeOk>Guardamos los ajustes de reserva.</MensajeOk> : null}
          {readOnly ? null : (
            <BotonEnvio pendiente={pending} className="btn btn--tinta self-start">
              Guardar ajustes
            </BotonEnvio>
          )}
        </fieldset>
      </Formulario>
    </Seccion>
  );
}
