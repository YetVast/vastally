import { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";
import {
  CreateSeekerAtomicResult,
  ISeekerStore,
  ReserveUploadSlotsResult,
} from "./seeker-types";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function wrapFirestoreError(err: unknown): Error {
  if (err && typeof err === "object") {
    const status = (err as { status?: number }).status;
    if (status === 400 || status === 403 || status === 404 || status === 409 || status === 503) {
      return err instanceof Error ? err : new Error(String(err));
    }
    const code = (err as { code?: string | number }).code;
    const unavailableCodes = new Set<string | number>([
      2, // UNKNOWN
      4, // DEADLINE_EXCEEDED
      7, // PERMISSION_DENIED
      8, // RESOURCE_EXHAUSTED
      13, // INTERNAL
      14, // UNAVAILABLE
      16, // UNAUTHENTICATED
      "UNAVAILABLE",
      "DEADLINE_EXCEEDED",
      "PERMISSION_DENIED",
      "UNAUTHENTICATED",
      "RESOURCE_EXHAUSTED",
      "FIRESTORE_UNAVAILABLE",
    ]);
    if (code !== undefined && unavailableCodes.has(code)) {
      const wrapped = new Error(
        `VMV Firestore is currently unavailable: ${
          err instanceof Error ? err.message : String(err)
        }`,
        { cause: err }
      ) as Error & { status?: number; code?: string };
      wrapped.status = 503;
      wrapped.code = "FIRESTORE_UNAVAILABLE";
      return wrapped;
    }
  }
  return err instanceof Error ? err : new Error(String(err));
}

export class FirestoreSeekerStore implements ISeekerStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName: string;
  private readonly nameIndexCollection: string;

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    const prefix = scope?.collectionPrefix ?? "";
    this.collectionName = `${prefix}seekers`;
    this.nameIndexCollection = `${prefix}seeker_name_index`;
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
    const {
      baseId,
      nameKeyHash,
      normalizedFirstName,
      normalizedSurname,
      idempotencyKey,
      skipGlobalNameIndex,
      buildRecord,
    } = params;

    try {
      return await this.db.runTransaction(async (tx) => {
        if (idempotencyKey) {
          const idemQuery = this.db
            .collection(this.collectionName)
            .where("idempotencyKey", "==", idempotencyKey)
            .limit(1);
          const idemSnap = await tx.get(idemQuery);
          if (!idemSnap.empty) {
            const existing = idemSnap.docs[0].data() as SeekerRecord;
            if (!existing.isDeleted) {
              return { created: true, seeker: existing, deduplicated: true };
            }
          }
        }

        const nameIndexRef = this.db.collection(this.nameIndexCollection).doc(nameKeyHash);
        if (!skipGlobalNameIndex) {
          const nameIndexSnap = await tx.get(nameIndexRef);

          if (nameIndexSnap.exists) {
            const indexed = nameIndexSnap.data() as { seekerUniqueId?: string } | undefined;
            if (indexed?.seekerUniqueId) {
              const existingRef = this.db.collection(this.collectionName).doc(indexed.seekerUniqueId);
              const existingSnap = await tx.get(existingRef);
              if (existingSnap.exists) {
                const existingData = existingSnap.data() as SeekerRecord;
                if (!existingData.isDeleted) {
                  return {
                    created: false,
                    duplicateOfSeekerId: existingData.seekerUniqueId || existingSnap.id,
                  };
                }
              }
            }
          }

          // Secondary check directly on seekers collection in case any legacy doc lacks a name-index entry
          const dupQuery = this.db
            .collection(this.collectionName)
            .where("normalizedFirstName", "==", normalizedFirstName)
            .where("normalizedSurname", "==", normalizedSurname)
            .where("isDeleted", "==", false)
            .limit(5);
          const dupSnap = await tx.get(dupQuery);
          const publicDup = dupSnap.docs.find((d) => {
            const rec = d.data() as SeekerRecord;
            return (
              rec.visibility !== "PRIVATE" &&
              rec.creationSource !== "PRIVATE_PROFILE_BY_USER"
            );
          });
          if (publicDup) {
            const existingData = publicDup.data() as SeekerRecord;
            return {
              created: false,
              duplicateOfSeekerId: existingData.seekerUniqueId || publicDup.id,
            };
          }
        }

        // Collision-safe ID selection inside transaction (never overwrite another record)
        let finalId = baseId;
        let finalRef = this.db.collection(this.collectionName).doc(finalId);
        let suffix = 1;
        const maxAttempts = 500;

        while (suffix <= maxAttempts) {
          finalId = suffix === 1 ? baseId : `${baseId}${suffix}`;
          finalRef = this.db.collection(this.collectionName).doc(finalId);
          const snap = await tx.get(finalRef);
          if (!snap.exists) {
            break;
          }
          suffix++;
        }

        if (suffix > maxAttempts) {
          throw new Error(`Unable to allocate unique seeker ID from base "${baseId}".`);
        }

        const record = stripUndefinedDeep(buildRecord(finalId));

        tx.create(finalRef, record);
        if (!skipGlobalNameIndex) {
          tx.set(nameIndexRef, {
            seekerUniqueId: finalId,
            normalizedFirstName,
            normalizedSurname,
            createdAt: record.createdAt,
          });
        }

        return { created: true, seeker: record };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    try {
      const snap = await this.db.collection(this.collectionName).doc(seekerUniqueId).get();
      if (!snap.exists) return null;
      const data = snap.data() as SeekerRecord;
      if (data.isDeleted) return null;
      return data;
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateSeeker(seeker: SeekerRecord): Promise<void> {
    try {
      await this.db
        .collection(this.collectionName)
        .doc(seeker.seekerUniqueId)
        .set(stripUndefinedDeep(seeker));
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null> {
    const docRef = this.db.collection(this.collectionName).doc(seekerUniqueId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return null;
        const data = snap.data() as SeekerRecord;
        if (data.isDeleted) return null;

        if (
          !data.ownerUserId &&
          data.ownerEmail &&
          data.ownerEmail.trim().toLowerCase() === expectedEmail.trim().toLowerCase()
        ) {
          const updated: SeekerRecord = {
            ...data,
            ownerUserId,
            updatedAt: new Date().toISOString(),
          };
          tx.set(docRef, stripUndefinedDeep(updated));
          return updated;
        }
        return data;
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listSeekers(): Promise<SeekerRecord[]> {
    try {
      // Avoid Firestore orderBy("createdAt") which requires a composite index on fresh projects.
      const snap = await this.db
        .collection(this.collectionName)
        .where("isDeleted", "==", false)
        .get();
      return snap.docs
        .map((d) => d.data() as SeekerRecord)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
    try {
      const byUidSnap = await this.db
        .collection(this.collectionName)
        .where("ownerUserId", "==", userId)
        .where("isDeleted", "==", false)
        .get();

      const map = new Map<string, SeekerRecord>();
      for (const d of byUidSnap.docs) {
        const rec = d.data() as SeekerRecord;
        map.set(rec.seekerUniqueId, rec);
      }

      if (email) {
        const normalized = email.trim().toLowerCase();
        const byEmailSnap = await this.db
          .collection(this.collectionName)
          .where("ownerEmail", "==", normalized)
          .where("isDeleted", "==", false)
          .get();
        for (const d of byEmailSnap.docs) {
          const rec = d.data() as SeekerRecord;
          if (!rec.ownerUserId || rec.ownerUserId === userId) {
            map.set(rec.seekerUniqueId, rec);
          }
        }
      }

      return Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listSeekersByStorageSeekerId(storageSeekerId: string): Promise<SeekerRecord[]> {
    try {
      // Single-field equality filter avoids requiring a composite Firestore index.
      const snap = await this.db
        .collection(this.collectionName)
        .where("storageSeekerId", "==", storageSeekerId)
        .get();
      return snap.docs
        .map((d) => d.data() as SeekerRecord)
        .filter((r) => !r.isDeleted);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async pinStorageSeekerIdAtomic(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    nowIso: string;
  }): Promise<SeekerRecord | null> {
    const docRef = this.db.collection(this.collectionName).doc(params.candidateProfileId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return null;
        const data = snap.data() as SeekerRecord;
        if (data.isDeleted) return null;
        if (data.storageSeekerId) return data;
        const updated: SeekerRecord = {
          ...data,
          storageSeekerId: params.storageSeekerId,
          updatedAt: params.nowIso,
        };
        tx.set(docRef, stripUndefinedDeep(updated));
        return updated;
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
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
    const col = this.db.collection(this.collectionName);
    const targetRef = col.doc(params.candidateProfileId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const targetSnap = await tx.get(targetRef);
        if (!targetSnap.exists) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Profile record not found.",
          };
        }
        const target = targetSnap.data() as SeekerRecord;
        if (target.isDeleted) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Profile record not found.",
          };
        }

        const resolvedSeekerId = target.storageSeekerId || params.storageSeekerId;
        // Single-field query inside transaction guarantees strict serializability across sibling profiles
        const siblingSnap = await tx.get(
          col.where("storageSeekerId", "==", resolvedSeekerId)
        );
        const relatedMap = new Map<string, SeekerRecord>();
        relatedMap.set(target.seekerUniqueId, target);
        for (const d of siblingSnap.docs) {
          const rec = d.data() as SeekerRecord;
          if (!rec.isDeleted) relatedMap.set(rec.seekerUniqueId, rec);
        }

        const existingFiles: SeekerUploadedFile[] = [];
        const existingHashes = new Set<string>();
        let activeCount = 0;
        let activeBytes = 0;
        let nextIndex = 1;

        for (const rec of relatedMap.values()) {
          for (const f of rec.uploadedFiles || []) {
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

        if (params.incomingHashes.some((h) => existingHashes.has(h))) {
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
        tx.set(targetRef, stripUndefinedDeep(updatedTarget));

        return {
          ok: true,
          reservationId: params.reservationId,
          allocatedIndexes,
          storageSeekerId: resolvedSeekerId,
          existingFiles,
          activeCountBefore: activeCount,
          activeBytesBefore: activeBytes,
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async finalizeUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    storageSeekerId: string;
    uploadedFiles: SeekerUploadedFile[];
    nowIso: string;
  }): Promise<SeekerRecord> {
    const targetRef = this.db.collection(this.collectionName).doc(params.candidateProfileId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(targetRef);
        if (!snap.exists) {
          const err = new Error("Profile record not found.") as Error & { status?: number };
          err.status = 404;
          throw err;
        }
        const target = snap.data() as SeekerRecord;
        if (target.isDeleted) {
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
        const updated: SeekerRecord = {
          ...target,
          storageSeekerId: target.storageSeekerId || params.storageSeekerId,
          uploadedFiles: nextFiles,
          nextUploadedFileIndex: Math.max(target.nextUploadedFileIndex || 1, maxIdx + 1),
          pendingUploadReservations: remainingReservations,
          updatedAt: params.nowIso,
        };
        tx.set(targetRef, stripUndefinedDeep(updated));
        return updated;
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async releaseUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    nowIso: string;
  }): Promise<void> {
    const targetRef = this.db.collection(this.collectionName).doc(params.candidateProfileId);
    try {
      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(targetRef);
        if (!snap.exists) return;
        const target = snap.data() as SeekerRecord;
        const updated: SeekerRecord = {
          ...target,
          pendingUploadReservations: (target.pendingUploadReservations || []).filter(
            (r) => r.reservationId !== params.reservationId && r.expiresAt > params.nowIso
          ),
          updatedAt: params.nowIso,
        };
        tx.set(targetRef, stripUndefinedDeep(updated));
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async removeUploadedFileAtomic(params: {
    candidateProfileId: string;
    fileId: string;
    nowIso: string;
  }): Promise<{ removed: SeekerUploadedFile | null; seeker: SeekerRecord | null }> {
    const targetRef = this.db.collection(this.collectionName).doc(params.candidateProfileId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(targetRef);
        if (!snap.exists) return { removed: null, seeker: null };
        const target = snap.data() as SeekerRecord;
        if (target.isDeleted) return { removed: null, seeker: null };
        const currentFiles = target.uploadedFiles || [];
        const removed = currentFiles.find((f) => f.fileId === params.fileId) || null;
        if (!removed) return { removed: null, seeker: target };
        const remaining = currentFiles.filter((f) => f.fileId !== params.fileId);
        const maxIdx = Math.max(
          removed.fileIndex,
          ...currentFiles.map((f) => f.fileIndex),
          0
        );
        const updated: SeekerRecord = {
          ...target,
          uploadedFiles: remaining,
          nextUploadedFileIndex: Math.max(target.nextUploadedFileIndex || 1, maxIdx + 1),
          updatedAt: params.nowIso,
        };
        tx.set(targetRef, stripUndefinedDeep(updated));
        return { removed, seeker: updated };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
    try {
      await this.db.runTransaction(async (tx) => {
        const seekerRef = this.db.collection(this.collectionName).doc(seekerUniqueId);
        tx.delete(seekerRef);
        if (nameKeyHash) {
          const indexRef = this.db.collection(this.nameIndexCollection).doc(nameKeyHash);
          const indexSnap = await tx.get(indexRef);
          if (indexSnap.exists && indexSnap.data()?.seekerUniqueId === seekerUniqueId) {
            tx.delete(indexRef);
          }
        }
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }
}
