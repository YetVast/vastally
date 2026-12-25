import type { ProfileShareTokenRecord } from "@/types/profile-share";

export interface ShareTokenMutationOutcome<T = void> {
  record: ProfileShareTokenRecord;
  result?: T;
}

/**
 * Per-unit Profile Share Token persistence contract.
 * Stored in `units/{unitId}/profileShareTokens/{tokenHash}` (or root
 * `profileShareTokens/{tokenHash}` for the legacy default unit `vastalliance`).
 */
export interface IProfileShareTokenStore {
  createToken(record: ProfileShareTokenRecord): Promise<void>;
  getByTokenHash(tokenHash: string): Promise<ProfileShareTokenRecord | null>;
  listByProfile(profileId: string): Promise<ProfileShareTokenRecord[]>;
  updateByTokenHashAtomic<T = void>(params: {
    tokenHash: string;
    mutate: (existing: ProfileShareTokenRecord) => ShareTokenMutationOutcome<T>;
  }): Promise<ShareTokenMutationOutcome<T> | null>;
  clearAll?(): Promise<void>;
}
