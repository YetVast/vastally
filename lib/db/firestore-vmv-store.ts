import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitAdminEntry,
  UnitRecord,
  VmvAdminActiveSessionRecord,
} from "@/types/vmv";
import type { IVmvControlPlaneStore } from "./vmv-types";
import { getVmvFirestore } from "./firebase-registry";
import {
  computeUnitAdminDerivedFields,
  normalizeEmail,
  normalizeSlug,
  normalizeUnitDocument,
  normalizeYvUserId,
  stripUndefinedDeep,
  unitAdminEntryToRecord,
  upsertUnitAdminEntryInArray,
  VMV_UNITS_COLLECTION,
} from "./vmv-unit-normalizer";

/**
 * Single-collection Cloud Firestore implementation for VMV.
 *
 * Mandatory architecture:
 * - Uses EXACTLY ONE Firestore collection: `vmv_units`.
 * - Uses EXACTLY ONE document per unit, keyed by `unit.unitId`.
 * - Stores all unit details, lifecycle status, provisioning state, storage config,
 *   branding/theme/features, contact metadata, and embedded `unitAdmins[]` inside
 *   that single document.
 * - Never creates slug-index, UnitAdmin, application, idempotency, settings,
 *   audit-log, or session-revocation collections, nor any `recordType` discriminator.
 */
export const VMV_RUNTIME_STATE_COLLECTION = "vmv_runtime_state" as const;
export const VMV_ADMIN_SESSION_DOC_ID = "admin_session" as const;

export class FirestoreVmvControlPlaneStore implements IVmvControlPlaneStore {
  private db: FirebaseFirestore.Firestore;
  private readonly unitsCol = VMV_UNITS_COLLECTION;
  private warnedNoRevocationCol = false;

  constructor(firestore?: FirebaseFirestore.Firestore) {
    this.db = firestore ?? getVmvFirestore();
  }

  private unitsRef() {
    return this.db.collection(this.unitsCol);
  }

  private adminSessionRef() {
    return this.db.collection(VMV_RUNTIME_STATE_COLLECTION).doc(VMV_ADMIN_SESSION_DOC_ID);
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.db.runTransaction(async (tx) => {
      const normalizedSlug = normalizeSlug(unit.slug);
      const unitRef = this.unitsRef().doc(unit.unitId);
      const slugQuery = this.unitsRef().where("slug", "==", normalizedSlug).limit(1);

      const [unitSnap, slugQuerySnap] = await Promise.all([
        tx.get(unitRef),
        tx.get(slugQuery),
      ]);

      if (unitSnap.exists) {
        return { created: false, reason: "UNIT_EXISTS" };
      }

      if (!slugQuerySnap.empty) {
        return { created: false, reason: "SLUG_TAKEN" };
      }

      const normalized = normalizeUnitDocument(unit.unitId, {
        ...unit,
        slug: normalizedSlug,
        unitAdmins: Array.isArray(unit.unitAdmins) ? unit.unitAdmins : [],
      });

      const cleanUnit = stripUndefinedDeep(normalized);
      tx.create(unitRef, cleanUnit);
      return { created: true, unit: cleanUnit };
    });
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    return this.db.runTransaction(async (tx) => {
      const unitRef = this.unitsRef().doc(unitId);
      const unitSnap = await tx.get(unitRef);
      if (!unitSnap.exists) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(unitSnap.id, unitSnap.data() as Partial<UnitRecord>);
      const { updated } = updater(existing);
      const nextSlug = normalizeSlug(updated.slug);

      if (nextSlug !== existing.slug) {
        const slugQuery = this.unitsRef().where("slug", "==", nextSlug).limit(2);
        const slugSnap = await tx.get(slugQuery);
        const conflict = slugSnap.docs.find((d) => d.id !== unitId);
        if (conflict) {
          const err = new Error(
            `Slug "${nextSlug}" is already allocated to another unit.`
          ) as Error & { status?: number };
          err.status = 409;
          throw err;
        }
      }

      // Preserve existing embedded unitAdmins if updater didn't explicitly supply a replacement
      const mergedUnitAdmins = Array.isArray(updated.unitAdmins)
        ? updated.unitAdmins
        : existing.unitAdmins || [];

      const normalized = normalizeUnitDocument(unitId, {
        ...existing,
        ...updated,
        unitId,
        slug: nextSlug,
        unitAdmins: mergedUnitAdmins,
      });

      const cleanUpdated = stripUndefinedDeep(normalized);
      tx.set(unitRef, cleanUpdated);
      return cleanUpdated;
    });
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    if (!unitId) return null;
    const snap = await this.unitsRef().doc(unitId).get();
    if (!snap.exists) return null;
    return normalizeUnitDocument(snap.id, snap.data() as Partial<UnitRecord>);
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    const normalized = normalizeSlug(slug);
    if (!normalized) return null;
    const qSnap = await this.unitsRef().where("slug", "==", normalized).limit(1).get();
    if (qSnap.empty) return null;
    const doc = qSnap.docs[0]!;
    return normalizeUnitDocument(doc.id, doc.data() as Partial<UnitRecord>);
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    const qSnap = await this.unitsRef()
      .where("idempotencyKey", "==", idempotencyKey)
      .limit(1)
      .get();
    if (qSnap.empty) return null;
    const doc = qSnap.docs[0]!;
    return normalizeUnitDocument(doc.id, doc.data() as Partial<UnitRecord>);
  }

