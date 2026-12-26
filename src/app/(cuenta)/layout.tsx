import type { ReactNode } from "react";
import { CuentaShell } from "@/ui/cuenta-shell";

export default function CuentaLayout({ children }: { children: ReactNode }) {
  return <CuentaShell>{children}</CuentaShell>;
}
