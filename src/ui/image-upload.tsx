"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { api, generalMessage } from "./api";
import { Aviso, Icono, MensajeOk } from "./components";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Subida de una imagen (PUT multipart) y borrado (DELETE). El servidor valida por bytes y reprocesa;
 * acá solo se avisa antes de mandar algo que seguro se rechaza.
 */
export function ImageUpload({
  endpoint,
  url,
  onChange,
  preview,
  label,
  help,
  disabled = false,
}: {
  endpoint: string;
  url: string | null;
  onChange: (url: string | null) => void;
  preview: (url: string | null) => ReactNode;
  label: string;
  help: string;
  disabled?: boolean;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"subiendo" | "quitando" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    setOk(null);
    if (!TYPES.includes(file.type)) return setError("Ese archivo no es una imagen JPG, PNG o WebP.");
    if (file.size > MAX_BYTES) return setError("La imagen pesa más de 2 MB. Elegí una más liviana.");
    setPending("subiendo");
    try {
      const result = await api.upload<{ url: string }>(endpoint, file);
      onChange(result.url);
      setOk("Listo, ya se ve en tu página.");
    } catch (e) {
      setError(generalMessage(e));
    } finally {
      setPending(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setError(null);
    setOk(null);
    setPending("quitando");
    try {
      await api.del(endpoint);
      onChange(null);
      setOk("La quitamos.");
    } catch (e) {
      setError(generalMessage(e));
    } finally {
      setPending(null);
    }
  }

  const busy = pending !== null || disabled;

  return (
    <div className="flex flex-col gap-3">
      {preview(url)}
      <p className="ayuda" id={`${inputId}-ayuda`}>
        {help}
      </p>
      {error ? (
        <Aviso tipo="error" role="alert">
          {error}
        </Aviso>
      ) : null}
      {ok ? <MensajeOk>{ok}</MensajeOk> : null}
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="subir-archivo sr-only"
          disabled={busy}
          aria-describedby={`${inputId}-ayuda`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <label htmlFor={inputId} className={`btn btn--borde ${busy ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
          <Icono icon={ImageUp} />
          {pending === "subiendo" ? "Subiendo…" : url ? `Cambiar ${label}` : `Subir ${label}`}
        </label>
        {url ? (
          <button type="button" className="btn btn--texto-peligro" onClick={remove} disabled={busy}>
            <Icono icon={Trash2} />
            {pending === "quitando" ? "Quitando…" : `Quitar ${label}`}
          </button>
        ) : null}
      </div>
    </div>
  );
}
