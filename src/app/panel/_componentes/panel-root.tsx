"use client";

import type { ReactNode } from "react";
import { Cargando, ErrorCarga } from "@/ui/components";
import { PanelProvider } from "./panel-context";
import { PanelShell } from "./panel-shell";

export function PanelCargando() {
  return (
    <div className="mx-auto w-full max-w-xl p-6">
      <Cargando texto="Abriendo tu panel…" />
    </div>
  );
}

export function PanelRoot({ children }: { children: ReactNode }) {
  return (
    <PanelProvider
      loading={<PanelCargando />}
      failed={(message, retry) => (
        <main className="mx-auto w-full max-w-xl p-6">
          <h1 className="sr-only">Panel</h1>
          <ErrorCarga mensaje={message} onRetry={retry} />
        </main>
      )}
    >
      <PanelShell>{children}</PanelShell>
    </PanelProvider>
  );
}
