"use client";

import { ArrowRight, CalendarDays, Clock, ClipboardList, Palette } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icono } from "@/ui/components";
import { Encabezado } from "../../_componentes/panel-shell";
import { usePanel } from "../../_componentes/panel-context";
import { Proximamente } from "../../_componentes/proximamente";

const STEPS = [
  { href: "/panel/pagina", icon: Palette, title: "Elegí el color y subí tu logo", text: "Es lo primero que ven tus clientes." },
  { href: "/panel/servicios", icon: ClipboardList, title: "Cargá tus servicios", text: "Nombre, duración y precio de cada uno." },
  { href: "/panel/horarios", icon: Clock, title: "Definí tus horarios", text: "Los días y horas en que atendés." },
];

export function Agenda() {
  const { isOwner, membership } = usePanel();
  const bienvenida = useSearchParams().get("bienvenida") === "1";
  return (
    <>
      <Encabezado titulo={isOwner ? "Agenda" : "Mi agenda"} />
      {bienvenida ? (
        <p className="msj-ok mb-5" role="status">
          ¡Listo! {membership.businessName} ya tiene su página.
        </p>
      ) : null}
      <Proximamente icon={CalendarDays} titulo="La agenda llega pronto">
        Acá vas a ver los turnos del día y de la semana, marcar quién vino y cargar turnos a mano.
      </Proximamente>
      {isOwner ? (
        <section aria-labelledby="pasos" className="mt-8">
          <h2 id="pasos" className="text-subheading font-semibold">
            Mientras tanto, prepará tu página
          </h2>
          <ol className="tarjeta tarjeta--lista lista-filas mt-3">
            {STEPS.map((step, index) => (
              <li key={step.href}>
                <Link href={step.href} className="flex min-h-[64px] items-center gap-4 px-5 py-3 hover:bg-surface-alt">
                  <span className="num grid h-8 w-8 flex-none place-items-center rounded-pill bg-canvas font-semibold" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body-lg font-medium">{step.title}</span>
                    <span className="text-small t-muted">{step.text}</span>
                  </span>
                  <Icono icon={ArrowRight} className="t-muted" />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
