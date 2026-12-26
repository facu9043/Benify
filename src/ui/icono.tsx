import type { LucideIcon } from "lucide-react";

export const STROKE = 1.75;

/** Ícono decorativo de Lucide. Sin directiva de cliente: lo usan también los componentes de servidor. */
export function Icono({ icon: Icon, small = false, className = "" }: { icon: LucideIcon; small?: boolean; className?: string }) {
  return <Icon aria-hidden="true" focusable="false" strokeWidth={STROKE} className={`icono ${small ? "icono--s" : ""} ${className}`} />;
}
