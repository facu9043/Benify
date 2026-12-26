"use client";

import { Copy, Link2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Icono, MensajeOk } from "./components";

/** URL absoluta del link de gestión: la API devuelve `manageUrl` relativo (`/gestion/{token}`). */
export const linkAbsoluto = (manageUrl: string) => new URL(manageUrl, window.location.origin).href;

/**
 * Link de gestión destacado para guardarlo (F13 y F10): campo de solo lectura con el link completo y
 * "Copiar link". Si el portapapeles no está disponible, deja el texto seleccionado en el campo.
 */
export function LinkParaGuardar({ manageUrl, titulo, conEnlace = true }: { manageUrl: string; titulo: string; conEnlace?: boolean }) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [copiado, setCopiado] = useState<"si" | "no" | null>(null);
  const url = linkAbsoluto(manageUrl);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado("si");
    } catch {
      campo.current?.focus();
      campo.current?.select();
      setCopiado("no");
    }
  };

  return (
    <section className="link-guardar" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="fila font-medium text-body-lg">
        <Icono icon={Link2} />
        {titulo}
      </h2>
      <label className="sr-only" htmlFor={`${id}-link`}>
        Link de tu turno
      </label>
      <input
        ref={campo}
        id={`${id}-link`}
        className="control num link-guardar__campo"
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="pila">
        <button type="button" className="btn btn--marca btn--bloque" onClick={copiar}>
          <Icono icon={Copy} />
          Copiar link
        </button>
        {conEnlace ? (
          <a className="btn btn--borde btn--bloque" href={manageUrl}>
            Ver, cancelar o reprogramar tu turno
          </a>
        ) : null}
      </div>
      <div aria-live="polite">
        {copiado === "si" ? <MensajeOk>Link copiado.</MensajeOk> : null}
        {copiado === "no" ? <p className="text-small">No se pudo copiar solo: el link quedó seleccionado para que lo copies.</p> : null}
      </div>
    </section>
  );
}
