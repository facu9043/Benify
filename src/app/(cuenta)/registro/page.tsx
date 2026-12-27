import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { Registro } from "./registro";

export const metadata: Metadata = { title: "Solicitar acceso · BENi" };

export default function RegistroPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <Registro />
    </Suspense>
  );
}
