import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { AdminCargando, AdminRoot } from "./_componentes/admin-root";

export const metadata: Metadata = { title: "Administración · BENi", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AdminCargando />}>
      <AdminRoot>{children}</AdminRoot>
    </Suspense>
  );
}
