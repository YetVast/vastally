import type { AllianceRecord } from "@/types/alliance";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";
import { stripUndefinedDeep } from "./vmv-document-helpers";
import {
  buildDeterministicAllianceId,
  normalizeLoadedAllianceRecord,
} from "./alliance-helpers";
import type { AllianceMutationOutcome, IAllianceStore } from "./alliance-types";

function wrapFirestoreError(err: unknown): Error {
  if (err && typeof err === "object") {
    const status = (err as { status?: number }).status;
    if (status === 400 || status === 403 || status === 404 || status === 409 || status === 503) {
      return err instanceof Error ? err : new Error(String(err));
    }
    const code = (err as { code?: string | number }).code;
    const unavailableCodes = new Set<string | number>([
      2, 4, 7, 8, 13, 14, 16,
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

/**
 * Firestore Alliance persistence adapter.
 * Stored strictly inside `units/{unitId}/alliances/{allianceId}` (or root `alliances/{allianceId}`
 * for the legacy default unit `vastalliance`). Never stored inside `vmv_units`.
 *
 * Uses single-field `array-contains` queries + in-memory sorting to avoid requiring
 * extra composite Firestore indexes on fresh projects.
 */
export class FirestoreAllianceStore implements IAllianceStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName: string;

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    const prefix = scope?.collectionPrefix ?? "";
    this.collectionName = `${prefix}alliances`;
  }

  async getAllianceById(allianceId: string): Promise<AllianceRecord | null> {
    if (!allianceId) return null;
    try {
      const snap = await this.db.collection(this.collectionName).doc(allianceId).get();
      if (!snap.exists) return null;
      return normalizeLoadedAllianceRecord(snap.id, snap.data() as Partial<AllianceRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getAllianceByProfilePair(
    unitId: string,
    profileIdA: string,
    profileIdB: string
  ): Promise<AllianceRecord | null> {
    const id = buildDeterministicAllianceId(unitId, profileIdA, profileIdB);
    return this.getAllianceById(id);
  }

  async listAlliancesForProfile(profileId: string): Promise<AllianceRecord[]> {
    const target = profileId.trim();
    if (!target) return [];
    try {
      const snap = await this.db
        .collection(this.collectionName)
        .where("participantProfileIds", "array-contains", target)
        .get();
      return snap.docs
        .map((doc) => normalizeLoadedAllianceRecord(doc.id, doc.data() as Partial<AllianceRecord>))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listAlliancesForUser(userId: string): Promise<AllianceRecord[]> {
    const target = userId.trim();
    if (!target) return [];
    try {
      const snap = await this.db
        .collection(this.collectionName)
        .where("participantUserIds", "array-contains", target)
        .get();
      return snap.docs
        .map((doc) => normalizeLoadedAllianceRecord(doc.id, doc.data() as Partial<AllianceRecord>))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async upsertAllianceAtomic<T = void>(params: {
    allianceId: string;
    unitId: string;
    profileIdA: string;
    profileIdB: string;
    mutate: (existing: AllianceRecord | null) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T>> {
    const docRef = this.db.collection(this.collectionName).doc(params.allianceId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const existing = snap.exists
          ? normalizeLoadedAllianceRecord(snap.id, snap.data() as Partial<AllianceRecord>)
          : null;

        const outcome = params.mutate(existing);
        const toWrite = stripUndefinedDeep(
          normalizeLoadedAllianceRecord(params.allianceId, outcome.alliance)
        );
        tx.set(docRef, toWrite);
        return {
          alliance: toWrite,
          result: outcome.result,
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateAllianceByIdAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T> | null> {
    const docRef = this.db.collection(this.collectionName).doc(params.allianceId);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return null;
        const existing = normalizeLoadedAllianceRecord(
          snap.id,
          snap.data() as Partial<AllianceRecord>
        );
        const outcome = params.mutate(existing);
        const toWrite = stripUndefinedDeep(
          normalizeLoadedAllianceRecord(params.allianceId, outcome.alliance)
        );
        tx.set(docRef, toWrite);
        return {
          alliance: toWrite,
          result: outcome.result,
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }
}
