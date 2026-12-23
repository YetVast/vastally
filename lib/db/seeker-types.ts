import { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";

export type CreateSeekerAtomicResult =
  | { created: true; seeker: SeekerRecord; deduplicated?: boolean }
  | { created: false; duplicateOfSeekerId: string };

export type ReserveUploadSlotsResult =
  | {
      ok: true;
      reservationId: string;
      allocatedIndexes: number[];
      storageSeekerId: string;
      existingFiles: SeekerUploadedFile[];
      activeCountBefore: number;
      activeBytesBefore: number;
    }
  | {
      ok: false;
      code:
        | "SEEKER_NOT_FOUND"
        | "UPLOAD_LIMIT_EXCEEDED"
        | "TOTAL_SIZE_EXCEEDED"
        | "DUPLICATE_FILE";
      status: number;
      message: string;
    };

export interface ISeekerStore {
  createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    idempotencyKey?: string;
    /** When true (e.g. PRIVATE_PROFILE_BY_USER), bypasses global name uniqueness index so private profiles never leak or collide with public names */
    skipGlobalNameIndex?: boolean;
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

  /** Lists all active Candidate records pinned to a given VMV Seeker registration ID */
  listSeekersByStorageSeekerId?(storageSeekerId: string): Promise<SeekerRecord[]>;

  /**
   * Atomically reserves upload slots and monotonic unique file indexes for a Seeker
   * registration, enforcing maxFiles, maxTotalBytes, and SHA-256 duplicate protection
   * across concurrent upload requests without requiring a new Firestore collection.
   */
  reserveUploadSlotsAtomic?(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    unitId: string;
    incomingFileCount: number;
    incomingTotalBytes: number;
    incomingHashes: string[];
    maxFiles: number;
    maxTotalBytes: number;
    reservationId: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<ReserveUploadSlotsResult>;

  /**
   * Atomically replaces a pending upload reservation with finalized uploaded file metadata.
   */
  finalizeUploadReservationAtomic?(params: {
    candidateProfileId: string;
    reservationId: string;
    storageSeekerId: string;
    uploadedFiles: SeekerUploadedFile[];
    nowIso: string;
  }): Promise<SeekerRecord>;

  /**
   * Atomically releases an in-flight upload reservation (e.g. after a GitHub upload error).
   */
  releaseUploadReservationAtomic?(params: {
    candidateProfileId: string;
    reservationId: string;
    nowIso: string;
  }): Promise<void>;

  /**
   * Atomically removes a single uploaded file entry from metadata without decrementing
   * `nextUploadedFileIndex` so file indexes are never reused.
   */
  removeUploadedFileAtomic?(params: {
    candidateProfileId: string;
    fileId: string;
    nowIso: string;
  }): Promise<{ removed: SeekerUploadedFile | null; seeker: SeekerRecord | null }>;

  /**
   * Atomically pins `storageSeekerId` on a Candidate record if not yet set.
   */
  pinStorageSeekerIdAtomic?(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    nowIso: string;
  }): Promise<SeekerRecord | null>;

  deleteSeekerById?(seekerUniqueId: string, nameKeyHash?: string): Promise<void>;

  clearAll?(): Promise<void>;
}
