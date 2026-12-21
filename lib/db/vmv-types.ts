import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitAdminEntry,
  UnitRecord,
  VmvAdminActiveSessionRecord,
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

  /**
   * Embedded UnitAdmin operations persisted inside `vmv_units/{unitId}.unitAdmins`.
   * Implementations MUST NOT create separate UnitAdmin collections.
   */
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
    expectedEmail: string,
    unitId?: string
  ): Promise<UnitAdminAssignmentRecord | null>;
  removeUnitAdminFromUnit?(unitId: string, assignmentId: string): Promise<UnitAdminEntry | null>;

  /**
   * Optional session revocation hooks (implemented only in in-memory/local test stores).
   * Production Firestore uses strictly the single `vmv_units` collection with NO
   * separate `vmv_revoked_sessions` collection.
   */
  saveSessionRevocation(record: SessionRevocationRecord): Promise<void>;
  getSessionRevocation(key: string): Promise<SessionRevocationRecord | null>;

  /**
   * Atomic single active VMV Admin session state stored at `vmv_runtime_state/admin_session`.
   * Stores only a SHA-256 hash of the active sessionId (never raw session IDs or tokens).
   */
  replaceActiveVmvAdminSession(params: {
    sessionIdHash: string;
    yvUserId: string;
    issuedAt: string;
    expiresAt: string;
  }): Promise<VmvAdminActiveSessionRecord>;
  getActiveVmvAdminSession(): Promise<VmvAdminActiveSessionRecord | null>;
  clearActiveVmvAdminSessionIfMatches(
    sessionIdHash: string,
    reason?: string
  ): Promise<boolean>;

  clearAll?(): Promise<void>;
}
