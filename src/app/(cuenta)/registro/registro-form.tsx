"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import { authApi, passwordProblem, rateLimitMessage, REGISTRO_EMAIL_KEY, verificationCallback } from "@/ui/auth";
import { Aviso, BotonEnvio, Campo, Formulario } from "@/ui/components";
import { PasswordInput } from "@/ui/password-input";
import type { Fields } from "@/ui/validate";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Cuenta de un profesional invitado (HU-INV-13): solo con el token de su invitación y el email invitado. */
export function RegistroForm({ siguiente, invitationToken }: { siguiente: string; invitationToken: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problems: Fields = {};
    if (name.trim().length < 1 || name.trim().length > 80) problems.name = "Escribí tu nombre (hasta 80 caracteres).";
    if (!EMAIL.test(email.trim())) problems.email = "Escribí un email válido, por ejemplo nombre@gmail.com.";
    if (password.length < 10) problems.password = "Usá 10 caracteres o más.";
    setFields(problems);
    setGeneral(null);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      await authApi.signUp({
        name: name.trim(),
        email: email.trim(),
        password,
        callbackURL: verificationCallback(siguiente),
        invitationToken,
      });
      sessionStorage.setItem(REGISTRO_EMAIL_KEY, email.trim());
      router.push(`/registro/revisa-tu-email?siguiente=${encodeURIComponent(siguiente)}`);
    } catch (error) {
      setPending(false);
      const pw = passwordProblem(error);
      if (pw) return setFields({ password: pw });
      if (error instanceof ApiError) {
        if (error.code === "INVITATION_REQUIRED") {
          return setGeneral(
            "No pudimos crear la cuenta. Usá el mismo email al que te llegó la invitación. Si la invitación venció, pedile al negocio una nueva.",
          );
        }
        if (error.code === "INVALID_EMAIL") return setFields({ email: "Escribí un email válido, por ejemplo nombre@gmail.com." });
        if (error.code === "INVALID_NAME") return setFields({ name: "Escribí tu nombre (hasta 80 caracteres)." });
        if (error.status === 429) return setGeneral(rateLimitMessage(error));
        if (error.code === "VALIDATION_ERROR") return setGeneral("Hay caracteres que no se pueden usar. Revisá lo que escribiste.");
      }
      setGeneral(generalMessage(error));
    }
  }

  return (
    <>
      <h1 className="text-heading-sm">Creá tu cuenta</h1>
      <p className="t-muted mt-1">Usá el mismo email al que te llegó la invitación.</p>
      <Formulario className="tarjeta campos-16 mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Tu nombre" error={fields.name}>
          {(f) => (
            <input {...f} className="control" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
          )}
        </Campo>
        <Campo label="Email" error={fields.email}>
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
        <Campo label="Contraseña" error={fields.password} help="10 caracteres o más. Mejor si es una frase que no uses en otro lado.">
          {(f) => <PasswordInput field={f} name="password" autoComplete="new-password" value={password} onChange={setPassword} />}
        </Campo>
        <BotonEnvio pendiente={pending} textoPendiente="Creando tu cuenta…" className="btn btn--tinta btn--grande mt-1">
          Crear mi cuenta
        </BotonEnvio>
      </Formulario>
      <p className="mt-5 text-center">
        ¿Ya tenés cuenta?{" "}
        <Link className="enlace" href={`/ingresar?siguiente=${encodeURIComponent(siguiente)}`}>
          Ingresá
        </Link>
      </p>
    </>
  );
}
