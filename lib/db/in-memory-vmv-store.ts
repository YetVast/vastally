import type {
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import {
  normalizeLoadedUnit,
  prepareUnitDocumentForWrite,
  sortUnitsDeterministic,
  toUnitAdminAssignmentRecord,
} from "./vmv-document-helpers";
import type { IVmvControlPlaneStore } from "./vmv-types";

export interface VmvControlPlaneSnapshot {
  units: Record<string, UnitRecord>;
}

/**
 * In-memory single-collection (`vmv_units`) mirror strictly for unit tests and
 * non-production local runs. Never used as a production fallback.
 */
export class InMemoryVmvControlPlaneStore implements IVmvControlPlaneStore {
  private units = new Map<string, UnitRecord>();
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
    };
  }

  importSnapshot(data?: Partial<VmvControlPlaneSnapshot> | null): void {
    this.units.clear();
    for (const [k, v] of Object.entries(data?.units || {})) {
      const normalized = normalizeLoadedUnit(k, v);
      this.units.set(normalized.unitId, JSON.parse(JSON.stringify(normalized)));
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
        return { created: false, reason: "UNIT_EXISTS" as const };
      }
      for (const existing of this.units.values()) {
        if ((existing.slug || "").trim().toLowerCase() === normalizedSlug) {
          return { created: false, reason: "SLUG_TAKEN" as const };
        }
      }
      const clean = prepareUnitDocumentForWrite({ ...unit, slug: normalizedSlug });
      this.units.set(clean.unitId, JSON.parse(JSON.stringify(clean)));
      return {
        created: true,
        unit: JSON.parse(JSON.stringify(normalizeLoadedUnit(clean.unitId, clean))),
      };
    });
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    return this.runSerialized(() => {
      const existingRaw = this.units.get(unitId);
      if (!existingRaw) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = normalizeLoadedUnit(unitId, JSON.parse(JSON.stringify(existingRaw)));
      const { updated } = updater(JSON.parse(JSON.stringify(existing)));
      const normalizedUpdatedSlug = updated.slug.trim().toLowerCase();

      if (normalizedUpdatedSlug !== existing.slug.trim().toLowerCase()) {
        for (const [otherId, other] of this.units.entries()) {
          if (otherId !== unitId && other.slug.trim().toLowerCase() === normalizedUpdatedSlug) {
            const err = new Error(
              `Slug "${normalizedUpdatedSlug}" is already allocated to another unit.`
            ) as Error & { status?: number };
            err.status = 409;
            throw err;
          }
        }
      }

      const clean = prepareUnitDocumentForWrite({
        ...updated,
        unitId: existing.unitId,
        slug: normalizedUpdatedSlug,
        createdAt: existing.createdAt,
        createdByYvUserId: existing.createdByYvUserId,
        createdByUserId: existing.createdByYvUserId,
      });
      this.units.set(existing.unitId, JSON.parse(JSON.stringify(clean)));
      return JSON.parse(JSON.stringify(normalizeLoadedUnit(existing.unitId, clean)));
    });
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    const unit = this.units.get(unitId);
    return unit ? JSON.parse(JSON.stringify(normalizeLoadedUnit(unitId, unit))) : null;
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;
    for (const [docId, unit] of this.units.entries()) {
      if ((unit.slug || "").trim().toLowerCase() === normalized) {
        return JSON.parse(JSON.stringify(normalizeLoadedUnit(docId, unit)));
      }
    }
    return null;
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    for (const [docId, unit] of this.units.entries()) {
      if (unit.idempotencyKey === idempotencyKey) {
        return JSON.parse(JSON.stringify(normalizeLoadedUnit(docId, unit)));
      }
    }
    return null;
  }

  async listUnits(): Promise<UnitRecord[]> {
    const loaded = Array.from(this.units.entries()).map(([docId, unit]) =>
      JSON.parse(JSON.stringify(normalizeLoadedUnit(docId, unit))) as UnitRecord
    );
    return sortUnitsDeterministic(loaded);
  }

  async listUnitsForUser(yvUserId: string, email: string | null): Promise<UnitRecord[]> {
    const normalizedUid = yvUserId.trim().toLowerCase();
    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    if (!normalizedUid && !normalizedEmail) return [];

    const matched: UnitRecord[] = [];
    for (const [docId, raw] of this.units.entries()) {
      const unit = normalizeLoadedUnit(docId, raw);
      const hasActiveUid =
        Boolean(normalizedUid) &&
        (unit.activeUnitAdminUserIds || []).includes(normalizedUid);
      const hasPendingEmail =
        normalizedEmail !== null &&
        (unit.pendingUnitAdminEmails || []).includes(normalizedEmail);
      if (hasActiveUid || hasPendingEmail) {
        matched.push(JSON.parse(JSON.stringify(unit)) as UnitRecord);
      }
    }
    return sortUnitsDeterministic(matched);
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    const units = filter?.unitId
      ? (() => {
          const raw = this.units.get(filter.unitId);
          return raw ? [normalizeLoadedUnit(filter.unitId, raw)] : [];
        })()
      : await this.listUnits();

    const records: UnitAdminAssignmentRecord[] = [];
    for (const unit of units) {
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

    return this.runSerialized(() => {
      const raw = this.units.get(unitId);
      if (!raw) return null;
      const unit = normalizeLoadedUnit(unitId, raw);

      const idx = unit.unitAdmins.findIndex(
        (entry) =>
          entry.status === "ACTIVE" &&
          !entry.yvUserId &&
          entry.email.trim().toLowerCase() === normalizedEmail
      );
      if (idx === -1) {
        const existingUid = unit.unitAdmins.find(
          (entry) =>
            entry.yvUserId &&
            entry.yvUserId.trim().toLowerCase() === trimmedUid.toLowerCase()
        );
        return existingUid ? toUnitAdminAssignmentRecord(unit, existingUid) : null;
      }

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
      this.units.set(unitId, JSON.parse(JSON.stringify(nextUnit)));
      return toUnitAdminAssignmentRecord(nextUnit, claimed);
    });
  }

  async clearAll(): Promise<void> {
    this.units.clear();
  }
}
