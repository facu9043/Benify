"use client";

import { Ban, CircleCheck, Clock, RotateCw, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { AuditSnapshotDto } from "@/contracts/admin";
import type { SubscriptionState } from "@/domain/subscription-state";
import { daysLeftText, displayDay } from "@/domain/subscription-state";
import { Aviso, Icono } from "@/ui/components";
import { businessDay } from "@/ui/format";
import { Insignia } from "./admin-ui";

/** Spec §4.2: cada estado con ícono y palabra; el color nunca es la única señal. */
const ESTADOS: Record<SubscriptionState, { texto: string; icon: LucideIcon; tipo: "solida" | "suave" | "borde" | "alerta" }> = {
  prueba: { texto: "En prueba", icon: Clock, tipo: "borde" },
  activa: { texto: "Activa", icon: CircleCheck, tipo: "suave" },
  prueba_vencida: { texto: "Prueba vencida", icon: TriangleAlert, tipo: "alerta" },
  vencida: { texto: "Vencida", icon: TriangleAlert, tipo: "alerta" },
  suspendida: { texto: "Suspendida", icon: Ban, tipo: "solida" },
};

export const NO_BLOQUEA = "Sigue funcionando: el vencimiento no bloquea.";
export const ERROR_GUARDAR = "No pudimos guardar. Probá de nuevo.";

export function textoEstado(state: string): string {
  return state in ESTADOS ? ESTADOS[state as SubscriptionState].texto : state;
}

export function EstadoSuscripcion({ state }: { state: SubscriptionState }) {
  const { texto, icon, tipo } = ESTADOS[state];
  return (
    <Insignia icon={icon} tipo={tipo}>
      {texto}
    </Insignia>
  );
}

export const venceTexto = (currentEnd: string, daysLeft: number) => `Vence el ${displayDay(currentEnd)} · ${daysLeftText(daysLeft)}`;

export const esVencida = (state: SubscriptionState) => state === "prueba_vencida" || state === "vencida";

/** Día argentino de un instante, como dd/mm/aaaa. */
export const diaDe = (iso: string) => displayDay(businessDay(new Date(iso)));

/** Antes o después de un registro de auditoría, sin códigos internos. */
export function Instantanea({ valor }: { valor: AuditSnapshotDto | null }) {
  if (!valor) return <span className="t-muted">—</span>;
  const partes: string[] = [];
  if (valor.state) partes.push(textoEstado(valor.state));
  if (valor.currentEnd) partes.push(`vence el ${displayDay(valor.currentEnd)}`);
  if (valor.email) partes.push(valor.email);
  if (valor.status) partes.push(valor.status);
  if (valor.method || valor.path) partes.push(`${valor.method ?? ""} ${valor.path ?? ""}`.trim());
  if (partes.length === 0) return <span className="t-muted">—</span>;
  return <span className="break-words [overflow-wrap:anywhere]">{partes.join(", ")}</span>;
}

export function ErrorConReintento({ titulo, onRetry }: { titulo: string; onRetry: () => void }) {
  return (
    <Aviso
      tipo="error"
      role="alert"
      titulo={titulo}
      accion={
        <button type="button" className="btn btn--borde" onClick={onRetry}>
          <Icono icon={RotateCw} />
          Reintentar
        </button>
      }
    />
  );
}

export function Paginado({
  resumen,
  page,
  pages,
  onPage,
}: {
  resumen: ReactNode;
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  return (
    <nav className="paginado" aria-label="Páginas">
      <p className="resumen-pagina">{resumen}</p>
      {pages > 1 ? (
        <div className="paginado__botones">
          <button type="button" className="btn btn--borde" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Anterior
          </button>
          <button type="button" className="btn btn--borde" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Siguiente
          </button>
        </div>
      ) : null}
    </nav>
  );
}

export function SinCargar({ valor, children }: { valor: string | null | undefined; children?: ReactNode }) {
  if (!valor) return <span className="sin-cargar">Sin cargar</span>;
  return <>{children ?? valor}</>;
}

export function EnlaceListado({ href }: { href: string }) {
  return (
    <Link className="btn btn--borde" href={href}>
      Ver todos los negocios
    </Link>
  );
}

/** Spec 08.3. Una acción que no está en la tabla se muestra como "Otra acción" (08.4). */
const ACCIONES: Record<string, string> = {
  "business.extend": "Extendió el vencimiento",
  "business.suspend": "Suspendió un negocio",
  "business.reactivate": "Reactivó un negocio",
  "owner_invitation.create": "Invitó a un dueño",
  "owner_invitation.resend": "Reenvió una invitación",
  "owner_invitation.cancel": "Canceló una invitación",
  "owner_invitation.accept": "Aceptó una invitación",
  "access_request.invite": "Invitó desde un pedido",
  "access_request.discard": "Descartó un pedido",
  "super_admin.create": "Creó el super-admin",
  "admin.access_denied": "Intento denegado",
};

export const textoAccion = (action: string) => (Object.hasOwn(ACCIONES, action) ? ACCIONES[action]! : "Otra acción");

export const quien = (actor: { name: string; email: string } | null) => (actor ? actor.name || actor.email : "Sin sesión");
