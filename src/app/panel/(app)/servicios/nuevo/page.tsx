import type { Metadata } from "next";
import { SoloDueno } from "../../../_componentes/panel-shell";
import { ServicioEditor } from "../servicio-editor";

export const metadata: Metadata = { title: "Nuevo servicio · BENi" };

export default function NuevoServicioPage() {
  return (
    <SoloDueno>
      <ServicioEditor />
    </SoloDueno>
  );
}
