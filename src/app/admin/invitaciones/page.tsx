import type { Metadata } from "next";
import { Invitaciones } from "./invitaciones";

export const metadata: Metadata = { title: "Invitaciones · BENi" };

export default function InvitacionesPage() {
  return <Invitaciones />;
}
