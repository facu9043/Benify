"use client";

import { Ban, CircleCheck, Clock, MailX, TriangleAlert, UserCheck, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { InvitationState } from "@/contracts/owners";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Icono } from "@/ui/components";
import { formatDateTime } from "@/ui/format";
import { salirYReingresar } from "./admin-root";

export type AdminLoad<T> =
  | { status: "loading" }
  | { status: "error"; message: string; httpStatus: number | null; path: string }
  | { status: "ready"; data: T; path: string };

/**
 * GET de la administración. Un 401 del guard es una sesión que no pasó el segundo factor (B3):
 * se cierra y se vuelve a ingresar. Un 404 o un 403 dejan la pantalla en error, sin datos.
 */
export function useAdminGet<T>(path: string) {
  const pathname = usePathname();
  const [load, setLoad] = useState<AdminLoad<T>>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get<T>(path)
      .then((data) => alive && setLoad({ status: "ready", data, path }))
      .catch((error) => {
        if (!alive) return;
        if (error instanceof ApiError && error.status === 401) return void salirYReingresar(pathname);
        setLoad({ status: "error", message: generalMessage(error), httpStatus: error instanceof ApiError ? error.status : null, path });
      });
    return () => {
      alive = false;
    };
  }, [path, version, pathname]);

  const reload = useCallback((quiet = false) => {
    if (!quiet) setLoad({ status: "loading" });
    setVersion((v) => v + 1);
  }, []);

  return { load, reload };
}

/**
 * POST de la administración. Un 401 es una sesión vencida para admin (más de 12 h, D-64) o sin segundo
 * factor: igual que en las lecturas, se cierra y se vuelve a ingresar. La promesa no se resuelve, así la
 * pantalla queda "enviando" hasta salir y no muestra un error que no corresponde.
 */
export async function adminPost<T = unknown>(path: string, json?: unknown): Promise<T> {
  try {
    return await api.post<T>(path, json);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      void salirYReingresar(window.location.pathname);
      return new Promise<T>(() => {});
    }
    throw error;
  }
}

/** Ventana modal nativa: atrapa el foco, cierra con Escape y devuelve el foco a quien la abrió. */
export function Dialogo({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      opener?.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialogo"
      aria-labelledby={`${id}-titulo`}
      onCancel={(event) => {
        event.preventDefault();
        onCerrar();
      }}
    >
      <h2 id={`${id}-titulo`} className="text-subheading font-semibold">
        {titulo}
      </h2>
      <div className="mt-3 flex flex-col gap-4">{children}</div>
    </dialog>
  );
}

export function Fecha({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="num">
      {formatDateTime(new Date(iso))}
    </time>
  );
}

export function Insignia({ icon, tipo, children }: { icon: LucideIcon; tipo: "solida" | "suave" | "borde" | "alerta"; children: ReactNode }) {
  return (
    <span className={`badge badge--${tipo}`}>
      <Icono icon={icon} />
      {children}
    </span>
  );
}

export function YaTieneCuenta() {
  return (
    <Insignia icon={UserCheck} tipo="suave">
      Ya tiene cuenta
    </Insignia>
  );
}

export function EstadoInvitacion({ status, sendStatus }: { status: InvitationState; sendStatus?: "enviado" | "fallido" }) {
  if (sendStatus === "fallido" && (status === "pendiente" || status === "vencida")) {
    return (
      <Insignia icon={MailX} tipo="alerta">
        No se pudo enviar
      </Insignia>
    );
  }
  switch (status) {
    case "pendiente":
      return (
        <Insignia icon={Clock} tipo="borde">
          Pendiente
        </Insignia>
      );
    case "vencida":
      return (
        <Insignia icon={TriangleAlert} tipo="alerta">
          Vencida
        </Insignia>
      );
    case "aceptada":
      return (
        <Insignia icon={CircleCheck} tipo="solida">
          Aceptada
        </Insignia>
      );
    case "cancelada":
      return (
        <Insignia icon={Ban} tipo="borde">
          Cancelada
        </Insignia>
      );
  }
}

/** Mensajes comunes de las acciones de invitar y reenviar (CA-06.3, 06.4, 07.3, 07.5, 07.6). */
export function invitationErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "INVITATION_EXISTS":
        return "Ya hay una invitación para ese email. Podés reenviarla desde Invitaciones pendientes.";
      case "ALREADY_OWNER":
        return "Ya hay una cuenta con ese email.";
      case "ALREADY_RESOLVED":
        return "Ese pedido ya se resolvió.";
      case "NOT_PENDING":
        return "Esa invitación ya no está pendiente.";
      case "EMAIL_FAILED":
        return "No pudimos enviar el email. Probá reenviar.";
    }
  }
  return generalMessage(error);
}

export const RESEND_LIMIT_MESSAGE = "Ya enviamos un email hace poco. Esperá unos minutos para reenviar.";
export const HAS_ACCOUNT_NOTE = "Ese email ya tiene una cuenta. Va a aceptar ingresando con su contraseña.";
export const INVITE_NOTE = "Le llega un email para crear su cuenta. El link vence en 24 horas.";
