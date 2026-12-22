import type {
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";

/**
 * Single-collection (`vmv_units`) persistence contract for the VMV central control plane.
 *
 * Architectural invariants:
 * - Exactly ONE Firestore collection (`vmv_units`) and ONE document per unit.
 * - All UnitAdmin assignments live embedded inside `vmv_units/{unitId}.unitAdmins`.
 * - No slug-index, UnitAdmin, idempotency, settings, audit, or session-revocation collections.
 */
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
  listUnits(): Promise<UnitRecord[]>;

  listUnitsForUser(yvUserId: string, email: string | null): Promise<UnitRecord[]>;
  listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]>;
  listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]>;
  claimUnitAdminInUnit(
    unitId: string,
    yvUserId: string,
    expectedEmail: string,
    displayName?: string | null
  ): Promise<UnitAdminAssignmentRecord | null>;

  clearAll?(): Promise<void>;
}
