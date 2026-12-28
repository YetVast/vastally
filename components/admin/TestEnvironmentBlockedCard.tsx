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
      title="Test Data Workflow Disabled (Safety Guard)"
      tone="danger"
      icon={<ShieldAlert size={28} />}
      actions={<NoticeLink href={backHref}>← Return to Admin Screen</NoticeLink>}
    >
      <p>{reason}</p>
      <p>
        Detected target: <code>{databaseLabel}</code>
      </p>
    </NoticeCard>
  );
}
