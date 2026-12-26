import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CuentaShell } from "@/ui/cuenta-shell";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function SinNegocioLayout({ children }: { children: ReactNode }) {
  return <CuentaShell>{children}</CuentaShell>;
}
