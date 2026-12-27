"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * DIR-08: el email de soporte llega desde un componente de servidor (`SoporteServidor`) y se usa en los
 * textos "Escribinos" como link `mailto:`. Sin proveedor, el texto queda sin link.
 */
const SoporteContext = createContext<string | null>(null);

export function SoporteProvider({ email, children }: { email: string; children: ReactNode }) {
  return <SoporteContext.Provider value={email}>{children}</SoporteContext.Provider>;
}

export function Escribinos({ children = "Escribinos" }: { children?: ReactNode }) {
  const email = useContext(SoporteContext);
  if (!email) return <>{children}</>;
  return (
    <a className="enlace" href={`mailto:${email}`}>
      {children}
    </a>
  );
}

/** "Tenés un negocio suspendido. Escribinos para resolverlo antes de crear otro." */
export function NegocioSuspendidoAlta() {
  return (
    <>
      Tenés un negocio suspendido. <Escribinos /> para resolverlo antes de crear otro.
    </>
  );
}
