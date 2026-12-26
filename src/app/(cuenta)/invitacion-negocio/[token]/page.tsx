import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { InvitacionNegocio } from "./invitacion-negocio";

export const metadata: Metadata = {
  title: "Invitación a BENi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InvitacionNegocioPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <InvitacionNegocio />
    </Suspense>
  );
}
