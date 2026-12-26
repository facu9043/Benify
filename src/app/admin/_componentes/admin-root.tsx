"use client";

import { LogOut, SearchX } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { MeDto } from "@/contracts/business";
import { api, ApiError, generalMessage } from "@/ui/api";
import { authApi } from "@/ui/auth";
import { Cargando, ErrorCarga, Icono } from "@/ui/components";
import { ConfigurarDosPasos } from "./dos-pasos";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "not-found" }
  | { kind: "setup" }
  | { kind: "ready"; me: MeDto };

export function AdminCargando() {
  return (
    <div className="mx-auto w-full max-w-xl p-6">
      <Cargando texto="Abriendo la administración…" />
    </div>
  );
}

export function ingresarAdminHref(pathname: string) {
  return `/ingresar?siguiente=${encodeURIComponent(pathname)}`;
}

/** Cierra la sesión y vuelve a ingresar: la sesión no pasó el segundo factor (401 del guard). */
export async function salirYReingresar(pathname: string) {
  try {
    await authApi.signOut();
  } finally {
    window.location.assign(new URL(ingresarAdminHref(pathname), window.location.origin).href);
  }
}

/**
 * HU-INV-03: solo el super-admin con 2FA ve la administración. Sin sesión va a ingresar; cualquier otra
 * cuenta ve "no encontrado" (CA-03.4); sin 2FA configurado, solo la pantalla para configurarlo (CA-03.1).
 * El servidor lo vuelve a comprobar en cada pedido.
 */
export function AdminRoot({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const me = await api.get<MeDto>("/api/v1/panel/me");
      if (!me.user.isSuperAdmin) return setState({ kind: "not-found" });
      if (!me.user.twoFactorEnabled) return setState({ kind: "setup" });
      setState({ kind: "ready", me });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.replace(ingresarAdminHref(pathname));
        return;
      }
      setState({ kind: "error", message: generalMessage(error) });
    }
  }, [router, pathname]);

  useEffect(() => {
    // La sesión se resuelve una vez al entrar; cada pantalla pide sus datos aparte.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state.kind === "loading") return <AdminCargando />;
  if (state.kind === "not-found") return <NoEncontrado />;
  if (state.kind === "error") {
    return (
      <main className="mx-auto w-full max-w-xl p-6">
        <h1 className="sr-only">Administración</h1>
        <ErrorCarga mensaje={state.message} onRetry={() => void load()} />
      </main>
    );
  }
  if (state.kind === "setup") {
    return (
      <AdminMarco>
        <main id="contenido" className="admin-cuerpo max-w-xl" tabIndex={-1}>
          <ConfigurarDosPasos onDone={() => void load()} />
        </main>
      </AdminMarco>
    );
  }
  return (
    <AdminMarco nav={<AdminNav pathname={pathname} />}>
      <main id="contenido" className="admin-cuerpo" tabIndex={-1}>
        {children}
      </main>
    </AdminMarco>
  );
}

const NAV = [
  { href: "/admin", label: "Pedidos de acceso" },
  { href: "/admin/invitaciones", label: "Invitaciones" },
];

function AdminNav({ pathname }: { pathname: string }) {
  return (
    <nav className="admin-nav" aria-label="Secciones">
      {NAV.map((item) => (
        <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function AdminMarco({ nav, children }: { nav?: ReactNode; children: ReactNode }) {
  const [leaving, setLeaving] = useState(false);
  return (
    <div className="admin">
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header className="admin-cabecera">
        <div className="admin-cabecera__fila">
          <Link href="/admin" className="wordmark">
            BENi
          </Link>
          <span className="admin-cabecera__rol t-caption">Administración</span>
          <button
            type="button"
            className="btn btn--borde"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true);
              try {
                await authApi.signOut();
              } finally {
                window.location.assign(new URL("/ingresar", window.location.origin).href);
              }
            }}
          >
            <Icono icon={LogOut} />
            {leaving ? "Cerrando sesión…" : "Cerrar sesión"}
          </button>
        </div>
        {nav ?? <div className="h-2" />}
      </header>
      {children}
    </div>
  );
}

/** CA-03.4: quien no es super-admin no ve nada de la administración, ni siquiera que existe. */
function NoEncontrado() {
  return (
    <main className="publica-contenedor publica-contenedor--centro">
      <div className="tarjeta estado">
        <div className="estado__icono">
          <Icono icon={SearchX} />
        </div>
        <h1 className="text-subheading font-medium">No encontramos esta página</h1>
        <p>Revisá que la dirección esté bien escrita.</p>
      </div>
    </main>
  );
}
