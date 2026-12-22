import { SeekerRecord } from "@/types/seeker";
import { CreateSeekerAtomicResult, ISeekerStore } from "./seeker-types";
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
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult> {
    const {
      baseId,
      nameKeyHash,
      normalizedFirstName,
      normalizedSurname,
      idempotencyKey,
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
          .limit(1);
        const dupSnap = await tx.get(dupQuery);
        if (!dupSnap.empty) {
          const existingData = dupSnap.docs[0].data() as SeekerRecord;
          return {
            created: false,
            duplicateOfSeekerId: existingData.seekerUniqueId || dupSnap.docs[0].id,
          };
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
        tx.set(nameIndexRef, {
          seekerUniqueId: finalId,
          normalizedFirstName,
          normalizedSurname,
          createdAt: record.createdAt,
        });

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
