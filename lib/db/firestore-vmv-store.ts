import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import type { IVmvControlPlaneStore } from "./vmv-types";
import { getDefaultFirestore } from "./firebase-registry";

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

export class FirestoreVmvControlPlaneStore implements IVmvControlPlaneStore {
  private db: FirebaseFirestore.Firestore;
  private readonly unitsCol = "vmv_units";
  private readonly slugIndexCol = "vmv_unit_slug_index";
  private readonly unitAdminsCol = "vmv_unit_admins";
  private readonly revocationsCol = "vmv_revoked_sessions";
  private readonly idempotencyCol = "vmv_unit_idempotency";

  constructor() {
    this.db = getDefaultFirestore();
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.db.runTransaction(async (tx) => {
      const normalizedSlug = unit.slug.trim().toLowerCase();
      const unitRef = this.db.collection(this.unitsCol).doc(unit.unitId);
      const slugRef = this.db.collection(this.slugIndexCol).doc(normalizedSlug);
      const slugQuery = this.db
        .collection(this.unitsCol)
        .where("slug", "==", normalizedSlug)
        .limit(1);

      const [unitSnap, slugSnap, slugQuerySnap] = await Promise.all([
        tx.get(unitRef),
        tx.get(slugRef),
        tx.get(slugQuery),
      ]);

      if (unitSnap.exists) {
        return { created: false, reason: "UNIT_EXISTS" };
      }

      if (!slugQuerySnap.empty) {
        return { created: false, reason: "SLUG_TAKEN" };
      }

      if (slugSnap.exists) {
        // Guard against orphaned slug index entries pointing to a deleted/missing unit doc.
        const indexedUnitId = slugSnap.data()?.unitId as string | undefined;
        if (indexedUnitId) {
          const indexedUnitSnap = await tx.get(
            this.db.collection(this.unitsCol).doc(indexedUnitId)
          );
          if (indexedUnitSnap.exists) {
            return { created: false, reason: "SLUG_TAKEN" };
          }
        }
        // Orphaned index entry — reclaim atomically inside this transaction.
      }

      const cleanUnit = stripUndefinedDeep({ ...unit, slug: normalizedSlug });
      tx.create(unitRef, cleanUnit);
      tx.set(slugRef, {
        unitId: cleanUnit.unitId,
        slug: normalizedSlug,
        updatedAt: cleanUnit.updatedAt,
      });
      if (cleanUnit.idempotencyKey) {
        tx.set(
          this.db
            .collection(this.idempotencyCol)
            .doc(encodeURIComponent(cleanUnit.idempotencyKey)),
          {
            unitId: cleanUnit.unitId,
            createdAt: cleanUnit.createdAt,
          }
        );
      }
      return { created: true, unit: cleanUnit };
    });
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    return this.db.runTransaction(async (tx) => {
      const unitRef = this.db.collection(this.unitsCol).doc(unitId);
      const unitSnap = await tx.get(unitRef);
      if (!unitSnap.exists) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = unitSnap.data() as UnitRecord;
      const { updated } = updater(existing);

      if (updated.slug !== existing.slug) {
        const newSlugRef = this.db.collection(this.slugIndexCol).doc(updated.slug);
        const newSlugSnap = await tx.get(newSlugRef);
        if (newSlugSnap.exists && newSlugSnap.data()?.unitId !== unitId) {
          const err = new Error(`Slug "${updated.slug}" is already allocated to another unit.`) as Error & {
            status?: number;
          };
          err.status = 409;
          throw err;
        }
        const oldSlugRef = this.db.collection(this.slugIndexCol).doc(existing.slug);
        tx.delete(oldSlugRef);
        tx.set(newSlugRef, {
          unitId,
          slug: updated.slug,
          updatedAt: updated.updatedAt,
        });
      }

      const cleanUpdated = stripUndefinedDeep(updated);
      tx.set(unitRef, cleanUpdated);
      return cleanUpdated;
    });
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    const snap = await this.db.collection(this.unitsCol).doc(unitId).get();
    return snap.exists ? (snap.data() as UnitRecord) : null;
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    const normalized = slug.trim().toLowerCase();
    const indexSnap = await this.db.collection(this.slugIndexCol).doc(normalized).get();
    if (indexSnap.exists) {
      const unitId = indexSnap.data()?.unitId as string | undefined;
      if (unitId) {
        return this.getUnitById(unitId);
      }
    }
    const qSnap = await this.db
      .collection(this.unitsCol)
      .where("slug", "==", normalized)
      .limit(1)
      .get();
    if (qSnap.empty) return null;
    return qSnap.docs[0].data() as UnitRecord;
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    const snap = await this.db
      .collection(this.idempotencyCol)
      .doc(encodeURIComponent(idempotencyKey))
      .get();
    if (!snap.exists) return null;
    const unitId = snap.data()?.unitId as string | undefined;
    return unitId ? this.getUnitById(unitId) : null;
  }

