import type { Metadata } from "next";
import { FichaCliente } from "./ficha";

export const metadata: Metadata = { title: "Cliente · BENi" };

export default function FichaClientePage() {
  return <FichaCliente />;
}
