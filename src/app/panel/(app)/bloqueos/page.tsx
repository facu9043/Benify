import type { Metadata } from "next";
import { Bloqueos } from "./bloqueos";

export const metadata: Metadata = { title: "Bloqueos · BENi" };

export default function BloqueosPage() {
  return <Bloqueos />;
}
