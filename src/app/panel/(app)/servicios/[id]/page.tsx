import type { Metadata } from "next";
import { SoloDueno } from "../../../_componentes/panel-shell";
import { ServicioEditor } from "../servicio-editor";

export const metadata: Metadata = { title: "Servicio · BENi" };

export default function ServicioPage() {
  return (
    <SoloDueno>
      <ServicioEditor editar />
    </SoloDueno>
  );
}
