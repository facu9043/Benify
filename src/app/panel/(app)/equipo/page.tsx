import type { Metadata } from "next";
import { SoloDueno } from "../../_componentes/panel-shell";
import { Equipo } from "./equipo";

export const metadata: Metadata = { title: "Equipo · BENi" };

export default function EquipoPage() {
  return (
    <SoloDueno>
      <Equipo />
    </SoloDueno>
  );
}
