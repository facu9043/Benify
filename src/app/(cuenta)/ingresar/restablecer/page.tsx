import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { Restablecer } from "./restablecer";

export const metadata: Metadata = { title: "Restablecer la contraseña · BENi", robots: { index: false } };

export default function RestablecerPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <Restablecer />
    </Suspense>
  );
}
