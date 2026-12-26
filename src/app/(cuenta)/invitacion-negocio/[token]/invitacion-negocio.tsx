"use client";

import { Link2Off, MailOpen } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { MeDto } from "@/contracts/business";
import type { OwnerInvitationPreviewDto } from "@/contracts/owners";
import { api, ApiError, generalMessage } from "@/ui/api";
import { authApi, PASSWORD_COMPROMISED_MESSAGE, rateLimitMessage } from "@/ui/auth";
import { Aviso, BotonEnvio, Campo, Cargando, ErrorCarga, Formulario, Icono } from "@/ui/components";
import { safeNextPath } from "@/ui/format";
import { PasswordInput } from "@/ui/password-input";
import type { Fields } from "@/ui/validate";

type Load =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "error"; message: string }
  | { kind: "ready"; preview: OwnerInvitationPreviewDto; me: MeDto | null };

const ACTION_FAILED = "No pudimos completar la acción. Probá de nuevo.";

function sameEmail(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Navegación completa: la sesión nueva (cookie) tiene que llegar al panel desde cero. */
function go(next: string) {
  const target = next === "/ingresar" ? "/ingresar" : safeNextPath(next);
  window.location.assign(new URL(target, window.location.origin).href);
}

/**
 * HU-INV-08..11. Abrir el link no gasta la invitación (D-60): "Continuar" solo muestra el paso que
 * corresponde y la invitación se usa recién al activar la cuenta o al aceptarla con una cuenta existente.
 */
export function InvitacionNegocio() {
  const { token } = useParams<{ token: string }>();
  const params = useSearchParams();
  const base = `/api/v1/owner-invitations/${encodeURIComponent(token)}`;
  const here = `/invitacion-negocio/${encodeURIComponent(token)}`;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [continued, setContinued] = useState(params.get("continuar") === "1");
  const heading = useRef<HTMLHeadingElement>(null);

  const fetchAll = useCallback(async () => {
    setLoad({ kind: "loading" });
    try {
      const [preview, me] = await Promise.all([
        api.get<OwnerInvitationPreviewDto>(base),
        api.get<MeDto>("/api/v1/panel/me").catch((error) => {
          if (error instanceof ApiError && error.status === 401) return null;
          throw error;
        }),
      ]);
      setLoad({ kind: "ready", preview, me });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setLoad({ kind: "invalid" });
      else setLoad({ kind: "error", message: error instanceof ApiError && error.status === 429 ? rateLimitMessage(error) : generalMessage(error) });
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (continued) heading.current?.focus();
  }, [continued]);

  if (load.kind === "loading") return <Cargando />;
  if (load.kind === "invalid") return <LinkInvalido />;
  if (load.kind === "error") {
    return (
      <>
        <h1 className="sr-only">Invitación a BENi</h1>
        <ErrorCarga mensaje={load.message} onRetry={() => void fetchAll()} />
      </>
    );
  }

  const { preview, me } = load;

  if (!continued) {
    return (
      <div className="tarjeta flex flex-col gap-4">
        <div className="estado__icono m-0">
          <Icono icon={MailOpen} />
        </div>
        <h1 className="text-heading-sm">Te invitaron a BENi</h1>
        <p className="text-body-lg">Tocá Continuar para crear tu cuenta.</p>
        <button type="button" className="btn btn--tinta btn--grande" onClick={() => setContinued(true)}>
          Continuar
        </button>
      </div>
    );
  }

  if (me && !sameEmail(me.user.email, preview.email)) {
    return (
      <Paso titulo="Te invitaron a BENi" heading={heading}>
        <Aviso
          tipo="error"
          role="alert"
          titulo="Esta invitación es para otro email."
          accion={
            <CerrarSesion
              onDone={() => setLoad({ kind: "ready", preview, me: null })}
            />
          }
        >
          Ingresaste con <b className="font-medium break-all">{me.user.email}</b>.
        </Aviso>
      </Paso>
    );
  }

  if (me) {
    return (
      <Paso titulo="Te invitaron a BENi" heading={heading}>
        <Aceptar base={base} email={me.user.email} onInvalid={() => setLoad({ kind: "invalid" })} onMismatch={() => void fetchAll()} />
      </Paso>
    );
  }

  if (preview.hasAccount) {
    return <IngresarParaAceptar here={here} heading={heading} />;
  }

  return (
    <Activar
      base={base}
      preview={preview}
      heading={heading}
      onInvalid={() => setLoad({ kind: "invalid" })}
      onAccountExists={() => setLoad({ kind: "ready", preview: { ...preview, hasAccount: true }, me: null })}
    />
  );
}

function Paso({ titulo, heading, children }: { titulo: string; heading: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  return (
    <div className="tarjeta flex flex-col gap-4">
      <h1 ref={heading} tabIndex={-1} className="text-heading-sm outline-none">
        {titulo}
      </h1>
      {children}
    </div>
  );
}

/** HU-INV-11: una sola pantalla, sin datos de la persona ni de la causa. */
function LinkInvalido() {
  return (
    <div className="tarjeta estado">
      <div className="estado__icono">
        <Icono icon={Link2Off} />
      </div>
      <h1 className="text-subheading font-semibold">Esta invitación venció o ya se usó.</h1>
      <p className="mx-auto max-w-[44ch]">Pedile a quien te invitó que te mande una nueva.</p>
      <p className="mx-auto max-w-[44ch]">
        Las invitaciones duran 24 horas y sirven una sola vez. Si ya activaste tu cuenta, ingresá con tu email y tu
        contraseña.
      </p>
      <div className="mt-5 flex justify-center">
        <Link className="btn btn--tinta" href="/ingresar">
          Ir a ingresar
        </Link>
      </div>
    </div>
  );
}

function CerrarSesion({ onDone }: { onDone: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="btn btn--tinta"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={async () => {
          setPending(true);
          setError(null);
          try {
            await authApi.signOut();
            onDone();
          } catch (failure) {
            setPending(false);
            setError(generalMessage(failure));
          }
        }}
      >
        {pending ? "Cerrando sesión…" : "Cerrar sesión y continuar"}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function IngresarParaAceptar({ here, heading }: { here: string; heading: RefObject<HTMLHeadingElement | null> }) {
  const siguiente = `${here}?continuar=1`;
  return (
    <Paso titulo="Te invitaron a BENi" heading={heading}>
      <p className="text-body-lg">Ya tenés una cuenta con este email. Ingresá para aceptar la invitación.</p>
      <Link className="btn btn--tinta btn--grande" href={`/ingresar?siguiente=${encodeURIComponent(siguiente)}`}>
        Ingresar
      </Link>
      <p className="text-center">
        <Link className="enlace text-small" href="/ingresar/restablecer">
          Olvidé mi contraseña
        </Link>
      </p>
    </Paso>
  );
}

function Aceptar({ base, email, onInvalid, onMismatch }: { base: string; email: string; onInvalid: () => void; onMismatch: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    try {
      const result = await api.post<{ next: string }>(`${base}/accept`);
      go(result.next);
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError) {
        if (failure.status === 404) return onInvalid();
        if (failure.code === "INVITATION_EMAIL_MISMATCH" || failure.status === 401) return onMismatch();
        if (failure.status === 429) return setError(rateLimitMessage(failure));
        if (failure.code === "FORBIDDEN") return setError("Esta invitación es para otro email.");
      }
      setError(ACTION_FAILED);
    }
  }

  return (
    <>
      <p className="text-body-lg">
        Vas a aceptar con <b className="font-medium break-all">{email}</b>. Después cargás los datos de tu negocio.
      </p>
      {error ? (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      ) : null}
      <button type="button" className="btn btn--tinta btn--grande" onClick={accept} disabled={pending} aria-busy={pending || undefined}>
        {pending ? "Aceptando…" : "Aceptar invitación"}
      </button>
    </>
  );
}

function Activar({
  base,
  preview,
  heading,
  onInvalid,
  onAccountExists,
}: {
  base: string;
  preview: OwnerInvitationPreviewDto;
  heading: RefObject<HTMLHeadingElement | null>;
  onInvalid: () => void;
  onAccountExists: () => void;
}) {
  const [name, setName] = useState(preview.name ?? "");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const problems: Fields = {};
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) problems.name = "Escribí tu nombre y apellido (hasta 80 caracteres).";
    if (password.length < 10) problems.password = "Usá 10 caracteres o más.";
    else if (password.length > 128) problems.password = "Usá 128 caracteres o menos.";
    if (!problems.password && password !== repeat) problems.repeat = "Las contraseñas no coinciden.";
    setFields(problems);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      const result = await api.post<{ next: string }>(`${base}/activate`, { name: trimmed, password });
      go(result.next);
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError) {
        if (failure.status === 404) return onInvalid();
        if (failure.code === "ACCOUNT_EXISTS") return onAccountExists();
        if (failure.status === 429) return setGeneral(rateLimitMessage(failure));
        if (failure.code === "VALIDATION_ERROR") {
          const server: Fields = {};
          if (failure.fields.name) server.name = failure.fields.name;
          if (failure.fields.password) server.password = PASSWORD_COMPROMISED_MESSAGE;
          if (Object.keys(server).length > 0) return setFields(server);
        }
      }
      setGeneral(ACTION_FAILED);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-heading-sm outline-none">
        Creá tu cuenta
      </h1>
      <p className="t-muted mt-1">
        Después vas a cargar los datos de tu negocio. Tenés 30 días de prueba gratis desde que lo crees.
      </p>
      <Formulario className="tarjeta campos-16 mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Email" help="Es el email al que te llegó la invitación.">
          {(f) => <input {...f} className="control" type="email" name="email" autoComplete="username" value={preview.email} readOnly />}
        </Campo>
        <Campo label="Nombre y apellido" error={fields.name}>
          {(f) => (
            <input {...f} className="control" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          )}
        </Campo>
        <Campo label="Elegí una contraseña" error={fields.password} help="10 caracteres o más. Mejor si es una frase que no uses en otro lado.">
          {(f) => <PasswordInput field={f} name="password" autoComplete="new-password" value={password} onChange={setPassword} />}
        </Campo>
        <Campo label="Repetí la contraseña" error={fields.repeat}>
          {(f) => <PasswordInput field={f} name="repeat" autoComplete="new-password" value={repeat} onChange={setRepeat} />}
        </Campo>
        <BotonEnvio pendiente={pending} textoPendiente="Activando…" className="btn btn--tinta btn--grande mt-1">
          Activar mi cuenta
        </BotonEnvio>
      </Formulario>
    </>
  );
}
