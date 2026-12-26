import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { IngresarForm } from "./ingresar-form";

export const metadata: Metadata = { title: "Ingresar · BENi" };

export default function IngresarPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <IngresarForm />
    </Suspense>
  );
}
