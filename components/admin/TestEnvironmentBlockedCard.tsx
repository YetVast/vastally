import { ShieldAlert } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

interface TestEnvironmentBlockedCardProps {
  reason: string;
  databaseLabel: string;
  backHref: string;
}

export function TestEnvironmentBlockedCard({
  reason,
  databaseLabel,
  backHref,
}: TestEnvironmentBlockedCardProps) {
  return (
    <NoticeCard
      title="Test Data Is Switched Off Here"
      tone="danger"
      testId="test-data-blocked"
      icon={<ShieldAlert aria-hidden="true" />}
      actions={<NoticeLink href={backHref}>Go to the Unit Dashboard</NoticeLink>}
    >
      <p>{reason}</p>
      <p>
        Database: <code>{databaseLabel}</code>
      </p>
    </NoticeCard>
  );
}
