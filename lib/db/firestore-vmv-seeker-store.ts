import {
  generateCanonicalSeekerId,
  generatePendingSeekerId,
} from "@/lib/vmv/seeker-id";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";
import { getVmvFirestore } from "./firebase-registry";
import {
  filterAndSortVmvSeekers,
  normalizeLoadedVmvSeeker,
  parseCreatedAtDateOrFallback,
  prepareVmvSeekerForWrite,
} from "./vmv-seeker-helpers";
import type {
  IVmvSeekerStore,
  VmvSeekerListFilter,
  VmvSeekerPendingCreateResult,
  VmvSeekerResolutionResult,
  VmvSeekerStatusUpdateResult,
} from "./vmv-seeker-types";

export const VMV_SEEKERS_COLLECTION = "vmv_seekers" as const;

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

/**
 * Single-collection Firestore store for VMV Seeker registrations (`vmv_seekers`).
 *
 * Uses the existing named `vmv-control-plane` Firebase Admin app lazily via
 * `getVmvFirestore()`. Constructing this class never initializes Firebase.
 */
export class FirestoreVmvSeekerStore implements IVmvSeekerStore {
  private readonly colName = VMV_SEEKERS_COLLECTION;

  private getDb(): FirebaseFirestore.Firestore {
    return getVmvFirestore();
  }

