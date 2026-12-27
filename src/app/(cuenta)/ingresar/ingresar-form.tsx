"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import {
  authApi,
  destinationAfterSignIn,
  professionalInvitationToken,
  rateLimitMessage,
  twoFactorProblem,
  verificationCallback,
} from "@/ui/auth";
import { Aviso, BotonEnvio, Campo, Formulario, MensajeOk } from "@/ui/components";
import { safeNextPath } from "@/ui/format";
import { PasswordInput } from "@/ui/password-input";

type Problem =
  | { kind: "credenciales" }
  | { kind: "sin-verificar" }
  | { kind: "limite"; message: string }
  | { kind: "general"; message: string };

export function IngresarForm() {
  const router = useRouter();
  const params = useSearchParams();
  const rawNext = params.get("siguiente");
  const siguiente = rawNext ? safeNextPath(rawNext) : null;
  const linkError = params.get("error");
  const verificado = params.get("verificado") === "1" && !linkError;
  const restablecida = params.get("restablecida") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const [resend, setResend] = useState<"idle" | "sending" | "sent">("idle");
  const [twoFactor, setTwoFactor] = useState(false);
  const [expired, setExpired] = useState<string | null>(null);

  async function enter() {
    router.replace(await destinationAfterSignIn(siguiente));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setProblem({ kind: "general", message: "Escribí tu email y tu contraseña." });
      return;
    }
    setPending(true);
    setProblem(null);
    setExpired(null);
    try {
      const result = await authApi.signIn({ email: email.trim(), password });
      if (result?.twoFactorRedirect) {
        setPending(false);
        setPassword("");
        setTwoFactor(true);
        return;
      }
      await enter();
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError) {
        if (error.code === "EMAIL_NOT_VERIFIED") return setProblem({ kind: "sin-verificar" });
        if (error.status === 429) return setProblem({ kind: "limite", message: rateLimitMessage(error) });
        if (error.status === 401 || error.code === "INVALID_EMAIL_OR_PASSWORD" || error.code === "INVALID_EMAIL") {
          return setProblem({ kind: "credenciales" });
        }
      }
      setProblem({ kind: "general", message: generalMessage(error) });
    }
  }

  async function resendLink() {
    setResend("sending");
    try {
      await authApi.resendVerification(email.trim(), verificationCallback(siguiente));
      setResend("sent");
    } catch (error) {
      setResend("idle");
      setProblem({
        kind: "general",
        message: error instanceof ApiError && error.status === 429 ? rateLimitMessage(error) : generalMessage(error),
      });
    }
  }

  if (twoFactor) {
    return (
      <SegundoPaso
        onDone={enter}
        onExpired={(message) => {
          setTwoFactor(false);
          setExpired(message);
        }}
      />
    );
  }

  const restablecerHref = "/ingresar/restablecer";
  const proToken = professionalInvitationToken(siguiente);
  const ownerInvitation = siguiente?.startsWith("/invitacion-negocio/") ?? false;

  return (
    <>
      <h1 className="text-heading-sm">Ingresá a tu panel</h1>
      <div className="mt-4 flex flex-col gap-3 empty:hidden">
        {ownerInvitation ? (
          <Aviso tipo="info" role="note">
            Ya tenés una cuenta con este email. Ingresá para aceptar la invitación.
          </Aviso>
        ) : null}
        {verificado ? <MensajeOk>Tu email quedó confirmado. Ya podés ingresar.</MensajeOk> : null}
        {restablecida ? <MensajeOk>Listo, cambiaste tu contraseña. Ingresá con la nueva.</MensajeOk> : null}
        {linkError ? (
          <Aviso tipo="error" role="alert" titulo="Ese link de confirmación ya no sirve">
            Puede que haya vencido o que ya lo hayas usado. Ingresá con tu email y contraseña: si falta confirmar, te
            mandamos uno nuevo.
          </Aviso>
        ) : null}
        {expired ? (
          <Aviso tipo="error" role="alert">
            {expired}
          </Aviso>
        ) : null}
      </div>
      <Formulario className="tarjeta mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        {problem?.kind === "credenciales" ? (
          <Aviso tipo="error" role="alert">
            El email o la contraseña no coinciden. Revisalos y probá de nuevo.
          </Aviso>
        ) : null}
        {problem?.kind === "limite" || problem?.kind === "general" ? (
          <Aviso
            tipo="error"
            role="alert"
            accion={
              problem.kind === "limite" ? (
                <Link className="btn btn--borde" href={restablecerHref}>
                  Restablecer contraseña
                </Link>
              ) : null
            }
          >
            {problem.message}
          </Aviso>
        ) : null}
        {problem?.kind === "sin-verificar" ? (
          <Aviso
            role="alert"
            titulo="Falta confirmar tu email"
            accion={
              resend === "sent" ? (
                <MensajeOk>Te mandamos un link nuevo. Revisá tu email.</MensajeOk>
              ) : (
                <button type="button" className="btn btn--borde" onClick={resendLink} disabled={resend === "sending"}>
                  {resend === "sending" ? "Mandando…" : "Mandarme el link de nuevo"}
                </button>
              )
            }
          >
            Abrí el link que te mandamos al registrarte. Si no lo encontrás, te mandamos otro.
          </Aviso>
        ) : null}
        <Campo label="Email">
          {(f) => (
            <input
              {...f}
              className="control"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          )}
        </Campo>
        <Campo label="Contraseña">
          {(f) => <PasswordInput field={f} name="password" autoComplete="current-password" value={password} onChange={setPassword} />}
        </Campo>
        <p className="-mt-1">
          <Link className="enlace text-small" href={restablecerHref}>
            ¿Te olvidaste la contraseña?
          </Link>
        </p>
        <BotonEnvio pendiente={pending} textoPendiente="Ingresando…" className="btn btn--tinta btn--grande">
          Ingresar
        </BotonEnvio>
      </Formulario>
      {ownerInvitation && siguiente ? (
        <p className="mt-5 text-center">
          <Link className="enlace" href={siguiente.split("?")[0]!}>
            Volver a la invitación
          </Link>
        </p>
      ) : proToken && siguiente ? (
        <p className="mt-5 text-center">
          ¿No tenés cuenta?{" "}
          <Link className="enlace" href={`/registro?siguiente=${encodeURIComponent(siguiente)}`}>
            Creala acá
          </Link>
        </p>
      ) : (
        <p className="mt-5 text-center">
          ¿No tenés cuenta?{" "}
          <Link className="enlace" href="/registro">
            Solicitar acceso
          </Link>
        </p>
      )}
    </>
  );
}

