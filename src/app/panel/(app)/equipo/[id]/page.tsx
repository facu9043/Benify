import type { Metadata } from "next";
import { SoloDueno } from "../../../_componentes/panel-shell";
import { Profesional } from "./profesional";

export const metadata: Metadata = { title: "Profesional · BENi" };

export default function ProfesionalPage() {
  return (
    <SoloDueno>
      <Profesional />
    </SoloDueno>
  );
}