  async getSeekerById(seekerId: string): Promise<VmvSeekerRecord | null> {
    if (!seekerId) return null;
    try {
      const snap = await this.getDb().collection(this.colName).doc(seekerId).get();
      if (!snap.exists) return null;
      return normalizeLoadedVmvSeeker(snap.id, snap.data() as Partial<VmvSeekerRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getSeekerByUserAndUnit(
    yvUserId: string,
    unitId: string
  ): Promise<VmvSeekerRecord | null> {
    const uidNorm = (yvUserId || "").trim().toLowerCase();
    if (!uidNorm || !unitId) return null;
    try {
      const snap = await this.getDb()
        .collection(this.colName)
        .where("unitId", "==", unitId)
        .where("yvUserIdNormalized", "==", uidNorm)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return normalizeLoadedVmvSeeker(doc.id, doc.data() as Partial<VmvSeekerRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getSeekerByEmailAndUnit(
    emailNormalized: string,
    unitId: string
  ): Promise<VmvSeekerRecord | null> {
    const normEmail = (emailNormalized || "").trim().toLowerCase();
    if (!normEmail || !unitId) return null;
    try {
      const snap = await this.getDb()
        .collection(this.colName)
        .where("unitId", "==", unitId)
        .where("emailNormalized", "==", normEmail)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return normalizeLoadedVmvSeeker(doc.id, doc.data() as Partial<VmvSeekerRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listSeekersByUnit(
    unitId: string,
    filter?: VmvSeekerListFilter
  ): Promise<VmvSeekerRecord[]> {
    if (!unitId) return [];
    try {
      // Avoid Firestore orderBy("createdAt") to avoid excluding any legacy/partial documents
      // and to keep composite index requirements minimal.
      const snap = await this.getDb()
        .collection(this.colName)
        .where("unitId", "==", unitId)
        .get();
      const loaded = snap.docs.map((doc) =>
        normalizeLoadedVmvSeeker(doc.id, doc.data() as Partial<VmvSeekerRecord>)
      );
      return filterAndSortVmvSeekers(loaded, filter);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async resolveOrLinkOrCreateAtomic(params: {
    yvUserId: string;
    unitId: string;
    unitSlug: string;
    email: string | null;
    emailNormalized: string | null;
    emailVerified: boolean;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerResolutionResult> {
    const trimmedUid = params.yvUserId.trim();
    const uidNorm = trimmedUid.toLowerCase();
    const emailNorm = params.emailNormalized ? params.emailNormalized.trim().toLowerCase() : null;
    const nowIso = params.now.toISOString();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const col = db.collection(this.colName);
        const byUidQuery = col
          .where("unitId", "==", params.unitId)
          .where("yvUserIdNormalized", "==", uidNorm)
          .limit(1);
        const byEmailQuery = emailNorm
          ? col
              .where("unitId", "==", params.unitId)
              .where("emailNormalized", "==", emailNorm)
              .limit(1)
          : null;

        const [byUidSnap, byEmailSnap] = await Promise.all([
          tx.get(byUidQuery),
          byEmailQuery ? tx.get(byEmailQuery) : Promise.resolve(null),
        ]);

        // 1. Existing registration owned by this verified yvUserId in this unit.
        if (!byUidSnap.empty) {
          const doc = byUidSnap.docs[0];
          const existing = normalizeLoadedVmvSeeker(
            doc.id,
            doc.data() as Partial<VmvSeekerRecord>
          );

          if (existing.status === "SUSPENDED") {
            return {
              ok: false,
              code: "SEEKER_SUSPENDED",
              status: 403,
              message: "Your Seeker registration in this unit is currently suspended.",
            };
          }
          if (existing.status !== "ACTIVE") {
            return {
              ok: false,
              code: "SEEKER_NOT_ACTIVE",
              status: 403,
              message: "Your Seeker registration in this unit is not active.",
            };
          }

          const updated = prepareVmvSeekerForWrite({
            ...existing,
            unitSlug: params.unitSlug,
            displayName:
              existing.displayName ||
              (params.displayName && params.displayName.trim()
                ? params.displayName.trim()
                : null),
            lastLoginAt: nowIso,
            updatedAt: nowIso,
          });
          tx.set(col.doc(existing.seekerId), updated);
          return {
            ok: true,
            seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
            created: false,
            linked: false,
          };
        }

        // 2. Existing registration matching normalized email in this unit.
        if (byEmailSnap && !byEmailSnap.empty) {
          const doc = byEmailSnap.docs[0];
          const existingByEmail = normalizeLoadedVmvSeeker(
            doc.id,
            doc.data() as Partial<VmvSeekerRecord>
          );

          if (existingByEmail.yvUserId !== null) {
            return {
              ok: false,
              code: "EMAIL_ALREADY_REGISTERED",
              status: 409,
              message:
                "This email address is already linked to another Seeker registration in this unit.",
            };
          }

          if (existingByEmail.status === "SUSPENDED") {
            return {
              ok: false,
              code: "SEEKER_SUSPENDED",
              status: 403,
              message: "This Seeker registration is currently suspended and cannot be linked.",
            };
          }

          if (existingByEmail.status !== "PENDING_IDENTITY") {
            return {
              ok: false,
              code: "ALREADY_LINKED",
              status: 409,
              message: "This registration is no longer eligible for identity linking.",
            };
          }

          if (params.emailVerified !== true) {
            return {
              ok: false,
              code: "EMAIL_VERIFICATION_REQUIRED",
              status: 403,
              message:
                "A verified email address from Yet Vast Auth is required to link your pending Seeker registration.",
            };
          }

          if (!emailNorm || existingByEmail.emailNormalized !== emailNorm) {
            return {
              ok: false,
              code: "PENDING_REGISTRATION_NOT_FOUND",
              status: 403,
              message: "Verified email does not match the pending Seeker registration.",
            };
          }

          // Promote document ID atomically from pending_... to canonical <yvUserId>_<unitId>_<YYYYmmmDDHHmmss>.
          const idTimestamp = parseCreatedAtDateOrFallback(
            existingByEmail.createdAt,
            params.now
          );
          const canonicalId = generateCanonicalSeekerId(
            trimmedUid,
            params.unitId,
            idTimestamp
          );
          const canonicalRef = col.doc(canonicalId);
          const canonicalSnap = await tx.get(canonicalRef);
          if (canonicalSnap.exists) {
            return {
              ok: false,
              code: "IDENTITY_ALREADY_REGISTERED",
              status: 409,
              message: "A Seeker registration with this canonical identifier already exists.",
            };
          }

          const linked = prepareVmvSeekerForWrite({
            ...existingByEmail,
            seekerId: canonicalId,
            yvUserId: trimmedUid,
            yvUserIdNormalized: uidNorm,
            unitSlug: params.unitSlug,
            displayName:
              params.displayName && params.displayName.trim()
                ? params.displayName.trim()
                : existingByEmail.displayName,
            role: "SEEKER",
            status: "ACTIVE",
            registrationSource: existingByEmail.registrationSource,
            createdAt: existingByEmail.createdAt,
            createdByYvUserId: existingByEmail.createdByYvUserId,
            linkedAt: nowIso,
            lastLoginAt: nowIso,
            updatedAt: nowIso,
            previousPendingSeekerId: existingByEmail.seekerId,
          });

          tx.create(canonicalRef, linked);
          tx.delete(col.doc(existingByEmail.seekerId));
          return {
            ok: true,
            seeker: normalizeLoadedVmvSeeker(canonicalId, linked),
            created: false,
            linked: true,
          };
        }

        // 3. Method 1 — Self-registration (no existing record by uid or email in this unit).
        if (!emailNorm || !params.email) {
          return {
            ok: false,
            code: "EMAIL_REQUIRED",
            status: 400,
            message: "A valid email address from Yet Vast Auth is required to register.",
          };
        }

        const canonicalId = generateCanonicalSeekerId(
          trimmedUid,
          params.unitId,
          params.now
        );
        const canonicalRef = col.doc(canonicalId);
        const canonicalSnap = await tx.get(canonicalRef);
        if (canonicalSnap.exists) {
          const conflicting = normalizeLoadedVmvSeeker(
            canonicalSnap.id,
            canonicalSnap.data() as Partial<VmvSeekerRecord>
          );
          if (conflicting.yvUserIdNormalized === uidNorm && conflicting.unitId === params.unitId) {
            if (conflicting.status === "SUSPENDED") {
              return {
                ok: false,
                code: "SEEKER_SUSPENDED",
                status: 403,
                message: "Your Seeker registration in this unit is currently suspended.",
              };
            }
            return {
              ok: true,
              seeker: conflicting,
              created: false,
              linked: false,
            };
          }
          return {
            ok: false,
            code: "IDENTITY_ALREADY_REGISTERED",
            status: 409,
            message: "A conflicting Seeker registration identifier already exists.",
          };
        }

        const created = prepareVmvSeekerForWrite({
          seekerId: canonicalId,
          yvUserId: trimmedUid,
          yvUserIdNormalized: uidNorm,
          unitId: params.unitId,
          unitSlug: params.unitSlug,
          displayName:
            params.displayName && params.displayName.trim()
              ? params.displayName.trim()
              : null,
          email: params.email.trim(),
          emailNormalized: emailNorm,
          role: "SEEKER",
          status: "ACTIVE",
          registrationSource: "SELF_REGISTERED",
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: nowIso,
          createdByYvUserId: trimmedUid,
          linkedAt: nowIso,
        });

        tx.create(canonicalRef, created);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(canonicalId, created),
          created: true,
          linked: false,
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async createPendingSeekerAtomic(params: {
    unitId: string;
    unitSlug: string;
    email: string;
    emailNormalized: string;
    displayName: string | null;
    createdByYvUserId: string;
    now: Date;
  }): Promise<VmvSeekerPendingCreateResult> {
    const emailNorm = params.emailNormalized.trim().toLowerCase();
    const nowIso = params.now.toISOString();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const col = db.collection(this.colName);
        const existingSnap = await tx.get(
          col
            .where("unitId", "==", params.unitId)
            .where("emailNormalized", "==", emailNorm)
            .limit(1)
        );

        if (!existingSnap.empty) {
          const existing = normalizeLoadedVmvSeeker(
            existingSnap.docs[0].id,
            existingSnap.docs[0].data() as Partial<VmvSeekerRecord>
          );
          if (existing.status === "PENDING_IDENTITY") {
            return {
              ok: false,
              code: "EMAIL_ALREADY_PENDING",
              status: 409,
              message:
                "A pending Seeker registration already exists for this email in this unit.",
            };
          }
          if (existing.status === "SUSPENDED") {
            return {
              ok: false,
              code: "EMAIL_ALREADY_SUSPENDED",
              status: 409,
              message:
                "A suspended Seeker registration already exists for this email in this unit.",
            };
          }
          return {
            ok: false,
            code: "EMAIL_ALREADY_REGISTERED",
            status: 409,
            message:
              "An active Seeker registration already exists for this email in this unit.",
          };
        }

        const pendingId = generatePendingSeekerId(
          emailNorm,
          params.unitId,
          params.now
        );
        const pendingRef = col.doc(pendingId);
        const pendingSnap = await tx.get(pendingRef);
        if (pendingSnap.exists) {
          return {
            ok: false,
            code: "EMAIL_ALREADY_PENDING",
            status: 409,
            message:
              "A pending Seeker registration already exists for this email in this unit.",
          };
        }

        const record = prepareVmvSeekerForWrite({
          seekerId: pendingId,
          yvUserId: null,
          yvUserIdNormalized: null,
          unitId: params.unitId,
          unitSlug: params.unitSlug,
          displayName:
            params.displayName && params.displayName.trim()
              ? params.displayName.trim()
              : null,
          email: params.email.trim(),
          emailNormalized: emailNorm,
          role: "SEEKER",
          status: "PENDING_IDENTITY",
          registrationSource: "UNIT_ADMIN_CREATED",
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: null,
          createdByYvUserId: params.createdByYvUserId.trim(),
          linkedAt: null,
        });

        tx.create(pendingRef, record);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(pendingId, record),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateStatusInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    action: "SUSPEND" | "REACTIVATE";
    actorYvUserId: string;
    reason?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    const nowIso = params.now.toISOString();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const docRef = db.collection(this.colName).doc(params.seekerId);
        const snap = await tx.get(docRef);
        if (!snap.exists) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Seeker registration not found.",
          };
        }

        const existing = normalizeLoadedVmvSeeker(
          snap.id,
          snap.data() as Partial<VmvSeekerRecord>
        );
        if (existing.unitId !== params.unitId) {
          // Do not leak existence across units.
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Seeker registration not found in this unit.",
          };
        }

        if (params.action === "SUSPEND") {
          if (existing.status === "SUSPENDED") {
            return {
              ok: false,
              code: "INVALID_STATUS_TRANSITION",
              status: 409,
              message: "Seeker registration is already suspended.",
            };
          }
          const updated = prepareVmvSeekerForWrite({
            ...existing,
            status: "SUSPENDED",
            suspendedAt: nowIso,
            suspendedByYvUserId: params.actorYvUserId,
            suspensionReason: params.reason?.trim() || null,
            updatedAt: nowIso,
          });
          tx.set(docRef, updated);
          return {
            ok: true,
            seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
          };
        }

        // REACTIVATE: never activate an unlinked pending registration.
        if (existing.status !== "SUSPENDED") {
          return {
            ok: false,
            code: "INVALID_STATUS_TRANSITION",
            status: 409,
            message: "Only suspended Seeker registrations can be reactivated.",
          };
        }

        const nextStatus = existing.yvUserId ? "ACTIVE" : "PENDING_IDENTITY";
        const updated = prepareVmvSeekerForWrite({
          ...existing,
          status: nextStatus,
          reactivatedAt: nowIso,
          reactivatedByYvUserId: params.actorYvUserId,
          updatedAt: nowIso,
        });
        tx.set(docRef, updated);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    const nowIso = params.now.toISOString();
    const uidNorm = params.yvUserId.trim().toLowerCase();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const docRef = db.collection(this.colName).doc(params.seekerId);
        const snap = await tx.get(docRef);
        if (!snap.exists) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Seeker registration not found.",
          };
        }
        const existing = normalizeLoadedVmvSeeker(
          snap.id,
          snap.data() as Partial<VmvSeekerRecord>
        );
        if (existing.unitId !== params.unitId) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: Cross-unit registration update denied.",
          };
        }
        if (!existing.yvUserIdNormalized || existing.yvUserIdNormalized !== uidNorm) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: You do not own this Seeker registration.",
          };
        }
        if (existing.status !== "ACTIVE") {
          return {
            ok: false,
            code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
            status: 403,
            message: "Only active Seeker registrations can be updated.",
          };
        }

        const updated = prepareVmvSeekerForWrite({
          ...existing,
          displayName:
            params.displayName && params.displayName.trim()
              ? params.displayName.trim()
              : null,
          updatedAt: nowIso,
        });
        tx.set(docRef, updated);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async setPrimaryProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    primaryProfileId: string | null;
    onlyIfCurrentMatches?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    const nowIso = params.now.toISOString();
    const uidNorm = params.yvUserId.trim().toLowerCase();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const docRef = db.collection(this.colName).doc(params.seekerId);
        const snap = await tx.get(docRef);
        if (!snap.exists) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Seeker registration not found.",
          };
        }
        const existing = normalizeLoadedVmvSeeker(
          snap.id,
          snap.data() as Partial<VmvSeekerRecord>
        );
        if (existing.unitId !== params.unitId) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: Cross-unit primary profile update denied.",
          };
        }
        if (!existing.yvUserIdNormalized || existing.yvUserIdNormalized !== uidNorm) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: You do not own this Seeker registration.",
          };
        }
        if (existing.status !== "ACTIVE") {
          return {
            ok: false,
            code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
            status: 403,
            message: "Only active Seeker registrations can update their primary profile.",
          };
        }

