import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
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
  getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null>;
  saveIdempotencyKey?(idempotencyKey: string, unitId: string): Promise<void>;
  listUnits(): Promise<UnitRecord[]>;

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

  saveSessionRevocation(record: SessionRevocationRecord): Promise<void>;
  getSessionRevocation(key: string): Promise<SessionRevocationRecord | null>;

  clearAll?(): Promise<void>;
}
