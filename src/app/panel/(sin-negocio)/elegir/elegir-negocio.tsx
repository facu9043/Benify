"use client";

import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { MeDto } from "@/contracts/business";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, AvisoAltaBloqueada, Cargando, ErrorCarga, Icono } from "@/ui/components";
import { initials, safeNextPath } from "@/ui/format";

export function ElegirNegocio() {
  const router = useRouter();
  const params = useSearchParams();
  const siguiente = safeNextPath(params.get("siguiente"), "/panel");
  const [me, setMe] = useState<MeDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<MeDto>("/api/v1/panel/me")
      .then((data) => {
        if (data.memberships.length === 0) router.replace("/panel/alta");
        else setMe(data);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace("/ingresar?siguiente=%2Fpanel%2Felegir");
        else setLoadError(generalMessage(e));
      });
  }, [router]);

  async function choose(businessId: string) {
    setChoosing(businessId);
    setError(null);
    try {
      await api.put("/api/v1/panel/active-business", { businessId });
      // Recarga completa: el panel vuelve a leer la sesión con el negocio nuevo.
      window.location.assign(siguiente.startsWith("/panel/elegir") ? "/panel" : siguiente);
    } catch (e) {
      setChoosing(null);
      setError(generalMessage(e));
    }
  }

  if (loadError) return <ErrorCarga mensaje={loadError} onRetry={() => window.location.reload()} />;
  if (!me) return <Cargando />;

  return (
    <>
      <h1 className="text-heading-sm">¿Con qué negocio querés trabajar?</h1>
      <p className="t-muted mt-1">Podés cambiar cuando quieras desde el menú del panel.</p>
      {error ? (
        <div className="mt-4">
          <Aviso tipo="error" role="alert">
            {error}
          </Aviso>
        </div>
      ) : null}
      <ul className="tarjeta tarjeta--lista lista-filas mt-6">
        {me.memberships.map((m) => {
          const active = m.businessId === me.activeBusinessId;
          return (
            <li key={m.businessId}>
              <button
                type="button"
                className="flex min-h-[72px] w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-alt disabled:cursor-wait"
                onClick={() => choose(m.businessId)}
                disabled={choosing !== null}
                aria-current={active ? "true" : undefined}
              >
                <span className="avatar avatar--neutro avatar--cuadrado" aria-hidden="true">
                  {initials(m.businessName)}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-body-lg font-medium">{m.businessName}</b>
                  <span className="text-small t-muted">
                    {m.role === "dueno" ? "Dueño" : "Profesional"}
                    {active ? " · el que tenés abierto" : ""}
                    {m.suspended ? " · suspendido" : ""}
                  </span>
                </span>
                {choosing === m.businessId ? <span className="text-small">Abriendo…</span> : <Icono icon={ChevronRight} className="t-muted" />}
              </button>
            </li>
          );
        })}
      </ul>
      {me.canCreateBusiness ? (
        <Link className="btn btn--borde mt-4" href="/panel/alta">
          <Icono icon={Plus} />
          Crear otro negocio
        </Link>
      ) : (
        <div className="mt-4">
          <AvisoAltaBloqueada motivo={me.createBlockedReason ?? "suspended"} />
        </div>
      )}
    </>
  );
}
