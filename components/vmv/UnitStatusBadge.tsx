import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { UNIT_STATUS_LABELS } from "@/lib/vmv/unit-status";
import type { UnitStatus } from "@/types/vmv";

const TONES: Record<UnitStatus, BadgeTone> = {
  ACTIVE: "success",
  PENDING_SETUP: "warning",
  SUSPENDED: "danger",
  REJECTED: "danger",
  ARCHIVED: "neutral",
};

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  return <Badge tone={TONES[status]}>{UNIT_STATUS_LABELS[status]}</Badge>;
}
