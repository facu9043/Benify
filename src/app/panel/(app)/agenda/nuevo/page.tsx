import type { Metadata } from "next";
import { NuevoTurno } from "./nuevo-turno";

export const metadata: Metadata = { title: "Nuevo turno · BENi" };

export default function NuevoTurnoPage() {
  return <NuevoTurno />;
}
