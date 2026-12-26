import type { Metadata } from "next";
import { Pedidos } from "./pedidos";

export const metadata: Metadata = { title: "Pedidos de acceso · BENi" };

export default function PedidosPage() {
  return <Pedidos />;
}
