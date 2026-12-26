import type { Metadata } from "next";
import { Horarios } from "./horarios";

export const metadata: Metadata = { title: "Horarios · BENi" };

export default function HorariosPage() {
  return <Horarios />;
}
