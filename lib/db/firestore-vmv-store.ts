import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitApplicationRecord,
  UnitApplicationStatus,
  UnitRecord,
  VmvAuditLogRecord,
  VmvPlatformSettingsRecord,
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
  private readonly appsCol = "vmv_unit_applications";
  private readonly unitAdminsCol = "vmv_unit_admins";
  private readonly platformSettingsCol = "vmv_platform_settings";
  private readonly auditCol = "vmv_audit_logs";
  private readonly revocationsCol = "vmv_revoked_sessions";

  constructor() {
    this.db = getDefaultFirestore();
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.db.runTransaction(async (tx) => {
      const unitRef = this.db.collection(this.unitsCol).doc(unit.unitId);
      const slugRef = this.db.collection(this.slugIndexCol).doc(unit.slug);
      const [unitSnap, slugSnap] = await Promise.all([tx.get(unitRef), tx.get(slugRef)]);

      if (unitSnap.exists) {
        return { created: false, reason: "UNIT_EXISTS" };
      }
      if (slugSnap.exists) {
        return { created: false, reason: "SLUG_TAKEN" };
      }

      const cleanUnit = stripUndefinedDeep(unit);
      tx.create(unitRef, cleanUnit);
      tx.set(slugRef, {
        unitId: unit.unitId,
        slug: unit.slug,
        updatedAt: unit.updatedAt,
      });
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

  async listUnits(): Promise<UnitRecord[]> {
    const snap = await this.db
      .collection(this.unitsCol)
      .orderBy("createdAt", "desc")
      .get();
    return snap.docs.map((d) => d.data() as UnitRecord);
  }

  async saveApplication(application: UnitApplicationRecord): Promise<void> {
    await this.db
      .collection(this.appsCol)
      .doc(application.applicationId)
      .set(stripUndefinedDeep(application));
  }

  async getApplicationById(applicationId: string): Promise<UnitApplicationRecord | null> {
    const snap = await this.db.collection(this.appsCol).doc(applicationId).get();
    return snap.exists ? (snap.data() as UnitApplicationRecord) : null;
  }

  async listApplications(status?: UnitApplicationStatus): Promise<UnitApplicationRecord[]> {
    let q: FirebaseFirestore.Query = this.db.collection(this.appsCol);
    if (status) {
      q = q.where("status", "==", status);
    }
    const snap = await q.get();
    return snap.docs
      .map((d) => d.data() as UnitApplicationRecord)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }

  async listApplicationsByApplicant(userId: string): Promise<UnitApplicationRecord[]> {
    const snap = await this.db
      .collection(this.appsCol)
      .where("applicantUserId", "==", userId)
      .get();
    return snap.docs
      .map((d) => d.data() as UnitApplicationRecord)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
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

  async getPlatformSettings(): Promise<VmvPlatformSettingsRecord | null> {
    const snap = await this.db
      .collection(this.platformSettingsCol)
      .doc("vmv_platform_settings")
      .get();
    return snap.exists ? (snap.data() as VmvPlatformSettingsRecord) : null;
  }

  async savePlatformSettings(settings: VmvPlatformSettingsRecord): Promise<void> {
    await this.db
      .collection(this.platformSettingsCol)
      .doc("vmv_platform_settings")
      .set(stripUndefinedDeep(settings));
  }

  async appendAuditLog(log: VmvAuditLogRecord): Promise<void> {
    await this.db.collection(this.auditCol).doc(log.id).set(stripUndefinedDeep(log));
  }

  async listAuditLogs(limit = 30): Promise<VmvAuditLogRecord[]> {
    const snap = await this.db
      .collection(this.auditCol)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as VmvAuditLogRecord);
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
