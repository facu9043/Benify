import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { RegistroForm } from "./registro-form";

export const metadata: Metadata = { title: "Crear tu cuenta · BENi" };

export default function RegistroPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <RegistroForm />
    </Suspense>
  );
}
