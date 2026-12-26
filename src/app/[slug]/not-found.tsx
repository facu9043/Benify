import { Store } from "lucide-react";
import { Icono } from "@/ui/icono";

/** Dirección que no existe: sin color de marca, para no revelar ningún negocio (decisión 21). */
export default function NegocioNoEncontrado() {
  return (
    <main className="publica-contenedor publica-contenedor--centro">
      <div className="tarjeta estado">
        <div className="estado__icono">
          <Icono icon={Store} />
        </div>
        <h1 className="text-subheading font-medium">No encontramos este negocio</h1>
        <p>Revisá que la dirección esté bien escrita. Si te pasaron el link, pedilo de nuevo.</p>
      </div>
      <p className="pie-publico">Turnos online con BENi</p>
    </main>
  );
}
