import type { Metadata } from "next";
import { Clientes } from "./clientes";

export const metadata: Metadata = { title: "Clientes · BENi" };

export default function ClientesPage() {
  return <Clientes />;
}