/** HU-INV-03: código de la app de autenticación o un código de respaldo (CA-03.6). */
function SegundoPaso({ onDone, onExpired }: { onDone: () => Promise<void>; onExpired: (message: string) => void }) {
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const value = backup ? code.trim() : code.replace(/\s/g, "");
    if (!backup && !/^\d{6}$/.test(value)) return setError("Escribí los 6 números que muestra tu app.");
    if (backup && value.length < 4) return setError("Escribí uno de tus códigos de respaldo.");
    setError(null);
    setPending(true);
    try {
      if (backup) await authApi.verifyBackupCode(value);
      else await authApi.verifyTotp(value);
      await onDone();
    } catch (failure) {
      setPending(false);
      const problem = twoFactorProblem(failure);
      if (problem.expired) return onExpired(problem.message);
      setError(problem.message);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-heading-sm outline-none">
        Verificación en dos pasos
      </h1>
      <p className="t-muted mt-1">
        {backup
          ? "Escribí uno de los códigos de respaldo que guardaste. Cada uno sirve una sola vez."
          : "Abrí tu app de autenticación y escribí el código de 6 números que muestra para BENi."}
      </p>
      <Formulario className="tarjeta mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        <Campo label={backup ? "Código de respaldo" : "Código de 6 números"} error={error}>
          {(f) => (
            <input
              {...f}
              key={backup ? "respaldo" : "totp"}
              className="control num"
              name="code"
              autoComplete={backup ? "off" : "one-time-code"}
              inputMode={backup ? "text" : "numeric"}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={backup ? 40 : 7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          )}
        </Campo>
        <BotonEnvio pendiente={pending} textoPendiente="Verificando…" className="btn btn--tinta btn--grande">
          Verificar
        </BotonEnvio>
        <button
          type="button"
          className="btn btn--sec"
          onClick={() => {
            setBackup((value) => !value);
            setCode("");
            setError(null);
          }}
        >
          {backup ? "Usar el código de la app" : "Usar un código de respaldo"}
        </button>
      </Formulario>
    </>
  );
}
