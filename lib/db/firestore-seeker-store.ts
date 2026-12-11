import { SeekerRecord } from "@/types/seeker";
import { CreateSeekerAtomicResult, ISeekerStore } from "./seeker-types";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

function initFirebase() {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (projectId && clientEmail && privateKey) {
      initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
    } else {
      initializeApp();
    }
  }
}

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

export class FirestoreSeekerStore implements ISeekerStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName = "seekers";
  private readonly nameIndexCollection = "seeker_name_index";

  constructor() {
    initFirebase();
    this.db = getFirestore();
  }

  async createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult> {
    const {
      baseId,
      nameKeyHash,
      normalizedFirstName,
      normalizedSurname,
      buildRecord,
    } = params;

    return this.db.runTransaction(async (tx) => {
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
  }

  async getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    const snap = await this.db.collection(this.collectionName).doc(seekerUniqueId).get();
    if (!snap.exists) return null;
    const data = snap.data() as SeekerRecord;
    if (data.isDeleted) return null;
    return data;
  }

  async updateSeeker(seeker: SeekerRecord): Promise<void> {
    await this.db
      .collection(this.collectionName)
      .doc(seeker.seekerUniqueId)
      .set(stripUndefinedDeep(seeker));
  }

  async claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null> {
    const docRef = this.db.collection(this.collectionName).doc(seekerUniqueId);
    return this.db.runTransaction(async (tx) => {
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
  }

  async listSeekers(): Promise<SeekerRecord[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("isDeleted", "==", false)
      .orderBy("createdAt", "desc")
      .get();
    return snap.docs.map((d) => d.data() as SeekerRecord);
  }

  async listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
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
  }

  async deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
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
  }
}
