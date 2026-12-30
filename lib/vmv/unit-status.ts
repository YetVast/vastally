import type { UnitRecord, UnitStatus } from "@/types/vmv";

/** Which status a unit can get next. The server enforces it, and the editor offers only these. */
export const NEXT_UNIT_STATUSES: Record<UnitStatus, UnitStatus[]> = {
  PENDING_SETUP: ["ACTIVE", "REJECTED", "SUSPENDED", "ARCHIVED"],
  ACTIVE: ["SUSPENDED", "ARCHIVED"],
  SUSPENDED: ["ACTIVE", "ARCHIVED"],
  REJECTED: ["PENDING_SETUP", "ARCHIVED"],
  ARCHIVED: [],
};

/** Whether a unit still waits for its folder, and can be used once it has one. */
export const needsSetup = ({ status, dataStoreConfig }: UnitRecord) =>
  status === "PENDING_SETUP" ||
  (dataStoreConfig?.provisioningStatus === "PROVISIONING_PENDING" &&
    status !== "REJECTED" &&
    status !== "ARCHIVED");

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  ACTIVE: "Active",
  PENDING_SETUP: "Waiting for Setup",
  SUSPENDED: "Suspended",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
};
