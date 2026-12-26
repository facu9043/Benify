"use client";

import { CalendarCheck, Link2Off } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { MeDto } from "@/contracts/business";
import { api, ApiError, generalMessage } from "@/ui/api";
import { authApi } from "@/ui/auth";
import { Aviso, Cargando, Estado, Icono } from "@/ui/components";

type State =
  | { kind: "loading" }
  | { kind: "anon" }
  | { kind: "ready"; me: MeDto }
  | { kind: "invalid" }
  | { kind: "expired" }
  | { kind: "error"; message: string };

export function Invitacion() {
  const { token } = useParams<{ token: string }>();
  const here = `/invitacion/${encodeURIComponent(token)}`;
  const [state, setState] = useState<State>({ kind: "loading" });
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ message: string; otherEmail?: boolean; member?: boolean } | null>(null);

  useEffect(() => {
    api
      .get<MeDto>("/api/v1/panel/me")
      .then((me) => setState({ kind: "ready", me }))
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) setState({ kind: "anon" });
        else setState({ kind: "error", message: generalMessage(error) });
      });
  }, []);

  async function accept() {
    setPending(true);
    setProblem(null);
    try {
      const result = await api.post<{ businessId: string }>(`/api/v1/invitations/${encodeURIComponent(token)}/accept`);
      await api.put("/api/v1/panel/active-business", { businessId: result.businessId });
      window.location.assign(new URL("/panel/horarios", window.location.origin).href);
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError) {
        if (error.status === 404) return setState({ kind: "invalid" });
        if (error.status === 410) return setState({ kind: "expired" });
        if (error.status === 403) {
          return setProblem({ message: "Esta invitación es para otro email.", otherEmail: true });
        }
        if (error.status === 400) {
          const member = /parte/.test(error.message);
          return setProblem({ message: error.message || "No se pudo aceptar la invitación.", member });
        }
      }
      setProblem({ message: generalMessage(error) });
    }
  }

  if (state.kind === "loading") return <Cargando />;
  if (state.kind === "error") {
    return (
      <Aviso tipo="error" role="alert" titulo="No pudimos abrir la invitación">
        {state.message}
      </Aviso>
    );
  }
  if (state.kind === "invalid") {
    return (
      <div className="tarjeta">
        <Estado icon={Link2Off} titulo="Este link no es válido" tituloNivel={1}>
          Revisá que lo hayas copiado completo o pedile al negocio que te mande otra invitación.
        </Estado>
      </div>
    );
  }
  if (state.kind === "expired") {
    return (
      <div className="tarjeta">
        <Estado icon={Link2Off} titulo="Esta invitación ya no sirve" tituloNivel={1}>
          Venció o ya se usó. Pedile al negocio que te mande una nueva: dura 7 días.
        </Estado>
      </div>
    );
  }

  return (
    <div className="tarjeta flex flex-col gap-4">
      <div className="estado__icono m-0">
        <Icono icon={CalendarCheck} />
      </div>
      <h1 className="text-heading-sm">Te invitaron a sumarte a un negocio</h1>
      <p className="text-body-lg">Con tu cuenta vas a ver tu agenda y manejar tu horario y tus días libres.</p>
      {state.kind === "anon" ? (
        <>
          <p className="t-muted">Ingresá o creá tu cuenta con el mismo email al que te llegó la invitación.</p>
          <div className="flex flex-wrap gap-2">
            <Link className="btn btn--tinta" href={`/ingresar?siguiente=${encodeURIComponent(here)}`}>
              Ingresar
            </Link>
            <Link className="btn btn--borde" href={`/registro?siguiente=${encodeURIComponent(here)}`}>
              Crear mi cuenta
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="t-muted">
            Vas a aceptar con <b className="font-medium text-ink break-all">{state.me.user.email}</b>.
          </p>
          {problem ? (
            <Aviso
              tipo="error"
              role="alert"
              accion={
                problem.otherEmail ? (
                  <button
                    type="button"
                    className="btn btn--borde"
                    onClick={async () => {
                      try {
                        await authApi.signOut();
                      } finally {
                        window.location.assign(new URL(`/ingresar?siguiente=${encodeURIComponent(here)}`, window.location.origin).href);
                      }
                    }}
                  >
                    Salir e ingresar con otro email
                  </button>
                ) : problem.member ? (
                  <Link className="btn btn--borde" href="/panel">
                    Ir al panel
                  </Link>
                ) : null
              }
            >
              {problem.message}
            </Aviso>
          ) : null}
          <button type="button" className="btn btn--tinta btn--grande" onClick={accept} disabled={pending} aria-busy={pending || undefined}>
            {pending ? "Aceptando…" : "Aceptar la invitación"}
          </button>
        </>
      )}
    </div>
  );
}
