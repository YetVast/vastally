import { ShieldAlert } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

interface AdminUnauthorizedCardProps {
  yvUserId: string;
  routeLabel: string;
  requiredRoleLabel?: string;
  returnHref?: string;
  returnLabel?: string;
}

export function AdminUnauthorizedCard({
  yvUserId,
  routeLabel,
  requiredRoleLabel = "authorized UnitAdmins",
  returnHref = "/",
  returnLabel = "← Return Home",
}: AdminUnauthorizedCardProps) {
  return (
    <NoticeCard
      title="403 — Unauthorized Access"
      tone="danger"
      icon={<ShieldAlert size={28} />}
      actions={<NoticeLink href={returnHref}>{returnLabel}</NoticeLink>}
    >
      Your account (<strong>{yvUserId}</strong>) does not have the required permissions.
      The <code>{routeLabel}</code> route is restricted strictly to {requiredRoleLabel}.
    </NoticeCard>
  );
}
