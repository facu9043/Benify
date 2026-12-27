"use client";

import {
  Ban,
  CalendarDays,
  ChevronsUpDown,
  ClipboardList,
  Clock,
  ExternalLink,
  LogOut,
  Menu,
  Palette,
  Settings,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { authApi } from "@/ui/auth";
import { Aviso, Icono } from "@/ui/components";
import { Escribinos } from "@/ui/soporte";
import { initials } from "@/ui/format";
import { Campanita } from "./campanita";
import { usePanel } from "./panel-context";

interface NavItem {
  href: string;
  label: string;
  tab?: string;
  icon: LucideIcon;
}

const OWNER_NAV: NavItem[] = [
  { href: "/panel/agenda", label: "Agenda", tab: "Agenda", icon: CalendarDays },
  { href: "/panel/clientes", label: "Clientes", tab: "Clientes", icon: Users },
  { href: "/panel/servicios", label: "Servicios", tab: "Servicios", icon: ClipboardList },
  { href: "/panel/horarios", label: "Horarios", icon: Clock },
  { href: "/panel/bloqueos", label: "Bloqueos y feriados", icon: Ban },
  { href: "/panel/equipo", label: "Equipo", icon: UserCheck },
  { href: "/panel/pagina", label: "Mi página y color", icon: Palette },
  { href: "/panel/configuracion", label: "Configuración", icon: Settings },
];

/** D-41: el profesional ve su agenda, su horario y sus bloqueos. Lo demás no se muestra. */
const PRO_NAV: NavItem[] = [
  { href: "/panel/agenda", label: "Mi agenda", tab: "Agenda", icon: CalendarDays },
  { href: "/panel/horarios", label: "Mi horario", tab: "Horario", icon: Clock },
  { href: "/panel/bloqueos", label: "Mis bloqueos", tab: "Bloqueos", icon: Ban },
];

export function navFor(isOwner: boolean) {
  return isOwner ? OWNER_NAV : PRO_NAV;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export async function signOut() {
  try {
    await authApi.signOut();
  } finally {
    window.location.assign(new URL("/ingresar", window.location.origin).href);
  }
}

export function PanelShell({ children }: { children: ReactNode }) {
  const { me, membership, isOwner, readOnly } = usePanel();
  const pathname = usePathname();
  const nav = navFor(isOwner);
  const tabs = nav.filter((item) => item.tab);
  const [leaving, setLeaving] = useState(false);
  const several = me.memberships.length > 1;
  const enMas = pathname === "/panel/mas";

  return (
    <div className="app">
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <aside className="app-lateral" aria-label="Menú del panel">
        <div className="app-lateral__interior">
          <Link className="selector-negocio" href="/panel/elegir">
            <span className="avatar avatar--neutro" aria-hidden="true">
              {initials(membership.businessName)}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate font-medium">{membership.businessName}</b>
              <span className="text-small t-muted">{several ? "Cambiar de negocio" : "Tus negocios"}</span>
            </span>
            <Icono icon={ChevronsUpDown} small className="t-muted" />
          </Link>
          <nav className="nav-lateral" aria-label="Secciones">
            <ul className="mt-3 flex flex-col gap-0.5">
              {nav.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
                    <Icono icon={item.icon} />
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="grupo t-caption">Tu página</p>
            <ul>
              <li>
                <a href={`/${membership.slug}`} target="_blank" rel="noopener">
                  <Icono icon={ExternalLink} />
                  <span className="truncate">/{membership.slug}</span>
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              </li>
            </ul>
          </nav>
          <div className="pie-lateral flex items-center gap-2.5 p-2">
            <span className="avatar avatar--neutro h-8 w-8 text-caption" aria-hidden="true">
              {initials(me.user.name)}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate font-medium">{me.user.name}</b>
              <span className="text-small t-muted block truncate">{isOwner ? "Dueño" : "Profesional"}</span>
            </span>
            <button
              type="button"
              className="btn btn--icono btn--sec"
              aria-label="Cerrar sesión"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                void signOut();
              }}
            >
              <Icono icon={LogOut} />
            </button>
          </div>
        </div>
      </aside>

      <header className={`app-cabecera${isOwner ? " app-cabecera--avisos" : ""}`}>
        <span className="avatar avatar--neutro avatar--cuadrado solo-movil h-8 w-8 text-caption" aria-hidden="true">
          {initials(membership.businessName)}
        </span>
        <span className="titulo solo-movil">{membership.businessName}</span>
        {isOwner ? <Campanita key={membership.businessId} /> : null}
        <Link className="btn btn--icono btn--sec solo-movil" href="/panel/mas" aria-label="Más opciones" aria-current={enMas ? "page" : undefined}>
          <Icono icon={Menu} />
        </Link>
      </header>

      <main id="contenido" className="app-cuerpo" tabIndex={-1}>
        {readOnly ? (
          <div className="mb-5">
            <Aviso role="status">
              <p className="text-body">
                Tu negocio está suspendido: podés ver {isOwner ? "la agenda y los clientes" : "tu agenda"}, pero no hacer
                cambios. <Escribinos />.
              </p>
            </Aviso>
          </div>
        ) : null}
        {children}
      </main>

      <nav className="app-tabs" aria-label="Secciones">
        {tabs.map((item) => (
          <Link key={item.href} href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
            <Icono icon={item.icon} />
            {item.tab}
          </Link>
        ))}
        <Link
          href="/panel/mas"
          aria-current={enMas ? "page" : undefined}
          className={!enMas && !tabs.some((t) => isActive(pathname, t.href)) ? "activo" : undefined}
        >
          <Icono icon={Menu} />
          Más
        </Link>
      </nav>
    </div>
  );
}

export function SoloDueno({ children }: { children: ReactNode }) {
  const { isOwner } = usePanel();
  if (isOwner) return <>{children}</>;
  return (
    <div className="tarjeta">
      <h1 className="text-heading-sm">Esta sección es del dueño del negocio</h1>
      <p className="t-muted mt-2">Desde tu cuenta podés ver tu agenda y manejar tu horario y tus bloqueos.</p>
      <Link className="btn btn--tinta mt-4" href="/panel/horarios">
        Ir a mi horario
      </Link>
    </div>
  );
}

export function Encabezado({ titulo, bajada, acciones }: { titulo: string; bajada?: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-heading-sm">{titulo}</h1>
        {bajada ? <p className="t-muted mt-1 max-w-[62ch]">{bajada}</p> : null}
      </div>
      {acciones ? <div className="flex flex-wrap gap-2">{acciones}</div> : null}
    </div>
  );
}
