import { HttpError } from "@/lib/errors";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { normalizeProfileStatus } from "@/lib/seeker/status";
import type { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";
import { Collection, equals, newestFirst, type DocumentDatabase } from "./document-db";

export type CreateSeekerResult =
  | { created: true; seeker: SeekerRecord; deduplicated?: boolean }
  | { created: false; duplicateOfSeekerId: string };

export interface UploadSlots {
  allocatedIndexes: number[];
  storageSeekerId: string;
}

/** Candidate profiles (biodata, photos list and moderation status) of one bureau. */
export class SeekerStore {
  private readonly seekers: Collection<SeekerRecord>;

  constructor(db: DocumentDatabase, prefix = "") {
    this.seekers = new Collection<SeekerRecord>(db, `${prefix}seekers`, (id, raw) => ({
      ...(raw as SeekerRecord),
      seekerUniqueId: raw.seekerUniqueId || id,
      status: normalizeProfileStatus(raw.status, { isPrivate: raw.visibility === "PRIVATE" }),
      isDeleted: raw.isDeleted ?? false,
    }));
  }

  /**
   * Saves a new candidate. A repeated request with the same idempotency key returns the first
   * result. With `refuseDuplicate`, an existing public candidate with the same name and the same
   * date of birth is reported instead of being added twice.
   */
  createSeeker(
    record: SeekerRecord,
    options: { refuseDuplicate?: boolean } = {}
  ): Promise<CreateSeekerResult> {
    return this.seekers.transact(async (tx) => {
      if (record.idempotencyKey) {
        const repeated = (await tx.find([equals("idempotencyKey", record.idempotencyKey)])).find(
          (found) => !found.isDeleted && found.createdByUserId === record.createdByUserId
        );
        if (repeated) return { created: true, seeker: repeated, deduplicated: true };
      }
      if (options.refuseDuplicate) {
        const sameName = await tx.find([
          equals("normalizedFirstName", record.normalizedFirstName),
          equals("normalizedSurname", record.normalizedSurname),
        ]);
        const duplicate = sameName.find(
          (found) =>
            !found.isDeleted &&
            !isPrivateSeekerProfile(found) &&
            found.dateOfBirth === record.dateOfBirth
        );
        if (duplicate) return { created: false, duplicateOfSeekerId: duplicate.seekerUniqueId };
      }
      return { created: true, seeker: tx.create(record.seekerUniqueId, record) };
    });
  }

  async getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    const seeker = await this.seekers.get(seekerUniqueId);
    return seeker?.isDeleted ? null : seeker;
  }

  updateSeeker(seeker: SeekerRecord): Promise<void> {
    return this.seekers.save(seeker.seekerUniqueId, seeker);
  }

  /** Changes one candidate in a single step; `null` when there is no such candidate. */
  changeSeeker(
    seekerUniqueId: string,
    change: (current: SeekerRecord) => SeekerRecord
  ): Promise<SeekerRecord | null> {
    return this.seekers.update<SeekerRecord | null>(seekerUniqueId, (current) =>
      current && !current.isDeleted ? change(current) : null
    );
  }

  /** Links an unclaimed candidate to the account that owns `email`. */
  claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    email: string
  ): Promise<SeekerRecord | null> {
    return this.changeSeeker(seekerUniqueId, (current) =>
      !current.ownerUserId && current.ownerEmail && sameEmail(current.ownerEmail, email)
        ? { ...current, ownerUserId, updatedAt: new Date().toISOString() }
        : current
    );
  }

  async listSeekers(): Promise<SeekerRecord[]> {
    const seekers = await this.seekers.find([equals("isDeleted", false)]);
    return seekers.sort(newestFirst("createdAt"));
  }

  /** Candidates linked to the account, plus unclaimed ones that carry its verified email. */
  async listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
    const [linked, invited] = await Promise.all([
      this.seekers.find([equals("ownerUserId", userId)]),
      email ? this.seekers.find([equals("ownerEmail", email.trim().toLowerCase())]) : [],
    ]);
    return [...linked, ...invited.filter((seeker) => !seeker.ownerUserId)]
      .filter((seeker) => !seeker.isDeleted)
      .sort(newestFirst("createdAt"));
  }

  /** Candidates whose files are kept in the same storage folder, such as brother and sister. */
  async listSeekersByStorageId(storageSeekerId: string): Promise<SeekerRecord[]> {
    const seekers = await this.seekers.find([equals("storageSeekerId", storageSeekerId)]);
    return seekers.filter((seeker) => !seeker.isDeleted);
  }

  /**
   * Books numbered places for files that are about to be uploaded, so that two uploads at the
   * same moment cannot exceed the limits or reuse a number. All candidates that share a storage
   * folder count towards the same limits.
   */
  reserveUploadSlots(params: {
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
  }): Promise<UploadSlots> {
    const { candidateProfileId, incomingFileCount, maxFiles, nowIso } = params;
    return this.seekers.transact(async (tx) => {
      const target = await tx.get(candidateProfileId);
      if (!target || target.isDeleted) throw profileNotFound();

      const storageSeekerId = target.storageSeekerId || params.storageSeekerId;
      const sharing = (await tx.find([equals("storageSeekerId", storageSeekerId)])).filter(
        (seeker) => !seeker.isDeleted && seeker.seekerUniqueId !== candidateProfileId
      );
      const related = [target, ...sharing];
      const files = related.flatMap((seeker) => seeker.uploadedFiles ?? []);
      const reservations = related.flatMap((seeker) => activeReservations(seeker, nowIso));

      if (files.some((file) => params.incomingHashes.includes(file.contentSha256))) {
        throw new HttpError(
          409,
          "One or more selected files have already been uploaded for this Seeker registration.",
          "DUPLICATE_FILE"
        );
      }
      const usedCount =
        files.length + sum(reservations.map((reservation) => reservation.reservedFileCount));
      if (usedCount + incomingFileCount > maxFiles) {
        const remaining = Math.max(0, maxFiles - usedCount);
        throw new HttpError(
          409,
          remaining === 0
            ? `Maximum limit of ${maxFiles} uploaded files has been reached. Delete an existing file before uploading more.`
            : `Upload exceeds the maximum limit of ${maxFiles} files (${usedCount} / ${maxFiles} already used; ${remaining} remaining).`,
          "UPLOAD_LIMIT_EXCEEDED"
        );
      }
      const usedBytes =
        sum(files.map((file) => file.fileSize)) +
        sum(reservations.map((reservation) => reservation.reservedTotalBytes));
      if (usedBytes + params.incomingTotalBytes > params.maxTotalBytes) {
        throw new HttpError(
          400,
          "Total upload size across all files exceeds the 50 MB limit.",
          "TOTAL_SIZE_EXCEEDED"
        );
      }

      const firstIndex = Math.max(
        1,
        ...related.map((seeker) => seeker.nextUploadedFileIndex ?? 1),
        ...files.map((file) => file.fileIndex + 1),
        ...reservations.flatMap((reservation) => reservation.allocatedIndexes.map((i) => i + 1))
      );
      const allocatedIndexes = Array.from({ length: incomingFileCount }, (_, i) => firstIndex + i);
      tx.set(candidateProfileId, {
        ...target,
        storageSeekerId,
        nextUploadedFileIndex: firstIndex + incomingFileCount,
        pendingUploadReservations: [
          ...activeReservations(target, nowIso),
          {
            reservationId: params.reservationId,
            seekerId: storageSeekerId,
            unitId: params.unitId,
            candidateProfileId,
            reservedFileCount: incomingFileCount,
            reservedTotalBytes: params.incomingTotalBytes,
            allocatedIndexes,
            createdAt: nowIso,
            expiresAt: params.expiresAtIso,
          },
        ],
        updatedAt: nowIso,
      });
      return { allocatedIndexes, storageSeekerId };
    });
  }

  /** Replaces a reservation with the files that were uploaded for it. */
  async finalizeUpload(
    candidateProfileId: string,
    reservationId: string,
    uploadedFiles: SeekerUploadedFile[]
  ): Promise<SeekerRecord> {
    const nowIso = new Date().toISOString();
    const saved = await this.changeSeeker(candidateProfileId, (current) => {
      const files = [...(current.uploadedFiles ?? []), ...uploadedFiles].sort(
        (a, b) => a.fileIndex - b.fileIndex
      );
      return {
        ...current,
        uploadedFiles: files,
        nextUploadedFileIndex: Math.max(
          current.nextUploadedFileIndex ?? 1,
          ...files.map((file) => file.fileIndex + 1)
        ),
        pendingUploadReservations: activeReservations(current, nowIso, reservationId),
        updatedAt: nowIso,
      };
    });
    if (!saved) throw profileNotFound();
    return saved;
  }

  /** Frees the places of an upload that failed. */
  async releaseUpload(candidateProfileId: string, reservationId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.changeSeeker(candidateProfileId, (current) => ({
      ...current,
      pendingUploadReservations: activeReservations(current, nowIso, reservationId),
      updatedAt: nowIso,
    }));
  }

  /** Forgets one uploaded file. Its number is never given to another file. */
  removeUploadedFile(candidateProfileId: string, fileId: string): Promise<SeekerRecord | null> {
    return this.changeSeeker(candidateProfileId, (current) => {
      const files = current.uploadedFiles ?? [];
      const remaining = files.filter((file) => file.fileId !== fileId);
      if (remaining.length === files.length) return current;
      return {
        ...current,
        uploadedFiles: remaining,
        nextUploadedFileIndex: Math.max(
          current.nextUploadedFileIndex ?? 1,
          ...files.map((file) => file.fileIndex + 1)
        ),
        updatedAt: new Date().toISOString(),
      };
    });
  }

  deleteSeekerById(seekerUniqueId: string): Promise<void> {
    return this.seekers.delete(seekerUniqueId);
  }
}

function profileNotFound(): HttpError {
  return new HttpError(404, "Profile record not found.", "SEEKER_NOT_FOUND");
}

function activeReservations(seeker: SeekerRecord, nowIso: string, exceptId?: string) {
  return (seeker.pendingUploadReservations ?? []).filter(
    (reservation) => reservation.expiresAt > nowIso && reservation.reservationId !== exceptId
  );
}

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, value) => total + value, 0);
}
