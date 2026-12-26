import type { Metadata } from "next";
import { Users } from "lucide-react";
import { Encabezado } from "../../_componentes/panel-shell";
import { Proximamente } from "../../_componentes/proximamente";

export const metadata: Metadata = { title: "Clientes · BENi" };

export default function ClientesPage() {
  return (
    <>
      <Encabezado titulo="Clientes" />
      <Proximamente icon={Users} titulo="Tus clientes, en un solo lugar">
        Cuando empiecen a reservar, acá vas a ver a cada cliente con su teléfono y sus turnos anteriores.
      </Proximamente>
    </>
  );
}
