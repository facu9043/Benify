import type { Metadata } from "next";
import { Agenda } from "./agenda";

export const metadata: Metadata = { title: "Agenda · BENi" };

export default function AgendaPage() {
  return <Agenda />;
}
