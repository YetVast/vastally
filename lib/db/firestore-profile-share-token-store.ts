import type { ProfileShareTokenRecord } from "@/types/profile-share";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";
import { stripUndefinedDeep } from "./vmv-document-helpers";
import type {
  IProfileShareTokenStore,
  ShareTokenMutationOutcome,
} from "./profile-share-token-types";

function wrapFirestoreError(err: unknown): Error {
  if (err && typeof err === "object") {
    const status = (err as { status?: number }).status;
    if (
      status === 400 ||
      status === 403 ||
      status === 404 ||
      status === 409 ||
      status === 429 ||
      status === 503
    ) {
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

function normalizeLoadedToken(
  docId: string,
  raw: Partial<ProfileShareTokenRecord>
): ProfileShareTokenRecord {
  const fallbackIso = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const scope =
    raw.scope === "VIEW_SELECTED_PROFILE" ||
    raw.scope === "VIEW_SELECTED_PROFILE_AND_ADD_NOTES"
      ? raw.scope
      : "VIEW_PROFILE_AND_ADD_NOTES";
  const selectedItems =
    raw.selectedItems &&
    typeof raw.selectedItems === "object" &&
    Array.isArray(raw.selectedItems.details) &&
    Array.isArray(raw.selectedItems.photoFileIds)
      ? {
          details: raw.selectedItems.details,
          photoFileIds: raw.selectedItems.photoFileIds,
        }
      : null;

  return {
    tokenHash: raw.tokenHash || docId,
    shareId: raw.shareId || "",
    unitId: raw.unitId || "",
    profileId: raw.profileId || "",
    authorUserId: raw.authorUserId || "",
    authorProfileId: raw.authorProfileId ?? null,
    scope,
    status: raw.status === "REVOKED" ? "REVOKED" : "ACTIVE",
    ...(selectedItems ? { selectedItems } : {}),
    expiresAt: raw.expiresAt ?? null,
    submissionCount: typeof raw.submissionCount === "number" ? raw.submissionCount : 0,
    recentSubmissionTimestamps: Array.isArray(raw.recentSubmissionTimestamps)
      ? raw.recentSubmissionTimestamps.filter((s): s is string => typeof s === "string")
      : [],
    lastUsedAt: raw.lastUsedAt ?? null,
    revokedAt: raw.revokedAt ?? null,
    revokedByUserId: raw.revokedByUserId ?? null,
    createdAt: fallbackIso,
    updatedAt: raw.updatedAt || fallbackIso,
  };
}

/**
 * Firestore adapter storing hashed public-note share capability tokens inside
 * `units/{unitId}/profileShareTokens/{tokenHash}` (or root `profileShareTokens/{tokenHash}`
 * for the legacy default unit `vastalliance`).
 * Uses single-field `profileId` equality query + in-memory filtering to avoid extra composite indexes.
 */
export class FirestoreProfileShareTokenStore implements IProfileShareTokenStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName: string;

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    const prefix = scope?.collectionPrefix ?? "";
    this.collectionName = `${prefix}profileShareTokens`;
  }

  async createToken(record: ProfileShareTokenRecord): Promise<void> {
    try {
      const toWrite = stripUndefinedDeep(normalizeLoadedToken(record.tokenHash, record));
      await this.db.collection(this.collectionName).doc(record.tokenHash).set(toWrite);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getByTokenHash(tokenHash: string): Promise<ProfileShareTokenRecord | null> {
    if (!tokenHash) return null;
    try {
      const snap = await this.db.collection(this.collectionName).doc(tokenHash).get();
      if (!snap.exists) return null;
      return normalizeLoadedToken(snap.id, snap.data() as Partial<ProfileShareTokenRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listByProfile(profileId: string): Promise<ProfileShareTokenRecord[]> {
    const target = profileId.trim();
    if (!target) return [];
    try {
      const snap = await this.db
        .collection(this.collectionName)
        .where("profileId", "==", target)
        .get();
      return snap.docs
        .map((doc) =>
          normalizeLoadedToken(doc.id, doc.data() as Partial<ProfileShareTokenRecord>)
        )
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateByTokenHashAtomic<T = void>(params: {
    tokenHash: string;
    mutate: (existing: ProfileShareTokenRecord) => ShareTokenMutationOutcome<T>;
  }): Promise<ShareTokenMutationOutcome<T> | null> {
    const docRef = this.db.collection(this.collectionName).doc(params.tokenHash);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return null;
        const existing = normalizeLoadedToken(
          snap.id,
          snap.data() as Partial<ProfileShareTokenRecord>
        );
        const outcome = params.mutate(existing);
        const toWrite = stripUndefinedDeep(
          normalizeLoadedToken(params.tokenHash, outcome.record)
        );
        tx.set(docRef, toWrite);
        return {
          record: toWrite,
          result: outcome.result,
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }
}
