import type { Metadata } from "next";
import { Suspense } from "react";
import { Gestion, GestionCargando } from "./gestion";

/** F15: sin datos en el servidor. El título es fijo para que el negocio no quede en el historial ni en pestañas compartidas. */
export const metadata: Metadata = {
  title: "Tu turno · BENi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function GestionPage() {
  return (
    <Suspense fallback={<GestionCargando />}>
      <Gestion />
    </Suspense>
  );
}
