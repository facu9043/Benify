"use client";

import { Copy, Download, ExternalLink, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import { authApi, groupSecret, rateLimitMessage, totpSecret, twoFactorProblem, type TwoFactorSetup } from "@/ui/auth";
import { CodigoQr } from "@/ui/codigo-qr";
import { Aviso, BotonEnvio, Campo, Formulario, Icono, MensajeOk } from "@/ui/components";
import { PasswordInput } from "@/ui/password-input";

type Step = { kind: "password" } | { kind: "code"; setup: TwoFactorSetup; secret: string } | { kind: "codes"; codes: string[] };

/**
 * CA-03.1 y CA-03.6: antes de cualquier otra cosa, el super-admin configura el 2FA.
 * DIR-06: QR generado en el navegador (`CodigoQr`), la clave para escribirla a mano y, en el celular,
 * el link `otpauth://` que abre la app de autenticación. El `otpauth://` no se registra ni sale de la página.
 */
export function ConfigurarDosPasos({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>({ kind: "password" });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step.kind !== "password") heading.current?.focus();
  }, [step.kind]);

  return (
    <div className="flex flex-col gap-4">
      <div className="estado__icono m-0">
        <Icono icon={ShieldCheck} />
      </div>
      {step.kind === "codes" ? (
        <CodigosDeRespaldo heading={heading} codes={step.codes} onDone={onDone} />
      ) : (
        <>
          <h1 ref={heading} tabIndex={-1} className="text-heading-sm outline-none">
            Configurá la verificación en dos pasos
          </h1>
          <p className="t-muted">
            Para entrar a la administración vas a usar tu contraseña y, además, un código de una app de autenticación
            en tu celular.
          </p>
          {step.kind === "password" ? (
            <ConfirmarContrasena onEnabled={(setup, secret) => setStep({ kind: "code", setup, secret })} />
          ) : (
            <AgregarClave setup={step.setup} secret={step.secret} onVerified={() => setStep({ kind: "codes", codes: step.setup.backupCodes })} />
          )}
        </>
      )}
    </div>
  );
}

function ConfirmarContrasena({ onEnabled }: { onEnabled: (setup: TwoFactorSetup, secret: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    if (!password) return setError("Escribí tu contraseña.");
    setError(null);
    setPending(true);
    try {
      const setup = await authApi.enableTwoFactor(password);
      const secret = totpSecret(setup.totpURI);
      if (!secret) throw new ApiError(500, "INTERNAL", "");
      setPassword("");
      onEnabled(setup, secret);
    } catch (failure) {
      setPending(false);
      if (failure instanceof ApiError && (failure.code === "INVALID_PASSWORD" || failure.status === 400)) {
        return setError("La contraseña no es correcta.");
      }
      setGeneral(failure instanceof ApiError && failure.status === 429 ? rateLimitMessage(failure) : generalMessage(failure));
    }
  }

  return (
    <Formulario className="tarjeta flex flex-col gap-4" onSubmit={onSubmit}>
      {general ? (
        <Aviso tipo="error" role="alert">
          {general}
        </Aviso>
      ) : null}
      <Campo label="Tu contraseña" error={error} help="Te la pedimos de nuevo para confirmar que sos vos.">
        {(f) => <PasswordInput field={f} name="password" autoComplete="current-password" value={password} onChange={setPassword} />}
      </Campo>
      <BotonEnvio pendiente={pending} textoPendiente="Preparando…" className="btn btn--tinta btn--grande">
        Continuar
      </BotonEnvio>
    </Formulario>
  );
}

function AgregarClave({ setup, secret, onVerified }: { setup: TwoFactorSetup; secret: string; onVerified: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const value = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Escribí los 6 números que muestra tu app.");
    setError(null);
    setPending(true);
    try {
      await authApi.verifyTotp(value);
      onVerified();
    } catch (failure) {
      setPending(false);
      setError(twoFactorProblem(failure).message);
    }
  }

  return (
    <Formulario className="tarjeta flex flex-col gap-5" onSubmit={onSubmit}>
      <ol className="pasos-numerados">
        <li>
          <div className="flex min-w-0 flex-col gap-3">
            <p>Abrí tu app de autenticación, agregá una cuenta nueva y escaneá este código:</p>
            <div className="qr-marco">
              <CodigoQr valor={setup.totpURI} etiqueta="Código QR para agregar BENi a tu app de autenticación" />
            </div>
            <p>¿No podés escanearlo? Escribí esta clave:</p>
            <code className="clave-totp">
              {groupSecret(secret)}
            </code>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn--borde"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(secret);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Icono icon={Copy} />
                Copiar clave
              </button>
              <a className="btn btn--borde solo-movil" href={setup.totpURI}>
                <Icono icon={ExternalLink} />
                Abrir en la app
              </a>
            </div>
            {copied ? <MensajeOk>Clave copiada.</MensajeOk> : null}
          </div>
        </li>
        <li>
          <div className="min-w-0">
            <Campo label="Código de 6 números que muestra la app" error={error}>
              {(f) => (
                <input
                  {...f}
                  className="control num"
                  name="code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={7}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
              )}
            </Campo>
          </div>
        </li>
      </ol>
      <BotonEnvio pendiente={pending} textoPendiente="Verificando…" className="btn btn--tinta btn--grande">
        Verificar y activar
      </BotonEnvio>
    </Formulario>
  );
}

function CodigosDeRespaldo({
  heading,
  codes,
  onDone,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  codes: string[];
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-heading-sm outline-none">
        Guardá tus códigos de respaldo
      </h1>
      <MensajeOk>La verificación en dos pasos quedó activada.</MensajeOk>
      <p className="t-muted">
        Si perdés el celular, cada código te deja entrar una sola vez. Guardalos en un lugar seguro: no los vamos a
        volver a mostrar.
      </p>
      <div className="tarjeta flex flex-col gap-4">
        <ul className="codigos-respaldo" aria-label="Códigos de respaldo">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn--borde"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            <Icono icon={Copy} />
            Copiar códigos
          </button>
          <a
            className="btn btn--borde"
            download="beni-codigos-de-respaldo.txt"
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Códigos de respaldo de BENi (cada uno sirve una vez)\n\n${text}\n`)}`}
          >
            <Icono icon={Download} />
            Descargar
          </a>
        </div>
        {copied ? <MensajeOk>Códigos copiados.</MensajeOk> : null}
      </div>
      <button type="button" className="btn btn--tinta btn--grande" onClick={onDone}>
        Ya los guardé, entrar
      </button>
    </>
  );
}
