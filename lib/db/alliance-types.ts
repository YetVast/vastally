import type { AllianceRecord } from "@/types/alliance";

export interface AllianceMutationOutcome<T = void> {
  alliance: AllianceRecord;
  result?: T;
}

/**
 * Per-unit Alliance persistence contract.
 * Stored in `units/{unitId}/alliances/{allianceId}` (or root `alliances/{allianceId}` for
 * the legacy default unit `vastalliance`). Never stored in `vmv_units`.
 *
 * Concurrency invariant:
 * - Every mutation executes atomically against the deterministic pair document ID
 *   derived from `(unitId, sorted [profileIdA, profileIdB])`. Concurrent requests for
 *   A->B and B->A collide on the exact same document and serialize cleanly without duplicates.
 */
export interface IAllianceStore {
  getAllianceById(allianceId: string): Promise<AllianceRecord | null>;
  getAllianceByProfilePair(
    unitId: string,
    profileIdA: string,
    profileIdB: string
  ): Promise<AllianceRecord | null>;
  listAlliancesForProfile(profileId: string): Promise<AllianceRecord[]>;
  listAlliancesForUser(userId: string): Promise<AllianceRecord[]>;

  /**
   * Atomically creates (when absent) or mutates the single Alliance record for the
   * candidate-profile pair `(profileIdA, profileIdB)` inside `unitId`.
   * The mutator may throw a typed HTTP error to abort without persisting any change.
   */
  upsertAllianceAtomic<T = void>(params: {
    allianceId: string;
    unitId: string;
    profileIdA: string;
    profileIdB: string;
    mutate: (existing: AllianceRecord | null) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T>>;

  /**
   * Atomically mutates an existing Alliance record strictly by `allianceId`.
   * Returns `null` if the record does not exist.
   */
  updateAllianceByIdAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T> | null>;

  clearAll?(): Promise<void>;
}
