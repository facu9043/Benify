"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import { authApi, rateLimitMessage, verificationCallback } from "@/ui/auth";
import { Aviso, BotonEnvio, Campo, MensajeOk } from "@/ui/components";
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

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setProblem({ kind: "general", message: "Escribí tu email y tu contraseña." });
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      await authApi.signIn({ email: email.trim(), password });
      router.replace(siguiente ?? "/panel");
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

  const restablecerHref = "/ingresar/restablecer";
  const registroHref = siguiente ? `/registro?siguiente=${encodeURIComponent(siguiente)}` : "/registro";

  return (
    <>
      <h1 className="text-heading-sm">Ingresá a tu panel</h1>
      <div className="mt-4 flex flex-col gap-3 empty:hidden">
        {verificado ? <MensajeOk>Tu email quedó confirmado. Ya podés ingresar.</MensajeOk> : null}
        {restablecida ? <MensajeOk>Listo, cambiaste tu contraseña. Ingresá con la nueva.</MensajeOk> : null}
        {linkError ? (
          <Aviso tipo="error" role="alert" titulo="Ese link de confirmación ya no sirve">
            Puede que haya vencido o que ya lo hayas usado. Ingresá con tu email y contraseña: si falta confirmar, te
            mandamos uno nuevo.
          </Aviso>
        ) : null}
      </div>
      <form className="tarjeta mt-6 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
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
      </form>
      <p className="mt-5 text-center">
        ¿No tenés cuenta?{" "}
        <Link className="enlace" href={registroHref}>
          Creala acá
        </Link>
      </p>
    </>
  );
}
