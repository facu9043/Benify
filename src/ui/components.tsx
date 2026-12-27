"use client";

import { CircleCheck, CircleX, RotateCw, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type FormHTMLAttributes, type ReactNode } from "react";
import { Icono } from "./icono";

export { Icono } from "./icono";

export interface FieldProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

/** Etiqueta visible arriba, ayuda debajo, error con icono enlazado por aria-describedby. */
export function Campo({
  label,
  optional = false,
  help,
  error,
  children,
  className = "",
}: {
  label: ReactNode;
  optional?: boolean;
  help?: ReactNode;
  error?: string | null;
  children: (props: FieldProps) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const helpId = `${id}-ayuda`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, help ? helpId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`campo ${className}`}>
      <label htmlFor={id}>
        {label}
        {optional ? <span className="opcional"> (opcional)</span> : null}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error ? <MensajeError id={errorId}>{error}</MensajeError> : null}
      {help ? (
        <p id={helpId} className="ayuda">
          {help}
        </p>
      ) : null}
    </div>
  );
}

const ENFOCABLE = "input:not([type=hidden]), select, textarea, button, [tabindex]:not([tabindex='-1'])";

function destinoDeFoco(invalido: HTMLElement): HTMLElement | null {
  if (invalido.matches(ENFOCABLE)) return invalido;
  return invalido.querySelector<HTMLElement>("input:checked") ?? invalido.querySelector<HTMLElement>(ENFOCABLE);
}

export function anuncioDeErrores(cantidad: number): string {
  return cantidad === 1 ? "Hay 1 campo para revisar." : `Hay ${cantidad} campos para revisar.`;
}

/**
 * Formulario común (§5.3, QAI-02). Después de cada envío, cuando ya terminó el manejador (también si es async),
 * mira si quedó algún `[aria-invalid="true"]`: lleva el foco al primero y lo anuncia en una región viva.
 * `Campo` y `GrupoCampos` marcan los inválidos; el formulario no necesita saber cuáles son.
 */
export function Formulario({
  onSubmit,
  children,
  ...props
}: Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit" | "noValidate"> & {
  onSubmit: (event: FormEvent<HTMLFormElement>) => unknown;
}) {
  const form = useRef<HTMLFormElement>(null);
  const intento = useRef(0);
  const [revision, setRevision] = useState(0);
  const [anuncio, setAnuncio] = useState("");

  useLayoutEffect(() => {
    if (revision === 0 || revision !== intento.current) return;
    const invalidos = form.current ? [...form.current.querySelectorAll<HTMLElement>('[aria-invalid="true"]')] : [];
    if (invalidos.length === 0) return;
    destinoDeFoco(invalidos[0]!)?.focus();
    setAnuncio(anuncioDeErrores(invalidos.length));
  }, [revision]);

  function enviar(event: FormEvent<HTMLFormElement>) {
    const actual = ++intento.current;
    setAnuncio("");
    void Promise.resolve(onSubmit(event)).finally(() => setRevision(actual));
  }

  return (
    <form ref={form} {...props} onSubmit={enviar} noValidate>
      <p role="status" className="sr-only">
        {anuncio}
      </p>
      {children}
    </form>
  );
}

/** Grupo de opciones (radios o casillas) con leyenda y error; se marca inválido para que `Formulario` lo enfoque. */
export function GrupoCampos({
  legend,
  error,
  children,
  className = "",
  legendClassName,
  disabled,
}: {
  legend: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  legendClassName?: string;
  disabled?: boolean;
}) {
  const errorId = `${useId()}-error`;
  return (
    <fieldset
      className={`grupo-campos ${className}`}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend className={legendClassName}>{legend}</legend>
      {children}
      {error ? (
        <div className="mt-2">
          <MensajeError id={errorId}>{error}</MensajeError>
        </div>
      ) : null}
    </fieldset>
  );
}

export function MensajeError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="msj-error">
      <Icono icon={CircleX} />
      <span>{children}</span>
    </p>
  );
}

export function MensajeOk({ children }: { children: ReactNode }) {
  return (
    <p className="msj-ok" role="status">
      <Icono icon={CircleCheck} />
      <span>{children}</span>
    </p>
  );
}

