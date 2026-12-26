import type { ProfessionalDto } from "@/contracts/professionals";
import { initials } from "@/ui/format";

export function AvatarProfesional({ pro, size = 40 }: { pro: Pick<ProfessionalDto, "displayName" | "photoUrl">; size?: number }) {
  return (
    <span className="avatar avatar--neutro" style={{ width: size, height: size }} aria-hidden="true">
      {pro.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pro.photoUrl} alt="" width={size} height={size} />
      ) : (
        initials(pro.displayName)
      )}
    </span>
  );
}
