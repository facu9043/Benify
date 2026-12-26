import type { Metadata } from "next";
import { Mas } from "./mas";

export const metadata: Metadata = { title: "Más · BENi" };

export default function MasPage() {
  return <Mas />;
}
