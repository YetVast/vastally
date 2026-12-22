import type {
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import { getVmvFirestore } from "./firebase-registry";
import {
  normalizeLoadedUnit,
  prepareUnitDocumentForWrite,
  sortUnitsDeterministic,
  toUnitAdminAssignmentRecord,
} from "./vmv-document-helpers";
import type { IVmvControlPlaneStore } from "./vmv-types";

export const VMV_UNITS_COLLECTION = "vmv_units" as const;

function wrapFirestoreError(err: unknown): Error {
  if (err && typeof err === "object") {
    const status = (err as { status?: number }).status;
    const code = (err as { code?: string | number }).code;
    if (status === 400 || status === 403 || status === 404 || status === 409 || status === 503) {
      return err instanceof Error ? err : new Error(String(err));
    }
    // Common gRPC/Firestore unavailability & credential codes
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
 * Single-collection Firestore control-plane store for VMV.
 *
 * Uses EXCLUSIVELY the `vmv_units` collection with exactly one document per unit.
 * Firebase Admin initialization is deferred until an actual persistence operation executes
 * — constructing this class never initializes Firebase.
 */
export class FirestoreVmvControlPlaneStore implements IVmvControlPlaneStore {
  private readonly unitsCol = VMV_UNITS_COLLECTION;

  private getDb(): FirebaseFirestore.Firestore {
    return getVmvFirestore();
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const normalizedSlug = unit.slug.trim().toLowerCase();
        const unitRef = db.collection(this.unitsCol).doc(unit.unitId);
        const slugQuery = db
          .collection(this.unitsCol)
          .where("slug", "==", normalizedSlug)
          .limit(1);

        const [unitSnap, slugQuerySnap] = await Promise.all([
          tx.get(unitRef),
          tx.get(slugQuery),
        ]);

        if (unitSnap.exists) {
          return { created: false, reason: "UNIT_EXISTS" as const };
        }

        if (!slugQuerySnap.empty) {
          return { created: false, reason: "SLUG_TAKEN" as const };
        }

        const cleanUnit = prepareUnitDocumentForWrite({
          ...unit,
          slug: normalizedSlug,
        });
        tx.create(unitRef, cleanUnit);
        return {
          created: true,
          unit: normalizeLoadedUnit(cleanUnit.unitId, cleanUnit),
        };
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const unitRef = db.collection(this.unitsCol).doc(unitId);
        const unitSnap = await tx.get(unitRef);
        if (!unitSnap.exists) {
          const err = new Error("Unit not found.") as Error & { status?: number };
          err.status = 404;
          throw err;
        }

        const existing = normalizeLoadedUnit(unitId, unitSnap.data() as Partial<UnitRecord>);
        const { updated } = updater(JSON.parse(JSON.stringify(existing)) as UnitRecord);

        const normalizedUpdatedSlug = updated.slug.trim().toLowerCase();
        if (normalizedUpdatedSlug !== existing.slug.trim().toLowerCase()) {
          const slugQuery = db
            .collection(this.unitsCol)
            .where("slug", "==", normalizedUpdatedSlug)
            .limit(2);
          const slugSnap = await tx.get(slugQuery);
          const conflict = slugSnap.docs.find((d) => d.id !== unitId);
          if (conflict) {
            const err = new Error(
              `Slug "${normalizedUpdatedSlug}" is already allocated to another unit.`
            ) as Error & { status?: number };
            err.status = 409;
            throw err;
          }
        }

        // Preserve immutable identifiers regardless of updater output.
        const cleanUpdated = prepareUnitDocumentForWrite({
          ...updated,
          unitId: existing.unitId,
          slug: normalizedUpdatedSlug,
          createdAt: existing.createdAt,
          createdByYvUserId: existing.createdByYvUserId,
          createdByUserId: existing.createdByYvUserId,
        });
        tx.set(unitRef, cleanUpdated);
        return normalizeLoadedUnit(existing.unitId, cleanUpdated);
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    try {
      const snap = await this.getDb().collection(this.unitsCol).doc(unitId).get();
      if (!snap.exists) return null;
      return normalizeLoadedUnit(snap.id, snap.data() as Partial<UnitRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    try {
      const normalized = slug.trim().toLowerCase();
      if (!normalized) return null;
      const qSnap = await this.getDb()
        .collection(this.unitsCol)
        .where("slug", "==", normalized)
        .limit(1)
        .get();
      if (qSnap.empty) return null;
      const doc = qSnap.docs[0];
      return normalizeLoadedUnit(doc.id, doc.data() as Partial<UnitRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    try {
      const qSnap = await this.getDb()
        .collection(this.unitsCol)
        .where("idempotencyKey", "==", idempotencyKey)
        .limit(1)
        .get();
      if (qSnap.empty) return null;
      const doc = qSnap.docs[0];
      return normalizeLoadedUnit(doc.id, doc.data() as Partial<UnitRecord>);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listUnits(): Promise<UnitRecord[]> {
    try {
      // Avoid Firestore orderBy("createdAt"), which silently excludes documents missing createdAt.
      const snap = await this.getDb().collection(this.unitsCol).get();
      const loaded = snap.docs.map((d) =>
        normalizeLoadedUnit(d.id, d.data() as Partial<UnitRecord>)
      );
      return sortUnitsDeterministic(loaded);
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listUnitsForUser(yvUserId: string, email: string | null): Promise<UnitRecord[]> {
    const normalizedUid = yvUserId.trim().toLowerCase();
    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    if (!normalizedUid && !normalizedEmail) return [];

    try {
      const db = this.getDb();
      const unitsMap = new Map<string, UnitRecord>();

      if (normalizedUid) {
        const byUidSnap = await db
          .collection(this.unitsCol)
          .where("activeUnitAdminUserIds", "array-contains", normalizedUid)
          .get();
        for (const doc of byUidSnap.docs) {
          unitsMap.set(doc.id, normalizeLoadedUnit(doc.id, doc.data() as Partial<UnitRecord>));
        }
      }

      if (normalizedEmail) {
        const byPendingEmailSnap = await db
          .collection(this.unitsCol)
          .where("pendingUnitAdminEmails", "array-contains", normalizedEmail)
          .get();
        for (const doc of byPendingEmailSnap.docs) {
          if (!unitsMap.has(doc.id)) {
            unitsMap.set(doc.id, normalizeLoadedUnit(doc.id, doc.data() as Partial<UnitRecord>));
          }
        }
      }

      return sortUnitsDeterministic(Array.from(unitsMap.values()));
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    const units = filter?.unitId
      ? (() => this.getUnitById(filter.unitId).then((u) => (u ? [u] : [])))()
      : this.listUnits();

    const resolvedUnits = await units;
    const records: UnitAdminAssignmentRecord[] = [];
    for (const unit of resolvedUnits) {
      for (const entry of unit.unitAdmins || []) {
        if (filter?.status && entry.status !== filter.status) continue;
        records.push(toUnitAdminAssignmentRecord(unit, entry));
      }
    }

    return records.sort(
      (a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime()
    );
  }

  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const normalizedUid = yvUserId.trim().toLowerCase();
    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    if (!normalizedUid && !normalizedEmail) return [];

    const units = await this.listUnitsForUser(yvUserId, email);
    const records: UnitAdminAssignmentRecord[] = [];
    for (const unit of units) {
      for (const entry of unit.unitAdmins || []) {
        const matchesUid =
          Boolean(entry.yvUserId) &&
          entry.yvUserId!.trim().toLowerCase() === normalizedUid;
        const matchesPendingEmail =
          !entry.yvUserId &&
          Boolean(normalizedEmail) &&
          entry.email.trim().toLowerCase() === normalizedEmail;
        if (matchesUid || matchesPendingEmail) {
          records.push(toUnitAdminAssignmentRecord(unit, entry));
        }
      }
    }
    return records;
  }

  async claimUnitAdminInUnit(
    unitId: string,
    yvUserId: string,
    expectedEmail: string,
    displayName?: string | null
  ): Promise<UnitAdminAssignmentRecord | null> {
    const normalizedEmail = expectedEmail.trim().toLowerCase();
    const trimmedUid = yvUserId.trim();
    if (!unitId || !trimmedUid || !normalizedEmail) return null;

    try {
      const db = this.getDb();
      return await db.runTransaction(async (tx) => {
        const unitRef = db.collection(this.unitsCol).doc(unitId);
        const snap = await tx.get(unitRef);
        if (!snap.exists) return null;

        const unit = normalizeLoadedUnit(snap.id, snap.data() as Partial<UnitRecord>);
        const idx = unit.unitAdmins.findIndex(
          (entry) =>
            entry.status === "ACTIVE" &&
            !entry.yvUserId &&
            entry.email.trim().toLowerCase() === normalizedEmail
        );
        if (idx === -1) {
          const alreadyClaimed = unit.unitAdmins.find(
            (entry) =>
              entry.yvUserId &&
              entry.yvUserId.trim().toLowerCase() === trimmedUid.toLowerCase()
          );
          return alreadyClaimed ? toUnitAdminAssignmentRecord(unit, alreadyClaimed) : null;
        }

        // Prevent duplicate assignment if the same yvUserId is already embedded under another entry.
        const existingUidEntry = unit.unitAdmins.find(
          (entry, i) =>
            i !== idx &&
            entry.yvUserId &&
            entry.yvUserId.trim().toLowerCase() === trimmedUid.toLowerCase()
        );
        if (existingUidEntry) {
          return toUnitAdminAssignmentRecord(unit, existingUidEntry);
        }

        const now = new Date().toISOString();
        const prev = unit.unitAdmins[idx];
        const claimed: EmbeddedUnitAdminRecord = {
          ...prev,
          yvUserId: trimmedUid,
          displayName:
            displayName && displayName.trim()
              ? displayName.trim()
              : prev.displayName || normalizedEmail,
          updatedAt: now,
        };
        const nextAdmins = [...unit.unitAdmins];
        nextAdmins[idx] = claimed;

        const nextUnit = prepareUnitDocumentForWrite({
          ...unit,
          unitAdmins: nextAdmins,
          updatedAt: now,
        });
        tx.set(unitRef, nextUnit);
        return toUnitAdminAssignmentRecord(nextUnit, claimed);
      });
    } catch (err) {
      throw wrapFirestoreError(err);
    }
  }
}
