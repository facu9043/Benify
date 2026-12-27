"use client";

import { ArrowLeftRight, ExternalLink, LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Icono } from "@/ui/components";
import { NegocioSuspendidoAlta } from "@/ui/soporte";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado, navFor, signOut } from "../../_componentes/panel-shell";

export function Mas() {
  const { me, membership, isOwner } = usePanel();
  const [leaving, setLeaving] = useState(false);
  const items = navFor(isOwner).filter((item) => !item.tab);
  return (
    <>
      <Encabezado titulo="Más opciones" />
      {items.length > 0 ? (
        <nav aria-label="Otras secciones">
          <ul className="tarjeta tarjeta--lista lista-filas lista-mas">
            {items.map((item) => (
              <li key={item.href}>
                <Link href={item.href}>
                  <Icono icon={item.icon} />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <h2 className="t-caption mt-6 mb-2 px-1">Tu página</h2>
      <ul className="tarjeta tarjeta--lista lista-mas">
        <li>
          <a href={`/${membership.slug}`} target="_blank" rel="noopener">
            <Icono icon={ExternalLink} />
            <span className="truncate">/{membership.slug}</span>
            <span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
        </li>
      </ul>
      <h2 className="t-caption mt-6 mb-2 px-1">Tu cuenta</h2>
      <ul className="tarjeta tarjeta--lista lista-filas lista-mas">
        <li>
          <p className="px-5 py-3">
            <b className="block font-medium">{me.user.name}</b>
            <span className="text-small t-muted break-all">{me.user.email}</span>
          </p>
        </li>
        {me.memberships.length > 1 ? (
          <li>
            <Link href="/panel/elegir">
              <Icono icon={ArrowLeftRight} />
              Cambiar de negocio
            </Link>
          </li>
        ) : null}
        {me.canCreateBusiness ? (
          <li>
            <Link href="/panel/alta">
              <Icono icon={Plus} />
              Crear otro negocio
            </Link>
          </li>
        ) : me.createBlockedReason === "invitation_required" ? null : (
          <li>
            <p className="px-5 py-3 text-small">
              <NegocioSuspendidoAlta />
            </p>
          </li>
        )}
        <li>
          <button
            type="button"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              void signOut();
            }}
          >
            <Icono icon={LogOut} />
            {leaving ? "Cerrando sesión…" : "Cerrar sesión"}
          </button>
        </li>
      </ul>
    </>
  );
}
