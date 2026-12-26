"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { MeDto } from "@/contracts/business";
import { api, ApiError, generalMessage } from "@/ui/api";

export type Membership = MeDto["memberships"][number];

export interface PanelValue {
  me: MeDto;
  membership: Membership;
  isOwner: boolean;
  /** Negocio suspendido: solo lectura (decision K, D-42). */
  readOnly: boolean;
  refresh: () => Promise<void>;
}

const PanelContext = createContext<PanelValue | null>(null);

export function usePanel(): PanelValue {
  const value = useContext(PanelContext);
  if (!value) throw new Error("usePanel fuera de PanelProvider");
  return value;
}

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; me: MeDto; membership: Membership };

export function ingresarHref(pathname: string) {
  return `/ingresar?siguiente=${encodeURIComponent(pathname)}`;
}

/**
 * Resuelve sesión y negocio activo antes de mostrar el panel:
 * sin sesión -> ingresar; sin negocios -> alta; sin negocio activo -> se elige (uno solo: automático).
 */
export function PanelProvider({
  children,
  loading,
  failed,
}: {
  children: ReactNode;
  loading: ReactNode;
  failed: (message: string, retry: () => void) => ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      let me = await api.get<MeDto>("/api/v1/panel/me");
      if (me.memberships.length === 0) {
        router.replace(me.user.isSuperAdmin ? "/admin" : "/panel/alta");
        return;
      }
      let membership = me.memberships.find((m) => m.businessId === me.activeBusinessId);
      if (!membership) {
        if (me.memberships.length > 1) {
          router.replace(`/panel/elegir?siguiente=${encodeURIComponent(pathname)}`);
          return;
        }
        const only = me.memberships[0]!;
        await api.put("/api/v1/panel/active-business", { businessId: only.businessId });
        me = { ...me, activeBusinessId: only.businessId };
        membership = only;
      }
      setState({ kind: "ready", me, membership });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.replace(ingresarHref(pathname));
        return;
      }
      setState({ kind: "error", message: generalMessage(error) });
    }
  }, [router, pathname]);

  useEffect(() => {
    // La sesión se resuelve una vez al entrar al panel; las pantallas piden sus datos aparte.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state.kind === "loading") return <>{loading}</>;
  if (state.kind === "error") {
    return (
      <>
        {failed(state.message, () => {
          setState({ kind: "loading" });
          void load();
        })}
      </>
    );
  }
  const value: PanelValue = {
    me: state.me,
    membership: state.membership,
    isOwner: state.membership.role === "dueno",
    readOnly: state.membership.suspended,
    refresh: load,
  };
  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}
