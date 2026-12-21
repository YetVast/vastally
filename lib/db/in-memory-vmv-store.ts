import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import type { IVmvControlPlaneStore } from "./vmv-types";

export interface VmvControlPlaneSnapshot {
  units: Record<string, UnitRecord>;
  unitSlugIndex: Record<string, string>;
  unitAdmins: Record<string, UnitAdminAssignmentRecord>;
  sessionRevocations: Record<string, SessionRevocationRecord>;
  idempotencyKeys?: Record<string, string>;
}

export class InMemoryVmvControlPlaneStore implements IVmvControlPlaneStore {
  private units = new Map<string, UnitRecord>();
  private unitSlugIndex = new Map<string, string>(); // slug -> unitId
  private unitAdmins = new Map<string, UnitAdminAssignmentRecord>();
  private sessionRevocations = new Map<string, SessionRevocationRecord>();
  private idempotencyKeys = new Map<string, string>(); // key -> unitId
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
      unitAdmins: Object.fromEntries(
        Array.from(this.unitAdmins.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      sessionRevocations: Object.fromEntries(
        Array.from(this.sessionRevocations.entries()).map(([k, v]) => [
          k,
          JSON.parse(JSON.stringify(v)),
        ])
      ),
      idempotencyKeys: Object.fromEntries(this.idempotencyKeys.entries()),
    };
  }

  importSnapshot(data?: Partial<VmvControlPlaneSnapshot> | null): void {
    this.units.clear();
    this.unitSlugIndex.clear();
    this.unitAdmins.clear();
    this.sessionRevocations.clear();
    this.idempotencyKeys.clear();

    for (const [k, v] of Object.entries(data?.units || {})) {
      this.units.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.unitSlugIndex || {})) {
      this.unitSlugIndex.set(k, v);
    }
    for (const [k, v] of Object.entries(data?.unitAdmins || {})) {
      this.unitAdmins.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.sessionRevocations || {})) {
      this.sessionRevocations.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.idempotencyKeys || {})) {
      this.idempotencyKeys.set(k, v);
    }
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.runSerialized(() => {
      const normalizedSlug = unit.slug.trim().toLowerCase();
      if (this.units.has(unit.unitId)) {
        return { created: false, reason: "UNIT_EXISTS" };
      }
      const existingBySlug = this.unitSlugIndex.get(normalizedSlug);
      if (existingBySlug && this.units.has(existingBySlug)) {
        return { created: false, reason: "SLUG_TAKEN" };
      }
      for (const existing of this.units.values()) {
        if ((existing.slug || "").trim().toLowerCase() === normalizedSlug) {
          return { created: false, reason: "SLUG_TAKEN" };
        }
      }
      const cloned: UnitRecord = JSON.parse(JSON.stringify({ ...unit, slug: normalizedSlug }));
      this.units.set(cloned.unitId, cloned);
      this.unitSlugIndex.set(normalizedSlug, cloned.unitId);
      if (cloned.idempotencyKey) {
        this.idempotencyKeys.set(cloned.idempotencyKey, cloned.unitId);
      }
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
    if (unitId) {
      const found = await this.getUnitById(unitId);
      if (found) return found;
    }
    for (const unit of this.units.values()) {
      if ((unit.slug || "").trim().toLowerCase() === normalized) {
        return JSON.parse(JSON.stringify(unit));
      }
    }
    return null;
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    const unitId = this.idempotencyKeys.get(idempotencyKey);
    if (!unitId) return null;
    return this.getUnitById(unitId);
  }

  async saveIdempotencyKey(idempotencyKey: string, unitId: string): Promise<void> {
    if (!idempotencyKey) return;
    this.idempotencyKeys.set(idempotencyKey, unitId);
  }

  async listUnits(): Promise<UnitRecord[]> {
    return Array.from(this.units.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((u) => JSON.parse(JSON.stringify(u)));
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
    this.unitAdmins.clear();
    this.sessionRevocations.clear();
    this.idempotencyKeys.clear();
  }
}
