import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { SoporteServidor } from "@/ui/soporte-servidor";
import { PanelCargando, PanelRoot } from "../_componentes/panel-root";

export const metadata: Metadata = { title: "Panel · BENi", robots: { index: false, follow: false } };

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<PanelCargando />}>
      <SoporteServidor>
        <PanelRoot>{children}</PanelRoot>
      </SoporteServidor>
    </Suspense>
  );
}
