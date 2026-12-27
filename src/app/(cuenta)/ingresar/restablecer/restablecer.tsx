"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import { authApi, passwordProblem, rateLimitMessage } from "@/ui/auth";
import { Aviso, BotonEnvio, Campo, Formulario, Icono } from "@/ui/components";
import { PasswordInput } from "@/ui/password-input";

export function Restablecer() {
  const params = useSearchParams();
  const token = params.get("token");
  const linkError = params.get("error");
  if (token && !linkError) return <NuevaContrasena token={token} />;
  return <PedirLink linkInvalido={Boolean(linkError)} />;
}

function PedirLink({ linkInvalido }: { linkInvalido: boolean }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Escribí el email con el que te registraste.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await authApi.requestReset(email.trim());
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? rateLimitMessage(e) : generalMessage(e));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="tarjeta flex flex-col gap-4" role="status">
        <div className="estado__icono m-0">
          <Icono icon={MailCheck} />
        </div>
        <h1 className="text-heading-sm">Revisá tu email</h1>
        <p className="text-body-lg">
          Si hay una cuenta con <b className="font-medium break-all">{email.trim()}</b>, te llega un link para elegir una
          contraseña nueva. Vence en 1 hora y sirve una sola vez.
        </p>
        <Link className="btn btn--sec self-start" href="/ingresar">
          Volver a ingresar
        </Link>
      </div>
    );
  }

  return (
    <>
      <h1 className="text-heading-sm">Restablecé tu contraseña</h1>
      <p className="t-muted mt-1">Te mandamos un link para elegir una nueva.</p>
      <Formulario className="tarjeta mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        {linkInvalido ? (
          <Aviso tipo="error" role="alert" titulo="Ese link ya no sirve">
            Puede que haya vencido o que ya lo hayas usado. Pedí uno nuevo acá abajo.
          </Aviso>
        ) : null}
        <Campo label="Email" error={error}>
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
        <BotonEnvio pendiente={pending} textoPendiente="Mandando…" className="btn btn--tinta btn--grande">
          Mandarme el link
        </BotonEnvio>
      </Formulario>
      <p className="mt-5 text-center">
        <Link className="enlace" href="/ingresar">
          Volver a ingresar
        </Link>
      </p>
    </>
  );
}

function NuevaContrasena({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [fields, setFields] = useState<{ password?: string; repeat?: string }>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problems: typeof fields = {};
    if (password.length < 10) problems.password = "Usá 10 caracteres o más.";
    if (repeat !== password) problems.repeat = "Las dos contraseñas no coinciden.";
    setFields(problems);
    setGeneral(null);
    if (problems.password || problems.repeat) return;
    setPending(true);
    try {
      await authApi.resetPassword(token, password);
      router.replace("/ingresar?restablecida=1");
    } catch (error) {
      setPending(false);
      const pw = passwordProblem(error);
      if (pw) return setFields({ password: pw });
      if (error instanceof ApiError && (error.code === "INVALID_TOKEN" || error.status === 400)) return setInvalid(true);
      setGeneral(error instanceof ApiError && error.status === 429 ? rateLimitMessage(error) : generalMessage(error));
    }
  }

  if (invalid) return <PedirLink linkInvalido />;

  return (
    <>
      <h1 className="text-heading-sm">Elegí una contraseña nueva</h1>
      <p className="t-muted mt-1">Al guardarla se cierran las sesiones abiertas en otros dispositivos.</p>
      <Formulario className="tarjeta mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Contraseña nueva" error={fields.password} help="10 caracteres o más.">
          {(f) => <PasswordInput field={f} name="new-password" autoComplete="new-password" value={password} onChange={setPassword} />}
        </Campo>
        <Campo label="Repetila" error={fields.repeat}>
          {(f) => <PasswordInput field={f} name="repeat-password" autoComplete="new-password" value={repeat} onChange={setRepeat} />}
        </Campo>
        <BotonEnvio pendiente={pending} className="btn btn--tinta btn--grande">
          Guardar contraseña
        </BotonEnvio>
      </Formulario>
    </>
  );
}
