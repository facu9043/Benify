import type { PanelViewer } from "@/domain/panel-permissions";
import type { MembershipContext } from "../http/guards";

export interface PanelContext {
  businessId: string;
  viewer: PanelViewer;
}

export const panelContext = ({ businessId, user, role, professionalId, suspended }: MembershipContext): PanelContext => ({
  businessId,
  viewer: { userId: user.id, role, professionalId, suspended },
});
