import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { AdminCargando, AdminRoot } from "./_componentes/admin-root";

// SEG-INV-06: sin título propio; la cáscara estática es la misma para cualquiera (ver `admin-root.tsx`).
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AdminCargando />}>
      <AdminRoot>{children}</AdminRoot>
    </Suspense>
  );
}
