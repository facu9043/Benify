"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, generalMessage } from "@/ui/api";
import { authApi, rateLimitMessage, REGISTRO_EMAIL_KEY, verificationCallback } from "@/ui/auth";
import { Aviso, Icono, MensajeOk } from "@/ui/components";
import { safeNextPath } from "@/ui/format";

export function RevisaTuEmail() {
  const params = useSearchParams();
  const rawNext = params.get("siguiente");
  const siguiente = rawNext ? safeNextPath(rawNext) : null;
  const [email, setEmail] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // sessionStorage solo existe en el navegador: se lee después de montar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEmail(sessionStorage.getItem(REGISTRO_EMAIL_KEY));
  }, []);

  async function resend() {
    if (!email) return;
    setState("sending");
    setError(null);
    try {
      await authApi.resendVerification(email, verificationCallback(siguiente));
      setState("sent");
    } catch (e) {
      setState("idle");
      setError(e instanceof ApiError && e.status === 429 ? rateLimitMessage(e) : generalMessage(e));
    }
  }

  return (
    <div className="tarjeta flex flex-col gap-4">
      <div className="estado__icono m-0">
        <Icono icon={MailCheck} />
      </div>
      <h1 className="text-heading-sm">Revisá tu email</h1>
      <p className="text-body-lg">
        Te mandamos un link{email ? (
          <>
            {" "}a <b className="font-medium break-all">{email}</b>
          </>
        ) : null}{" "}
        para confirmar tu cuenta. Vence en 1 hora.
      </p>
      <p className="t-muted">Si no lo ves en unos minutos, buscalo en spam o promociones.</p>
      {error ? (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      ) : null}
      {state === "sent" ? <MensajeOk>Listo, te mandamos otro link. Usá el más nuevo.</MensajeOk> : null}
      <div className="flex flex-wrap gap-2">
        {email ? (
          <button type="button" className="btn btn--borde" onClick={resend} disabled={state === "sending"} aria-busy={state === "sending" || undefined}>
            {state === "sending" ? "Mandando…" : "Mandar el link de nuevo"}
          </button>
        ) : null}
        <Link className="btn btn--sec" href={siguiente ? `/ingresar?siguiente=${encodeURIComponent(siguiente)}` : "/ingresar"}>
          Ya lo confirmé, ingresar
        </Link>
      </div>
    </div>
  );
}
