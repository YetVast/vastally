import { LockKeyhole } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

interface AdminUnauthorizedCardProps {
  yvUserId: string;
  /** Who may open the page, such as "UnitAdmins". */
  requiredRoleLabel?: string;
  returnHref?: string;
  returnLabel?: string;
}

export function AdminUnauthorizedCard({
  yvUserId,
  requiredRoleLabel = "UnitAdmins",
  returnHref = "/",
  returnLabel = "Go to the Start Page",
}: AdminUnauthorizedCardProps) {
  return (
    <NoticeCard
      title="You Can't Open This Page"
      tone="danger"
      icon={<LockKeyhole aria-hidden="true" />}
      testId="page-forbidden"
      actions={<NoticeLink href={returnHref}>{returnLabel}</NoticeLink>}
    >
      <p>It is only for {requiredRoleLabel}.</p>
      <p>
        If you think you should have access, tell your administrator your account number:{" "}
        <code>{yvUserId}</code>
      </p>
    </NoticeCard>
  );
}
