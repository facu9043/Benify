import type { Metadata } from "next";
import { SoloDueno } from "../../_componentes/panel-shell";
import { Configuracion } from "./configuracion";

export const metadata: Metadata = { title: "Configuración · BENi" };

export default function ConfiguracionPage() {
  return (
    <SoloDueno>
      <Configuracion />
    </SoloDueno>
  );
}
