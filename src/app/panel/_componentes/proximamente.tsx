import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Lugar reservado para secciones de etapas siguientes. */
export function Proximamente({ icon: Icon, titulo, children }: { icon: LucideIcon; titulo: string; children: ReactNode }) {
  return (
    <div className="proximamente flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:gap-5">
      <span className="estado__icono m-0 bg-paper">
        <Icon aria-hidden="true" focusable="false" strokeWidth={1.75} className="icono" />
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-subheading font-semibold">{titulo}</span>
          <span className="badge badge--borde">Próximamente</span>
        </p>
        <p className="t-muted mt-1 max-w-[60ch]">{children}</p>
      </div>
    </div>
  );
}