  async saveIdempotencyKey(idempotencyKey: string, unitId: string): Promise<void> {
    if (!idempotencyKey || !unitId) return;
    await this.db.runTransaction(async (tx) => {
      const unitRef = this.unitsRef().doc(unitId);
      const snap = await tx.get(unitRef);
      if (!snap.exists) return;
      tx.update(unitRef, { idempotencyKey });
    });
  }

  async listUnits(): Promise<UnitRecord[]> {
    // Do NOT use Firestore orderBy("createdAt"), which silently omits any document
    // missing a createdAt field. Read all unit docs from the single collection
    // and sort deterministically in memory.
    const snap = await this.unitsRef().get();
    return snap.docs
      .map((d) => normalizeUnitDocument(d.id, d.data() as Partial<UnitRecord>))
      .sort((a, b) => {
        const aTime = Date.parse(a.createdAt || a.updatedAt || "") || 0;
        const bTime = Date.parse(b.createdAt || b.updatedAt || "") || 0;
        if (bTime !== aTime) return bTime - aTime;
        return a.unitId.localeCompare(b.unitId);
      });
  }

  async saveUnitAdminAssignment(assignment: UnitAdminAssignmentRecord): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const unitRef = this.unitsRef().doc(assignment.unitId);
      const snap = await tx.get(unitRef);
      if (!snap.exists) {
        const err = new Error(`Unit "${assignment.unitId}" not found.`) as Error & {
          status?: number;
        };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(snap.id, snap.data() as Partial<UnitRecord>);
      const nextUnitAdmins = upsertUnitAdminEntryInArray(existing.unitAdmins || [], assignment);
      const derived = computeUnitAdminDerivedFields(nextUnitAdmins);
      const now = assignment.updatedAt || new Date().toISOString();

      const cleanUpdated = stripUndefinedDeep({
        ...existing,
        unitAdmins: nextUnitAdmins,
        unitAdminEmails: derived.unitAdminEmails,
        unitAdminYvUserIds: derived.unitAdminYvUserIds,
        activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
        updatedAt: now,
      });

      tx.set(unitRef, cleanUpdated);
    });
  }

  async getUnitAdminAssignmentById(
    assignmentId: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    if (!assignmentId) return null;
    const units = await this.listUnits();
    for (const unit of units) {
      const entry = (unit.unitAdmins || []).find((e) => e.assignmentId === assignmentId);
      if (entry) {
        return unitAdminEntryToRecord(unit, entry);
      }
    }
    return null;
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    const units = filter?.unitId
      ? await this.getUnitById(filter.unitId).then((u) => (u ? [u] : []))
      : await this.listUnits();

    const records: UnitAdminAssignmentRecord[] = [];
    for (const unit of units) {
      for (const entry of unit.unitAdmins || []) {
        if (filter?.status && entry.status !== filter.status) continue;
        records.push(unitAdminEntryToRecord(unit, entry));
      }
    }

    return records.sort(
      (a, b) => (Date.parse(b.assignedAt) || 0) - (Date.parse(a.assignedAt) || 0)
    );
  }

  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const normalizedUid = normalizeYvUserId(yvUserId);
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedUid && !normalizedEmail) return [];

    const unitMap = new Map<string, UnitRecord>();

    const queries: Promise<FirebaseFirestore.QuerySnapshot>[] = [];
    if (normalizedUid) {
      queries.push(
        this.unitsRef().where("unitAdminYvUserIds", "array-contains", normalizedUid).get()
      );
    }
    if (normalizedEmail) {
      queries.push(
        this.unitsRef().where("unitAdminEmails", "array-contains", normalizedEmail).get()
      );
    }

    const snaps = await Promise.all(queries);
    for (const snap of snaps) {
      for (const doc of snap.docs) {
        if (!unitMap.has(doc.id)) {
          unitMap.set(doc.id, normalizeUnitDocument(doc.id, doc.data() as Partial<UnitRecord>));
        }
      }
    }

    const results: UnitAdminAssignmentRecord[] = [];
    for (const unit of unitMap.values()) {
      for (const entry of unit.unitAdmins || []) {
        const entryUid = normalizeYvUserId(entry.yvUserId);
        const entryEmail = normalizeEmail(entry.email);
        const uidMatches =
          Boolean(normalizedUid && entryUid) &&
          entryUid!.toLowerCase() === normalizedUid!.toLowerCase();
        const emailMatchesUnclaimed =
          !entryUid && Boolean(normalizedEmail && entryEmail) && entryEmail === normalizedEmail;
        if (uidMatches || emailMatchesUnclaimed) {
          results.push(unitAdminEntryToRecord(unit, entry));
        }
      }
    }

    return results;
  }

  async claimUnitAdminAssignment(
    assignmentId: string,
    yvUserId: string,
    expectedEmail: string,
    unitId?: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    const normalizedEmail = normalizeEmail(expectedEmail);
    const normalizedUid = normalizeYvUserId(yvUserId);
    if (!assignmentId || !normalizedUid || !normalizedEmail) return null;

    let targetUnitId = unitId;
    if (!targetUnitId) {
      const candidatesSnap = await this.unitsRef()
        .where("unitAdminEmails", "array-contains", normalizedEmail)
        .get();
      for (const doc of candidatesSnap.docs) {
        const unit = normalizeUnitDocument(doc.id, doc.data() as Partial<UnitRecord>);
        if ((unit.unitAdmins || []).some((e) => e.assignmentId === assignmentId)) {
          targetUnitId = unit.unitId;
          break;
        }
      }
    }

    if (!targetUnitId) return null;

    const unitRef = this.unitsRef().doc(targetUnitId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(unitRef);
      if (!snap.exists) return null;
      const existing = normalizeUnitDocument(snap.id, snap.data() as Partial<UnitRecord>);
      const entries = (existing.unitAdmins || []).map((e) => ({ ...e }));
      const idx = entries.findIndex((e) => e.assignmentId === assignmentId);
      if (idx === -1) return null;

      const entry = entries[idx]!;
      if (!entry.yvUserId && normalizeEmail(entry.email) === normalizedEmail) {
        const now = new Date().toISOString();
        const updatedEntry: UnitAdminEntry = {
          ...entry,
          yvUserId: normalizedUid,
          updatedAt: now,
          updatedByYvUserId: normalizedUid,
        };
        entries[idx] = updatedEntry;
        const derived = computeUnitAdminDerivedFields(entries);
        tx.set(
          unitRef,
          stripUndefinedDeep({
            ...existing,
            unitAdmins: entries,
            unitAdminEmails: derived.unitAdminEmails,
            unitAdminYvUserIds: derived.unitAdminYvUserIds,
            activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
            updatedAt: now,
          })
        );
        return unitAdminEntryToRecord(existing, updatedEntry);
      }

      return unitAdminEntryToRecord(existing, entry);
    });
  }

  async removeUnitAdminFromUnit(
    unitId: string,
    assignmentId: string
  ): Promise<UnitAdminEntry | null> {
    return this.db.runTransaction(async (tx) => {
      const unitRef = this.unitsRef().doc(unitId);
      const snap = await tx.get(unitRef);
      if (!snap.exists) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(snap.id, snap.data() as Partial<UnitRecord>);
      const entries = existing.unitAdmins || [];
      const removed = entries.find((e) => e.assignmentId === assignmentId) || null;
      if (!removed) return null;

      const nextEntries = entries.filter((e) => e.assignmentId !== assignmentId);
      const derived = computeUnitAdminDerivedFields(nextEntries);
      const now = new Date().toISOString();

      tx.set(
        unitRef,
        stripUndefinedDeep({
          ...existing,
          unitAdmins: nextEntries,
          unitAdminEmails: derived.unitAdminEmails,
          unitAdminYvUserIds: derived.unitAdminYvUserIds,
          activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
          updatedAt: now,
        })
      );

      return removed;
    });
  }

  async saveSessionRevocation(_record: SessionRevocationRecord): Promise<void> {
    // By architectural mandate, VMV Firestore uses strictly the single `vmv_units`
    // collection and never creates a separate session-revocation collection.
    // UnitAdmin removal/suspension is enforced live against `vmv_units/{unitId}.unitAdmins`.
    if (!this.warnedNoRevocationCol) {
      this.warnedNoRevocationCol = true;
      console.warn(
        "Skipping separate Firestore session-revocation write: VMV uses strictly the single `vmv_units` collection. UnitAdmin status changes take effect live on every request."
      );
    }
  }

  async getSessionRevocation(_key: string): Promise<SessionRevocationRecord | null> {
    return null;
  }

  async replaceActiveVmvAdminSession(params: {
    sessionIdHash: string;
    yvUserId: string;
    issuedAt: string;
    expiresAt: string;
  }): Promise<VmvAdminActiveSessionRecord> {
    const ref = this.adminSessionRef();
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists
        ? (snap.data() as Partial<VmvAdminActiveSessionRecord>)
        : undefined;
      const nextGeneration = (typeof prev?.generation === "number" ? prev.generation : 0) + 1;
      const record: VmvAdminActiveSessionRecord = {
        activeSessionIdHash: params.sessionIdHash,
        yvUserId: params.yvUserId,
        issuedAt: params.issuedAt,
        expiresAt: params.expiresAt,
        updatedAt: new Date().toISOString(),
        generation: nextGeneration,
      };
      tx.set(ref, record);
      return record;
    });
  }

  async getActiveVmvAdminSession(): Promise<VmvAdminActiveSessionRecord | null> {
    const snap = await this.adminSessionRef().get();
    if (!snap.exists) return null;
    const data = snap.data() as Partial<VmvAdminActiveSessionRecord> | undefined;
    if (!data?.activeSessionIdHash || !data.yvUserId || !data.expiresAt) {
      return null;
    }
    return {
      activeSessionIdHash: data.activeSessionIdHash,
      yvUserId: data.yvUserId,
      issuedAt: data.issuedAt || data.updatedAt || "",
      expiresAt: data.expiresAt,
      updatedAt: data.updatedAt || data.issuedAt || "",
      generation: typeof data.generation === "number" ? data.generation : 1,
    };
  }

  async clearActiveVmvAdminSessionIfMatches(
    sessionIdHash: string,
    _reason?: string
  ): Promise<boolean> {
    if (!sessionIdHash) return false;
    const ref = this.adminSessionRef();
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return false;
      const data = snap.data() as Partial<VmvAdminActiveSessionRecord> | undefined;
      if (!data?.activeSessionIdHash || data.activeSessionIdHash !== sessionIdHash) {
        return false;
      }
      tx.delete(ref);
      return true;
    });
  }
}
