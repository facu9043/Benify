import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { ElegirNegocio } from "./elegir-negocio";

export const metadata: Metadata = { title: "Elegí un negocio · BENi" };

export default function ElegirPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <ElegirNegocio />
    </Suspense>
  );
}
