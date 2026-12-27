import { connection } from "next/server";
import type { ReactNode } from "react";
import { supportEmail } from "@/config/support";
import { SoporteProvider } from "./soporte";

/** Lee `SUPPORT_EMAIL` en cada pedido (no en el build) y se lo pasa a los componentes de cliente. Va dentro de un Suspense. */
export async function SoporteServidor({ children }: { children: ReactNode }) {
  await connection();
  return <SoporteProvider email={supportEmail()}>{children}</SoporteProvider>;
}
