import type { Metadata } from "next";
import { Suspense } from "react";
import { Cargando } from "@/ui/components";
import { Invitacion } from "./invitacion";

export const metadata: Metadata = {
  title: "Invitación · BENi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InvitacionPage() {
  return (
    <Suspense fallback={<Cargando />}>
      <Invitacion />
    </Suspense>
  );
}
