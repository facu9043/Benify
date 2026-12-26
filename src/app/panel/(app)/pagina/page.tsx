import type { Metadata } from "next";
import { SoloDueno } from "../../_componentes/panel-shell";
import { Pagina } from "./pagina";

export const metadata: Metadata = { title: "Mi página y color · BENi" };

export default function PaginaPage() {
  return (
    <SoloDueno>
      <Pagina />
    </SoloDueno>
  );
}
