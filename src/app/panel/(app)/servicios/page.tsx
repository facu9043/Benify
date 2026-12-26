import type { Metadata } from "next";
import { SoloDueno } from "../../_componentes/panel-shell";
import { Servicios } from "./servicios";

export const metadata: Metadata = { title: "Servicios · BENi" };

export default function ServiciosPage() {
  return (
    <SoloDueno>
      <Servicios />
    </SoloDueno>
  );
}
