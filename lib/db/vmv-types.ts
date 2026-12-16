import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitApplicationRecord,
  UnitApplicationStatus,
  UnitRecord,
  VmvAuditLogRecord,
  VmvPlatformSettingsRecord,
} from "@/types/vmv";

export interface IVmvControlPlaneStore {
  createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }>;
  updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord>;
  getUnitById(unitId: string): Promise<UnitRecord | null>;
  getUnitBySlug(slug: string): Promise<UnitRecord | null>;
  listUnits(): Promise<UnitRecord[]>;

  saveApplication(application: UnitApplicationRecord): Promise<void>;
  getApplicationById(applicationId: string): Promise<UnitApplicationRecord | null>;
  listApplications(status?: UnitApplicationStatus): Promise<UnitApplicationRecord[]>;
  listApplicationsByApplicant(userId: string): Promise<UnitApplicationRecord[]>;

  saveUnitAdminAssignment(assignment: UnitAdminAssignmentRecord): Promise<void>;
  getUnitAdminAssignmentById(assignmentId: string): Promise<UnitAdminAssignmentRecord | null>;
  listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]>;
  listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]>;
  claimUnitAdminAssignment(
    assignmentId: string,
    yvUserId: string,
    expectedEmail: string
  ): Promise<UnitAdminAssignmentRecord | null>;

  getPlatformSettings(): Promise<VmvPlatformSettingsRecord | null>;
  savePlatformSettings(settings: VmvPlatformSettingsRecord): Promise<void>;

  appendAuditLog(log: VmvAuditLogRecord): Promise<void>;
  listAuditLogs(limit?: number): Promise<VmvAuditLogRecord[]>;

  saveSessionRevocation(record: SessionRevocationRecord): Promise<void>;
  getSessionRevocation(key: string): Promise<SessionRevocationRecord | null>;

  clearAll?(): Promise<void>;
}
