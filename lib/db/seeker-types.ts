import { SeekerRecord } from "@/types/seeker";

export type CreateSeekerAtomicResult =
  | { created: true; seeker: SeekerRecord; deduplicated?: boolean }
  | { created: false; duplicateOfSeekerId: string };

export interface ISeekerStore {
  createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    idempotencyKey?: string;
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult>;

  getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null>;

  updateSeeker(seeker: SeekerRecord): Promise<void>;

  claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null>;

  listSeekers(): Promise<SeekerRecord[]>;

  listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]>;

  deleteSeekerById?(seekerUniqueId: string, nameKeyHash?: string): Promise<void>;

  clearAll?(): Promise<void>;
}
