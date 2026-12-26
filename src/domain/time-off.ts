/** Quién mira o borra un bloqueo: usuario de la sesión y su membresía en el negocio activo. */
export interface TimeOffViewer {
  userId: string;
  role: "dueno" | "profesional";
  professionalId: string | null;
}

/**
 * DIR-02: el dueño borra cualquiera; el profesional, solo los de su agenda que cargó él mismo. Un
 * bloqueo sin autor (anterior a `created_by`) solo lo borra el dueño. La usan el DELETE y el
 * `canDelete` de los listados. El negocio suspendido (solo lectura) es un control aparte.
 */
export function canDeleteTimeOff(
  viewer: TimeOffViewer,
  block: { professionalId: string | null; createdBy: string | null },
): boolean {
  if (viewer.role === "dueno") return true;
  return (
    viewer.professionalId !== null &&
    block.professionalId === viewer.professionalId &&
    block.createdBy === viewer.userId
  );
}