        const currentPrimary = existing.primaryProfileId ?? null;
        if (
          params.onlyIfCurrentMatches !== undefined &&
          currentPrimary !== params.onlyIfCurrentMatches
        ) {
          return {
            ok: true,
            seeker: existing,
          };
        }

        const updated = prepareVmvSeekerForWrite({
          ...existing,
          primaryProfileId: params.primaryProfileId,
          primaryProfileUpdatedAt: nowIso,
          updatedAt: nowIso,
        });
        tx.set(docRef, updated);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateSharePreferencesInUnitAtomic(
    params: Parameters<IVmvSeekerStore["updateSharePreferencesInUnitAtomic"]>[0]
  ): Promise<VmvSeekerStatusUpdateResult> {
    const nowIso = params.now.toISOString();
    const uidNorm = params.yvUserId.trim().toLowerCase();

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const docRef = db.collection(this.colName).doc(params.seekerId);
        const snap = await tx.get(docRef);
        if (!snap.exists) {
          return {
            ok: false,
            code: "SEEKER_NOT_FOUND",
            status: 404,
            message: "Seeker registration not found.",
          };
        }
        const existing = normalizeLoadedVmvSeeker(
          snap.id,
          snap.data() as Partial<VmvSeekerRecord>
        );
        if (existing.unitId !== params.unitId) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: Cross-unit preference update denied.",
          };
        }
        if (!existing.yvUserIdNormalized || existing.yvUserIdNormalized !== uidNorm) {
          return {
            ok: false,
            code: "CROSS_UNIT_ACCESS_DENIED",
            status: 403,
            message: "Forbidden: You do not own this Seeker registration.",
          };
        }
        if (existing.status !== "ACTIVE") {
          return {
            ok: false,
            code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
            status: 403,
            message: "Only active Seeker registrations can update share preferences.",
          };
        }

        const updated = prepareVmvSeekerForWrite({
          ...existing,
          shareProfilePreferences: params.preferences,
          updatedAt: nowIso,
        });
        tx.set(docRef, updated);
        return {
          ok: true,
          seeker: normalizeLoadedVmvSeeker(existing.seekerId, updated),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }
}