export function Aviso({
  tipo = "alerta",
  titulo,
  children,
  icon,
  role,
  accion,
}: {
  tipo?: "alerta" | "error" | "info";
  titulo?: ReactNode;
  children?: ReactNode;
  icon?: LucideIcon;
  role?: "alert" | "status" | "note";
  accion?: ReactNode;
}) {
  const Icon = icon ?? (tipo === "error" ? CircleX : TriangleAlert);
  return (
    <div className={`aviso ${tipo === "error" ? "aviso--error" : tipo === "info" ? "aviso--info" : ""}`} role={role}>
      <Icono icon={Icon} />
      <div className="min-w-0">
        {titulo ? <p className="aviso__titulo">{titulo}</p> : null}
        {children ? <div className={`text-small ${titulo ? "mt-0.5" : ""}`}>{children}</div> : null}
        {accion ? <div className="mt-3 flex flex-wrap gap-2">{accion}</div> : null}
      </div>
    </div>
  );
}

export function Estado({
  icon,
  titulo,
  children,
  acciones,
  tituloNivel = 2,
}: {
  icon: LucideIcon;
  titulo: ReactNode;
  children?: ReactNode;
  acciones?: ReactNode;
  tituloNivel?: 1 | 2 | 3;
}) {
  const H = `h${tituloNivel}` as "h1" | "h2" | "h3";
  return (
    <div className="estado">
      <div className="estado__icono">
        <Icono icon={icon} />
      </div>
      <H className="text-subheading font-semibold">{titulo}</H>
      {children ? <p className="mx-auto max-w-[44ch]">{children}</p> : null}
      {acciones ? <div className="mt-5 flex flex-wrap justify-center gap-2">{acciones}</div> : null}
    </div>
  );
}

/** Esqueleto con texto anunciado. */
export function Cargando({ texto = "Cargando…", filas = 3 }: { texto?: string; filas?: number }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3 py-2">
      <span className="sr-only">{texto}</span>
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="esqueleto" aria-hidden="true" style={{ opacity: 1 - i * 0.18 }} />
      ))}
      <p className="t-muted text-small" aria-hidden="true">
        {texto}
      </p>
    </div>
  );
}

export function ErrorCarga({ mensaje, onRetry }: { mensaje: string; onRetry?: () => void }) {
  return (
    <Aviso
      tipo="error"
      role="alert"
      titulo="No pudimos cargar esta sección"
      accion={
        onRetry ? (
          <button type="button" className="btn btn--borde" onClick={onRetry}>
            <Icono icon={RotateCw} />
            Reintentar
          </button>
        ) : null
      }
    >
      {mensaje}
    </Aviso>
  );
}

export function BotonEnvio({
  pendiente,
  children,
  textoPendiente = "Guardando…",
  className = "btn btn--tinta",
  disabled,
}: {
  pendiente: boolean;
  children: ReactNode;
  textoPendiente?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button type="submit" className={className} disabled={pendiente || disabled} aria-busy={pendiente || undefined}>
      {pendiente ? textoPendiente : children}
    </button>
  );
}

export const OWNER_SUSPENDED_MESSAGE = "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro.";

export const OWNER_INVITATION_REQUIRED_MESSAGE = "Para crear un negocio necesitás una invitación.";

export type CreateBlockedReason = "suspended" | "invitation_required";

/**
 * Reemplaza el alta o el botón "Crear otro negocio" cuando `canCreateBusiness` es false o el POST da 403:
 * negocio suspendido (DIR-01, `OWNER_SUSPENDED`) o cuenta sin habilitación de dueño (CA-01.6, `OWNER_INVITATION_REQUIRED`).
 */
export function AvisoAltaBloqueada({ motivo = "suspended" }: { motivo?: CreateBlockedReason }) {
  if (motivo === "invitation_required") {
    return (
      <Aviso
        role="status"
        titulo={OWNER_INVITATION_REQUIRED_MESSAGE}
        accion={
          <Link className="btn btn--tinta" href="/registro">
            Solicitar acceso
          </Link>
        }
      />
    );
  }
  return <Aviso role="status" titulo={OWNER_SUSPENDED_MESSAGE} />;
}
