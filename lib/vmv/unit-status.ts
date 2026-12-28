import type { UnitStatus } from "@/types/vmv";

/** Which status a unit can get next. The server enforces it, and the editor offers only these. */
export const NEXT_UNIT_STATUSES: Record<UnitStatus, UnitStatus[]> = {
  PENDING_SETUP: ["ACTIVE", "REJECTED", "SUSPENDED", "ARCHIVED"],
  ACTIVE: ["SUSPENDED", "ARCHIVED"],
  SUSPENDED: ["ACTIVE", "ARCHIVED"],
  REJECTED: ["PENDING_SETUP", "ARCHIVED"],
  ARCHIVED: [],
};
