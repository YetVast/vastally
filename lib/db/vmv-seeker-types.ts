import type {
  ShareProfilePreferences,
  VmvSeekerErrorCode,
  VmvSeekerRecord,
  VmvSeekerRegistrationSource,
  VmvSeekerStatus,
} from "@/types/vmv-seeker";

export type VmvSeekerResolutionResult =
  | {
      ok: true;
      seeker: VmvSeekerRecord;
      created: boolean;
      linked: boolean;
    }
  | {
      ok: false;
      code: VmvSeekerErrorCode;
      message: string;
      status: number;
    };

export type VmvSeekerPendingCreateResult =
  | {
      ok: true;
      seeker: VmvSeekerRecord;
    }
  | {
      ok: false;
      code: VmvSeekerErrorCode;
      message: string;
      status: number;
    };

export type VmvSeekerStatusUpdateResult =
  | {
      ok: true;
      seeker: VmvSeekerRecord;
    }
  | {
      ok: false;
      code: VmvSeekerErrorCode;
      message: string;
      status: number;
    };

export interface VmvSeekerListFilter {
  search?: string;
  status?: VmvSeekerStatus;
  registrationSource?: VmvSeekerRegistrationSource;
}

/**
 * Single-collection (`vmv_seekers`) persistence contract for VMV Seeker registrations.
 *
 * Architectural invariants:
 * - Strictly ONE Firestore collection (`vmv_seekers`).
 * - No extra lookup collection is created; transactional queries on `(unitId, yvUserIdNormalized)`
 *   and `(unitId, emailNormalized)` guarantee atomic uniqueness inside `vmv_seekers`.
 * - Distinct from `ISeekerStore` (`lib/db/seeker-types.ts`), which manages legacy per-unit
 *   Candidate biodata records in `seekers` / `seeker_name_index`.
 */
export interface IVmvSeekerStore {
  getSeekerById(seekerId: string): Promise<VmvSeekerRecord | null>;
  getSeekerByUserAndUnit(yvUserId: string, unitId: string): Promise<VmvSeekerRecord | null>;
  getSeekerByEmailAndUnit(emailNormalized: string, unitId: string): Promise<VmvSeekerRecord | null>;
  listSeekersByUnit(unitId: string, filter?: VmvSeekerListFilter): Promise<VmvSeekerRecord[]>;

  /**
   * Atomically resolves a Seeker entering a unit after Yet Vast Auth sign-in:
   * 1. Retrieves existing registration owned by `yvUserId` in `unitId` (updates `lastLoginAt`).
   * 2. Otherwise checks for a pending `UNIT_ADMIN_CREATED` registration matching `emailNormalized`:
   *    - Requires `emailVerified === true` to link.
   *    - Atomically promotes the document ID from `pending_...` to canonical
   *      `<yvUserId>_<unitId>_<YYYYmmmDDHHmmss>`, sets `status = "ACTIVE"`, records `linkedAt`,
   *      and deletes the old pending document in the same transaction.
   * 3. Otherwise checks no other record in `unitId` holds `emailNormalized`.
   * 4. Otherwise atomically creates a new `SELF_REGISTERED` `ACTIVE` registration.
   */
  resolveOrLinkOrCreateAtomic(params: {
    yvUserId: string;
    unitId: string;
    unitSlug: string;
    email: string | null;
    emailNormalized: string | null;
    emailVerified: boolean;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerResolutionResult>;

  /**
   * Atomically creates a `PENDING_IDENTITY` `UNIT_ADMIN_CREATED` registration in `unitId`.
   * Rejects duplicates against existing `PENDING_IDENTITY`, `ACTIVE`, or `SUSPENDED` records
   * for the same `emailNormalized` within `unitId`.
   */
  createPendingSeekerAtomic(params: {
    unitId: string;
    unitSlug: string;
    email: string;
    emailNormalized: string;
    displayName: string | null;
    createdByYvUserId: string;
    now: Date;
  }): Promise<VmvSeekerPendingCreateResult>;

  /**
   * Atomically suspends or reactivates a registration strictly scoped to `unitId`.
   * Reactivating a record with `yvUserId === null` restores `PENDING_IDENTITY` (never `ACTIVE`).
   */
  updateStatusInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    action: "SUSPEND" | "REACTIVATE";
    actorYvUserId: string;
    reason?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult>;

  /**
   * Atomically updates permitted Seeker-editable metadata (`displayName`) for an active owner.
   */
  updateProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult>;

  /**
   * Atomically sets or replaces `primaryProfileId` on the single `vmv_seekers` document.
   * Guarantees structurally that concurrent updates can never leave multiple primary profiles.
   * When `onlyIfCurrentMatches` is provided, performs an optimistic CAS update (used by
   * deletion/deactivation replacement and first-profile auto-designation).
   */
  setPrimaryProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    primaryProfileId: string | null;
    onlyIfCurrentMatches?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult>;

  /**
   * Atomically updates `shareProfilePreferences` on the authenticated Seeker's
   * registration document without modifying unrelated settings.
   */
  updateSharePreferencesInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    preferences: ShareProfilePreferences | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult>;

  clearAll?(): Promise<void>;
}
