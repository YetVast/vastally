import { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";
import {
  CreateSeekerAtomicResult,
  ISeekerStore,
  ReserveUploadSlotsResult,
} from "./seeker-types";

export class InMemorySeekerStore implements ISeekerStore {
  private seekers = new Map<string, SeekerRecord>();
  private nameIndex = new Map<string, string>(); // nameKeyHash -> seekerUniqueId
  private mutexChain: Promise<void> = Promise.resolve();

  exportSnapshot(): {
    seekers: Record<string, SeekerRecord>;
    seekerNameIndex: Record<string, string>;
  } {
    return {
      seekers: Object.fromEntries(
        Array.from(this.seekers.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      seekerNameIndex: Object.fromEntries(this.nameIndex.entries()),
    };
  }

  importSnapshot(data: {
    seekers?: Record<string, SeekerRecord>;
    seekerNameIndex?: Record<string, string>;
  }): void {
    this.seekers.clear();
    this.nameIndex.clear();
    for (const [k, v] of Object.entries(data?.seekers || {})) {
      this.seekers.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.seekerNameIndex || {})) {
      this.nameIndex.set(k, v);
    }
  }

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    idempotencyKey?: string;
    skipGlobalNameIndex?: boolean;
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult> {
    return this.runSerialized(() => {
      const {
        baseId,
        nameKeyHash,
        normalizedFirstName,
        normalizedSurname,
        idempotencyKey,
        skipGlobalNameIndex,
        buildRecord,
      } = params;

      if (idempotencyKey) {
        for (const existing of this.seekers.values()) {
          if (!existing.isDeleted && existing.idempotencyKey === idempotencyKey) {
            return {
              created: true,
              seeker: JSON.parse(JSON.stringify(existing)),
              deduplicated: true,
            };
          }
        }
      }

      if (!skipGlobalNameIndex) {
        const indexedId = this.nameIndex.get(nameKeyHash);
        if (indexedId) {
          const existing = this.seekers.get(indexedId);
          if (existing && !existing.isDeleted) {
            return {
              created: false,
              duplicateOfSeekerId: existing.seekerUniqueId,
            };
          }
        }

        for (const existing of this.seekers.values()) {
          if (
            !existing.isDeleted &&
            existing.visibility !== "PRIVATE" &&
            existing.creationSource !== "PRIVATE_PROFILE_BY_USER" &&
            existing.normalizedFirstName === normalizedFirstName &&
            existing.normalizedSurname === normalizedSurname
          ) {
            return {
              created: false,
              duplicateOfSeekerId: existing.seekerUniqueId,
            };
          }
        }
      }

      let finalId = baseId;
      let suffix = 1;
      const maxAttempts = 500;
      while (suffix <= maxAttempts) {
        finalId = suffix === 1 ? baseId : `${baseId}${suffix}`;
        if (!this.seekers.has(finalId)) {
          break;
        }
        suffix++;
      }

      if (suffix > maxAttempts) {
        throw new Error(`Unable to allocate unique seeker ID from base "${baseId}".`);
      }

      const record = buildRecord(finalId);
      const cloned: SeekerRecord = JSON.parse(JSON.stringify(record));
      this.seekers.set(finalId, cloned);
      if (!skipGlobalNameIndex) {
        this.nameIndex.set(nameKeyHash, finalId);
      }

      return {
        created: true,
        seeker: JSON.parse(JSON.stringify(cloned)),
      };
    });
  }

  async getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    const rec = this.seekers.get(seekerUniqueId);
    if (!rec || rec.isDeleted) return null;
    return JSON.parse(JSON.stringify(rec));
  }

  async updateSeeker(seeker: SeekerRecord): Promise<void> {
    await this.runSerialized(() => {
      this.seekers.set(seeker.seekerUniqueId, JSON.parse(JSON.stringify(seeker)));
    });
  }

  async claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null> {
    return this.runSerialized(() => {
      const rec = this.seekers.get(seekerUniqueId);
      if (!rec || rec.isDeleted) return null;
      if (
        !rec.ownerUserId &&
        rec.ownerEmail &&
        rec.ownerEmail.trim().toLowerCase() === expectedEmail.trim().toLowerCase()
      ) {
        const updated: SeekerRecord = {
          ...rec,
          ownerUserId,
          updatedAt: new Date().toISOString(),
        };
        this.seekers.set(seekerUniqueId, JSON.parse(JSON.stringify(updated)));
        return JSON.parse(JSON.stringify(updated));
      }
      return JSON.parse(JSON.stringify(rec));
    });
  }

  async listSeekers(): Promise<SeekerRecord[]> {
    return Array.from(this.seekers.values())
      .filter((s) => !s.isDeleted)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((s) => JSON.parse(JSON.stringify(s)));
  }

  async listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
    const normalized = email ? email.trim().toLowerCase() : null;
    return Array.from(this.seekers.values())
      .filter((s) => {
        if (s.isDeleted) return false;
        if (s.ownerUserId) return s.ownerUserId === userId;
        return Boolean(normalized && s.ownerEmail && s.ownerEmail === normalized);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((s) => JSON.parse(JSON.stringify(s)));
  }

  async listSeekersByStorageSeekerId(storageSeekerId: string): Promise<SeekerRecord[]> {
    return Array.from(this.seekers.values())
      .filter((s) => !s.isDeleted && s.storageSeekerId === storageSeekerId)
      .map((s) => JSON.parse(JSON.stringify(s)));
  }

  async pinStorageSeekerIdAtomic(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    nowIso: string;
  }): Promise<SeekerRecord | null> {
    return this.runSerialized(() => {
      const rec = this.seekers.get(params.candidateProfileId);
      if (!rec || rec.isDeleted) return null;
      if (rec.storageSeekerId) {
        return JSON.parse(JSON.stringify(rec));
      }
      const updated: SeekerRecord = {
        ...rec,
        storageSeekerId: params.storageSeekerId,
        updatedAt: params.nowIso,
      };
      this.seekers.set(params.candidateProfileId, JSON.parse(JSON.stringify(updated)));
      return JSON.parse(JSON.stringify(updated));
    });
  }

  async reserveUploadSlotsAtomic(params: {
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
  }): Promise<ReserveUploadSlotsResult> {
    return this.runSerialized(() => {
      const target = this.seekers.get(params.candidateProfileId);
      if (!target || target.isDeleted) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Profile record not found.",
        };
      }

      const resolvedSeekerId = target.storageSeekerId || params.storageSeekerId;
      const related: SeekerRecord[] = [];
      for (const rec of this.seekers.values()) {
        if (rec.isDeleted) continue;
        if (
          rec.seekerUniqueId === target.seekerUniqueId ||
          rec.storageSeekerId === resolvedSeekerId
        ) {
          related.push(rec);
        }
      }

      const existingFiles: SeekerUploadedFile[] = [];
      const existingHashes = new Set<string>();
      let activeCount = 0;
      let activeBytes = 0;
      let nextIndex = 1;

      for (const rec of related) {
        const files = rec.uploadedFiles || [];
        for (const f of files) {
          existingFiles.push(f);
          if (f.contentSha256) existingHashes.add(f.contentSha256);
          activeCount += 1;
          activeBytes += f.fileSize;
          if (f.fileIndex + 1 > nextIndex) nextIndex = f.fileIndex + 1;
        }
        if ((rec.nextUploadedFileIndex || 0) > nextIndex) {
          nextIndex = rec.nextUploadedFileIndex!;
        }
        const activeReservations = (rec.pendingUploadReservations || []).filter(
          (r) => r.expiresAt > params.nowIso
        );
        for (const r of activeReservations) {
          activeCount += r.reservedFileCount;
          activeBytes += r.reservedTotalBytes;
          for (const idx of r.allocatedIndexes) {
            if (idx + 1 > nextIndex) nextIndex = idx + 1;
          }
        }
      }

      const duplicateFound = params.incomingHashes.some((h) => existingHashes.has(h));
      if (duplicateFound) {
        return {
          ok: false,
          code: "DUPLICATE_FILE",
          status: 409,
          message:
            "One or more selected files have already been uploaded for this Seeker registration.",
        };
      }

      if (activeCount + params.incomingFileCount > params.maxFiles) {
        const remaining = Math.max(0, params.maxFiles - activeCount);
        return {
          ok: false,
          code: "UPLOAD_LIMIT_EXCEEDED",
          status: 409,
          message:
            remaining === 0
              ? `Maximum limit of ${params.maxFiles} uploaded files has been reached. Delete an existing file before uploading more.`
              : `Upload exceeds the maximum limit of ${params.maxFiles} files (${activeCount} / ${params.maxFiles} already used; ${remaining} remaining).`,
        };
      }

      if (activeBytes + params.incomingTotalBytes > params.maxTotalBytes) {
        return {
          ok: false,
          code: "TOTAL_SIZE_EXCEEDED",
          status: 400,
          message: "Total upload size across all files exceeds the 50 MB limit.",
        };
      }

      const allocatedIndexes = Array.from(
        { length: params.incomingFileCount },
        (_, i) => nextIndex + i
      );
      const prunedReservations = (target.pendingUploadReservations || []).filter(
        (r) => r.expiresAt > params.nowIso
      );
      const updatedTarget: SeekerRecord = {
        ...target,
        storageSeekerId: resolvedSeekerId,
        nextUploadedFileIndex: nextIndex + params.incomingFileCount,
        pendingUploadReservations: [
          ...prunedReservations,
          {
            reservationId: params.reservationId,
            seekerId: resolvedSeekerId,
            unitId: params.unitId,
            candidateProfileId: params.candidateProfileId,
            reservedFileCount: params.incomingFileCount,
            reservedTotalBytes: params.incomingTotalBytes,
            allocatedIndexes,
            createdAt: params.nowIso,
            expiresAt: params.expiresAtIso,
          },
        ],
        updatedAt: params.nowIso,
      };
      this.seekers.set(
        params.candidateProfileId,
        JSON.parse(JSON.stringify(updatedTarget))
      );

      return {
        ok: true,
        reservationId: params.reservationId,
        allocatedIndexes,
        storageSeekerId: resolvedSeekerId,
        existingFiles: JSON.parse(JSON.stringify(existingFiles)),
        activeCountBefore: activeCount,
        activeBytesBefore: activeBytes,
      };
    });
  }

  async finalizeUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    storageSeekerId: string;
    uploadedFiles: SeekerUploadedFile[];
    nowIso: string;
  }): Promise<SeekerRecord> {
    return this.runSerialized(() => {
      const target = this.seekers.get(params.candidateProfileId);
      if (!target || target.isDeleted) {
        const err = new Error("Profile record not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }
      const remainingReservations = (target.pendingUploadReservations || []).filter(
        (r) => r.reservationId !== params.reservationId && r.expiresAt > params.nowIso
      );
      const nextFiles = [...(target.uploadedFiles || []), ...params.uploadedFiles].sort(
        (a, b) => a.fileIndex - b.fileIndex
      );
      const maxIdx = nextFiles.reduce((acc, f) => Math.max(acc, f.fileIndex), 0);
      const nextUploadedFileIndex = Math.max(target.nextUploadedFileIndex || 1, maxIdx + 1);

      const updated: SeekerRecord = {
        ...target,
        storageSeekerId: target.storageSeekerId || params.storageSeekerId,
        uploadedFiles: nextFiles,
        nextUploadedFileIndex,
        pendingUploadReservations: remainingReservations,
        updatedAt: params.nowIso,
      };
      this.seekers.set(params.candidateProfileId, JSON.parse(JSON.stringify(updated)));
      return JSON.parse(JSON.stringify(updated));
    });
  }

  async releaseUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    nowIso: string;
  }): Promise<void> {
    await this.runSerialized(() => {
      const target = this.seekers.get(params.candidateProfileId);
      if (!target) return;
      const updated: SeekerRecord = {
        ...target,
        pendingUploadReservations: (target.pendingUploadReservations || []).filter(
          (r) => r.reservationId !== params.reservationId && r.expiresAt > params.nowIso
        ),
        updatedAt: params.nowIso,
      };
      this.seekers.set(params.candidateProfileId, JSON.parse(JSON.stringify(updated)));
    });
  }

  async removeUploadedFileAtomic(params: {
    candidateProfileId: string;
    fileId: string;
    nowIso: string;
  }): Promise<{ removed: SeekerUploadedFile | null; seeker: SeekerRecord | null }> {
    return this.runSerialized(() => {
      const target = this.seekers.get(params.candidateProfileId);
      if (!target || target.isDeleted) return { removed: null, seeker: null };
      const currentFiles = target.uploadedFiles || [];
      const removed = currentFiles.find((f) => f.fileId === params.fileId) || null;
      if (!removed) {
        return { removed: null, seeker: JSON.parse(JSON.stringify(target)) };
      }
      const remaining = currentFiles.filter((f) => f.fileId !== params.fileId);
      const maxRemovedOrCurrent = Math.max(
        removed.fileIndex,
        ...currentFiles.map((f) => f.fileIndex),
        0
      );
      const updated: SeekerRecord = {
        ...target,
        uploadedFiles: remaining,
        // Strictly monotonic: never decrement nextUploadedFileIndex on deletion
        nextUploadedFileIndex: Math.max(
          target.nextUploadedFileIndex || 1,
          maxRemovedOrCurrent + 1
        ),
        updatedAt: params.nowIso,
      };
      this.seekers.set(params.candidateProfileId, JSON.parse(JSON.stringify(updated)));
      return {
        removed: JSON.parse(JSON.stringify(removed)),
        seeker: JSON.parse(JSON.stringify(updated)),
      };
    });
  }

  async deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
    await this.runSerialized(() => {
      this.seekers.delete(seekerUniqueId);
      if (nameKeyHash && this.nameIndex.get(nameKeyHash) === seekerUniqueId) {
        this.nameIndex.delete(nameKeyHash);
      } else {
        for (const [k, v] of this.nameIndex.entries()) {
          if (v === seekerUniqueId) {
            this.nameIndex.delete(k);
          }
        }
      }
    });
  }

  async clearAll(): Promise<void> {
    this.seekers.clear();
    this.nameIndex.clear();
  }
}
