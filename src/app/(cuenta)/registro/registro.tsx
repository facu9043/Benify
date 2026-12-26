"use client";

import { useSearchParams } from "next/navigation";
import { professionalInvitationToken } from "@/ui/auth";
import { safeNextPath } from "@/ui/format";
import { RegistroForm } from "./registro-form";
import { SolicitarAcceso } from "./solicitar-acceso";

/**
 * El registro está cerrado (D-61): sin una invitación de profesional en `siguiente`, `/registro` es
 * "Solicitar acceso" (HU-INV-02). Con ella, el profesional crea su cuenta con el token del link (D-62).
 */
export function Registro() {
  const params = useSearchParams();
  const rawNext = params.get("siguiente");
  const siguiente = rawNext ? safeNextPath(rawNext, "") || null : null;
  const token = professionalInvitationToken(siguiente);
  return token && siguiente ? <RegistroForm siguiente={siguiente} invitationToken={token} /> : <SolicitarAcceso />;
}