  async saveIdempotencyKey(idempotencyKey: string, unitId: string): Promise<void> {
    if (!idempotencyKey) return;
    await this.db
      .collection(this.idempotencyCol)
      .doc(encodeURIComponent(idempotencyKey))
      .set({ unitId, createdAt: new Date().toISOString() });
  }

  async listUnits(): Promise<UnitRecord[]> {
    // Do NOT use Firestore orderBy("createdAt"), which silently omits any document
    // missing a createdAt field. Read all unit docs from the authoritative collection
    // and sort deterministically in memory.
    const snap = await this.db.collection(this.unitsCol).get();
    return snap.docs
      .map((d) => {
        const raw = d.data() as Partial<UnitRecord>;
        return {
          ...raw,
          unitId: raw.unitId || d.id,
          slug: typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "",
          name: raw.name || raw.displayName || d.id,
          displayName: raw.displayName || raw.name || d.id,
          unitAdminEmails: Array.isArray(raw.unitAdminEmails) ? raw.unitAdminEmails : [],
        } as UnitRecord;
      })
      .sort((a, b) => {
        const aTime = Date.parse(a.createdAt || a.updatedAt || "") || 0;
        const bTime = Date.parse(b.createdAt || b.updatedAt || "") || 0;
        if (bTime !== aTime) return bTime - aTime;
        return a.unitId.localeCompare(b.unitId);
      });
  }

  async saveUnitAdminAssignment(assignment: UnitAdminAssignmentRecord): Promise<void> {
    await this.db
      .collection(this.unitAdminsCol)
      .doc(assignment.assignmentId)
      .set(stripUndefinedDeep(assignment));
  }

  async getUnitAdminAssignmentById(
    assignmentId: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    const snap = await this.db.collection(this.unitAdminsCol).doc(assignmentId).get();
    return snap.exists ? (snap.data() as UnitAdminAssignmentRecord) : null;
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    let q: FirebaseFirestore.Query = this.db.collection(this.unitAdminsCol);
    if (filter?.unitId) {
      q = q.where("unitId", "==", filter.unitId);
    }
    if (filter?.status) {
      q = q.where("status", "==", filter.status);
    }
    const snap = await q.get();
    return snap.docs
      .map((d) => d.data() as UnitAdminAssignmentRecord)
      .sort((a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime());
  }

  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const byUidSnap = await this.db
      .collection(this.unitAdminsCol)
      .where("yvUserId", "==", yvUserId)
      .get();

    const map = new Map<string, UnitAdminAssignmentRecord>();
    for (const d of byUidSnap.docs) {
      const rec = d.data() as UnitAdminAssignmentRecord;
      map.set(rec.assignmentId, rec);
    }

    if (email) {
      const normalized = email.trim().toLowerCase();
      const byEmailSnap = await this.db
        .collection(this.unitAdminsCol)
        .where("email", "==", normalized)
        .get();
      for (const d of byEmailSnap.docs) {
        const rec = d.data() as UnitAdminAssignmentRecord;
        if (!rec.yvUserId || rec.yvUserId.toLowerCase() === yvUserId.toLowerCase()) {
          map.set(rec.assignmentId, rec);
        }
      }
    }

    return Array.from(map.values());
  }

  async claimUnitAdminAssignment(
    assignmentId: string,
    yvUserId: string,
    expectedEmail: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    const docRef = this.db.collection(this.unitAdminsCol).doc(assignmentId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) return null;
      const rec = snap.data() as UnitAdminAssignmentRecord;
      if (
        !rec.yvUserId &&
        rec.email.trim().toLowerCase() === expectedEmail.trim().toLowerCase()
      ) {
        const updated: UnitAdminAssignmentRecord = {
          ...rec,
          yvUserId,
          updatedAt: new Date().toISOString(),
        };
        tx.set(docRef, stripUndefinedDeep(updated));
        return updated;
      }
      return rec;
    });
  }

  async saveSessionRevocation(record: SessionRevocationRecord): Promise<void> {
    await this.db
      .collection(this.revocationsCol)
      .doc(encodeURIComponent(record.key))
      .set(stripUndefinedDeep(record));
  }

  async getSessionRevocation(key: string): Promise<SessionRevocationRecord | null> {
    const snap = await this.db
      .collection(this.revocationsCol)
      .doc(encodeURIComponent(key))
      .get();
    return snap.exists ? (snap.data() as SessionRevocationRecord) : null;
  }
}
