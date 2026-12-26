import Link from "next/link";
import type { ReactNode } from "react";

/** Marco de las pantallas de cuenta: neutro, una columna, sin marca de ningún negocio. */
export function CuentaShell({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="cuenta">
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header className="cuenta__marca">
        <Link href="/" className="wordmark">
          BENi
        </Link>
        {aside}
      </header>
      <main id="contenido" className="cuenta__cuerpo entrar">
        {children}
      </main>
    </div>
  );
}
