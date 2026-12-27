import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { SoporteServidor } from "@/ui/soporte-servidor";
import { AltaNegocio } from "./alta-negocio";

export const metadata: Metadata = { title: "Tu negocio · BENi" };

export default function AltaPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <SoporteServidor>
        <AltaNegocio />
      </SoporteServidor>
    </Suspense>
  );
}
