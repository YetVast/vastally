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

export interface VmvControlPlaneSnapshot {
  units: Record<string, UnitRecord>;
  unitSlugIndex: Record<string, string>;
  applications: Record<string, UnitApplicationRecord>;
  unitAdmins: Record<string, UnitAdminAssignmentRecord>;
  platformSettings: VmvPlatformSettingsRecord | null;
  auditLogs: Record<string, VmvAuditLogRecord>;
  sessionRevocations: Record<string, SessionRevocationRecord>;
}

export class InMemoryVmvControlPlaneStore implements IVmvControlPlaneStore {
  private units = new Map<string, UnitRecord>();
  private unitSlugIndex = new Map<string, string>(); // slug -> unitId
  private applications = new Map<string, UnitApplicationRecord>();
  private unitAdmins = new Map<string, UnitAdminAssignmentRecord>();
  private platformSettings: VmvPlatformSettingsRecord | null = null;
  private auditLogs = new Map<string, VmvAuditLogRecord>();
  private sessionRevocations = new Map<string, SessionRevocationRecord>();
  private mutexChain: Promise<void> = Promise.resolve();

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  exportSnapshot(): VmvControlPlaneSnapshot {
    return {
      units: Object.fromEntries(
        Array.from(this.units.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      unitSlugIndex: Object.fromEntries(this.unitSlugIndex.entries()),
      applications: Object.fromEntries(
        Array.from(this.applications.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      unitAdmins: Object.fromEntries(
        Array.from(this.unitAdmins.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      platformSettings: this.platformSettings
        ? JSON.parse(JSON.stringify(this.platformSettings))
        : null,
      auditLogs: Object.fromEntries(
        Array.from(this.auditLogs.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      sessionRevocations: Object.fromEntries(
        Array.from(this.sessionRevocations.entries()).map(([k, v]) => [
          k,
          JSON.parse(JSON.stringify(v)),
        ])
      ),
    };
  }

  importSnapshot(data?: Partial<VmvControlPlaneSnapshot> | null): void {
    this.units.clear();
    this.unitSlugIndex.clear();
    this.applications.clear();
    this.unitAdmins.clear();
    this.auditLogs.clear();
    this.sessionRevocations.clear();
    this.platformSettings = data?.platformSettings
      ? JSON.parse(JSON.stringify(data.platformSettings))
      : null;

    for (const [k, v] of Object.entries(data?.units || {})) {
      this.units.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.unitSlugIndex || {})) {
      this.unitSlugIndex.set(k, v);
    }
    for (const [k, v] of Object.entries(data?.applications || {})) {
      this.applications.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.unitAdmins || {})) {
      this.unitAdmins.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.auditLogs || {})) {
      this.auditLogs.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.sessionRevocations || {})) {
      this.sessionRevocations.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.runSerialized(() => {
      if (this.units.has(unit.unitId)) {
        return { created: false, reason: "UNIT_EXISTS" };
      }
      const existingBySlug = this.unitSlugIndex.get(unit.slug);
      if (existingBySlug) {
        return { created: false, reason: "SLUG_TAKEN" };
      }
      const cloned: UnitRecord = JSON.parse(JSON.stringify(unit));
      this.units.set(unit.unitId, cloned);
      this.unitSlugIndex.set(unit.slug, unit.unitId);
      return { created: true, unit: JSON.parse(JSON.stringify(cloned)) };
    });
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    return this.runSerialized(() => {
      const existing = this.units.get(unitId);
      if (!existing) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const { updated } = updater(JSON.parse(JSON.stringify(existing)));
      if (updated.slug !== existing.slug) {
        const conflictId = this.unitSlugIndex.get(updated.slug);
        if (conflictId && conflictId !== unitId) {
          const err = new Error(`Slug "${updated.slug}" is already allocated to another unit.`) as Error & {
            status?: number;
          };
          err.status = 409;
          throw err;
        }
        this.unitSlugIndex.delete(existing.slug);
        this.unitSlugIndex.set(updated.slug, unitId);
        // Keep denormalized unitSlug updated on assignments
        for (const [assignId, assign] of this.unitAdmins.entries()) {
          if (assign.unitId === unitId) {
            this.unitAdmins.set(assignId, { ...assign, unitSlug: updated.slug });
          }
        }
      }

      const cloned: UnitRecord = JSON.parse(JSON.stringify(updated));
      this.units.set(unitId, cloned);
      return JSON.parse(JSON.stringify(cloned));
    });
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    const unit = this.units.get(unitId);
    return unit ? JSON.parse(JSON.stringify(unit)) : null;
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    const normalized = slug.trim().toLowerCase();
    const unitId = this.unitSlugIndex.get(normalized);
    if (!unitId) return null;
    return this.getUnitById(unitId);
  }

  async listUnits(): Promise<UnitRecord[]> {
    return Array.from(this.units.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((u) => JSON.parse(JSON.stringify(u)));
  }

  async saveApplication(application: UnitApplicationRecord): Promise<void> {
    this.applications.set(application.applicationId, JSON.parse(JSON.stringify(application)));
  }

  async getApplicationById(applicationId: string): Promise<UnitApplicationRecord | null> {
    const app = this.applications.get(applicationId);
    return app ? JSON.parse(JSON.stringify(app)) : null;
  }

  async listApplications(status?: UnitApplicationStatus): Promise<UnitApplicationRecord[]> {
    let list = Array.from(this.applications.values());
    if (status) {
      list = list.filter((a) => a.status === status);
    }
    return list
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
      .map((a) => JSON.parse(JSON.stringify(a)));
  }

  async listApplicationsByApplicant(userId: string): Promise<UnitApplicationRecord[]> {
    return Array.from(this.applications.values())
      .filter((a) => a.applicantUserId === userId)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
      .map((a) => JSON.parse(JSON.stringify(a)));
  }

  async saveUnitAdminAssignment(assignment: UnitAdminAssignmentRecord): Promise<void> {
    this.unitAdmins.set(assignment.assignmentId, JSON.parse(JSON.stringify(assignment)));
  }

  async getUnitAdminAssignmentById(
    assignmentId: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    const rec = this.unitAdmins.get(assignmentId);
    return rec ? JSON.parse(JSON.stringify(rec)) : null;
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    let list = Array.from(this.unitAdmins.values());
    if (filter?.unitId) {
      list = list.filter((a) => a.unitId === filter.unitId);
    }
    if (filter?.status) {
      list = list.filter((a) => a.status === filter.status);
    }
    return list
      .sort((a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime())
      .map((a) => JSON.parse(JSON.stringify(a)));
  }

  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    return Array.from(this.unitAdmins.values())
      .filter((a) => {
        if (a.yvUserId) {
          return a.yvUserId.toLowerCase() === yvUserId.toLowerCase();
        }
        return Boolean(normalizedEmail && a.email.trim().toLowerCase() === normalizedEmail);
      })
      .map((a) => JSON.parse(JSON.stringify(a)));
  }

  async claimUnitAdminAssignment(
    assignmentId: string,
    yvUserId: string,
    expectedEmail: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    return this.runSerialized(() => {
      const rec = this.unitAdmins.get(assignmentId);
      if (!rec) return null;
      if (
        !rec.yvUserId &&
        rec.email.trim().toLowerCase() === expectedEmail.trim().toLowerCase()
      ) {
        const updated: UnitAdminAssignmentRecord = {
          ...rec,
          yvUserId,
          updatedAt: new Date().toISOString(),
        };
        this.unitAdmins.set(assignmentId, JSON.parse(JSON.stringify(updated)));
        return JSON.parse(JSON.stringify(updated));
      }
      return JSON.parse(JSON.stringify(rec));
    });
  }

  async getPlatformSettings(): Promise<VmvPlatformSettingsRecord | null> {
    return this.platformSettings ? JSON.parse(JSON.stringify(this.platformSettings)) : null;
  }

  async savePlatformSettings(settings: VmvPlatformSettingsRecord): Promise<void> {
    this.platformSettings = JSON.parse(JSON.stringify(settings));
  }

  async appendAuditLog(log: VmvAuditLogRecord): Promise<void> {
    this.auditLogs.set(log.id, JSON.parse(JSON.stringify(log)));
  }

  async listAuditLogs(limit = 30): Promise<VmvAuditLogRecord[]> {
    return Array.from(this.auditLogs.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit)
      .map((l) => JSON.parse(JSON.stringify(l)));
  }

  async saveSessionRevocation(record: SessionRevocationRecord): Promise<void> {
    this.sessionRevocations.set(record.key, JSON.parse(JSON.stringify(record)));
  }

  async getSessionRevocation(key: string): Promise<SessionRevocationRecord | null> {
    const rec = this.sessionRevocations.get(key);
    return rec ? JSON.parse(JSON.stringify(rec)) : null;
  }

  async clearAll(): Promise<void> {
    this.units.clear();
    this.unitSlugIndex.clear();
    this.applications.clear();
    this.unitAdmins.clear();
    this.platformSettings = null;
    this.auditLogs.clear();
    this.sessionRevocations.clear();
  }
}
