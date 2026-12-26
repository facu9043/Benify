import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { brandStyle } from "@/ui/brand";
import { cargarPagina } from "../datos";
import { Reserva, ReservaCargando } from "./reserva";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[slug]/reservar">): Promise<Metadata> {
  const { slug } = await params;
  const datos = await cargarPagina(slug);
  if (!datos) return { title: "No encontramos este negocio · BENi", robots: { index: false, follow: false } };
  return {
    title: `Reservar turno · ${datos.negocio.name}`,
    description: `Elegí servicio, día y hora en ${datos.negocio.name}. Sin crear una cuenta.`,
    robots: { index: false, follow: true },
  };
}

export default async function ReservarPage({ params }: PageProps<"/[slug]/reservar">) {
  const { slug } = await params;
  const datos = await cargarPagina(slug);
  if (!datos) notFound();
  const { negocio } = datos;
  if (negocio.slug !== slug) permanentRedirect(`/${negocio.slug}/reservar`);

  return (
    <div
      className="publica publica--flujo"
      style={brandStyle({ brand: negocio.brand.brandColor, brandForeground: negocio.brand.brandForeground, brandStrong: negocio.brand.brandStrong })}
    >
      <Suspense fallback={<ReservaCargando negocio={negocio} />}>
        <Reserva negocio={negocio} />
      </Suspense>
    </div>
  );
}
