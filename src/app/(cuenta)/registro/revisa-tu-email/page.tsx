import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { RevisaTuEmail } from "./revisa-tu-email";

export const metadata: Metadata = { title: "Revisá tu email · BENi", robots: { index: false } };

export default function RevisaTuEmailPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <RevisaTuEmail />
    </Suspense>
  );
}
