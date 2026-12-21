import type {
  SessionRevocationRecord,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitAdminEntry,
  UnitRecord,
  VmvAdminActiveSessionRecord,
} from "@/types/vmv";
import type { IVmvControlPlaneStore } from "./vmv-types";
import {
  computeUnitAdminDerivedFields,
  normalizeEmail,
  normalizeSlug,
  normalizeUnitDocument,
  normalizeYvUserId,
  unitAdminEntryToRecord,
  upsertUnitAdminEntryInArray,
} from "./vmv-unit-normalizer";

export interface VmvControlPlaneSnapshot {
  units: Record<string, UnitRecord>;
  /** @deprecated Legacy snapshot compatibility only; folded into unit.unitAdmins on import. */
  unitSlugIndex?: Record<string, string>;
  /** @deprecated Legacy snapshot compatibility only; folded into unit.unitAdmins on import. */
  unitAdmins?: Record<string, UnitAdminAssignmentRecord>;
  sessionRevocations?: Record<string, SessionRevocationRecord>;
  activeVmvAdminSession?: VmvAdminActiveSessionRecord | null;
  /** @deprecated Stored directly on unit.idempotencyKey. */
  idempotencyKeys?: Record<string, string>;
}

/**
 * In-memory test/dev mirror of the single-collection `vmv_units` Firestore store.
 * Stores all UnitAdmin assignments directly inside each unit's `unitAdmins` array
 * and enforces atomic slug uniqueness without separate index collections.
 */
export class InMemoryVmvControlPlaneStore implements IVmvControlPlaneStore {
  private units = new Map<string, UnitRecord>();
  private sessionRevocations = new Map<string, SessionRevocationRecord>();
  private activeVmvAdminSession: VmvAdminActiveSessionRecord | null = null;
  private mutexChain: Promise<void> = Promise.resolve();

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value));
  }

  exportSnapshot(): VmvControlPlaneSnapshot {
    const unitAdminsFlat: Record<string, UnitAdminAssignmentRecord> = {};
    const slugIndex: Record<string, string> = {};
    const idemKeys: Record<string, string> = {};

    for (const unit of this.units.values()) {
      slugIndex[unit.slug] = unit.unitId;
      if (unit.idempotencyKey) {
        idemKeys[unit.idempotencyKey] = unit.unitId;
      }
      for (const entry of unit.unitAdmins || []) {
        unitAdminsFlat[entry.assignmentId] = unitAdminEntryToRecord(unit, entry);
      }
    }

    return {
      units: Object.fromEntries(
        Array.from(this.units.entries()).map(([k, v]) => [k, this.clone(v)])
      ),
      unitSlugIndex: slugIndex,
      unitAdmins: unitAdminsFlat,
      sessionRevocations: Object.fromEntries(
        Array.from(this.sessionRevocations.entries()).map(([k, v]) => [k, this.clone(v)])
      ),
      activeVmvAdminSession: this.activeVmvAdminSession
        ? this.clone(this.activeVmvAdminSession)
        : null,
      idempotencyKeys: idemKeys,
    };
  }

  importSnapshot(data?: Partial<VmvControlPlaneSnapshot> | null): void {
    this.units.clear();
    this.sessionRevocations.clear();
    this.activeVmvAdminSession = data?.activeVmvAdminSession
      ? this.clone(data.activeVmvAdminSession)
      : null;

    for (const [k, v] of Object.entries(data?.units || {})) {
      this.units.set(k, this.clone(normalizeUnitDocument(k, v)));
    }

    // Fold any legacy separate unitAdmins snapshot entries into the owning unit doc
    for (const rec of Object.values(data?.unitAdmins || {})) {
      const unit = this.units.get(rec.unitId);
      if (unit) {
        const nextAdmins = upsertUnitAdminEntryInArray(unit.unitAdmins || [], rec);
        const derived = computeUnitAdminDerivedFields(nextAdmins);
        this.units.set(unit.unitId, {
          ...unit,
          unitAdmins: nextAdmins,
          unitAdminEmails: derived.unitAdminEmails,
          unitAdminYvUserIds: derived.unitAdminYvUserIds,
          activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
        });
      }
    }

    for (const [k, v] of Object.entries(data?.sessionRevocations || {})) {
      this.sessionRevocations.set(k, this.clone(v));
    }
  }

  async createUnitAtomic(unit: UnitRecord): Promise<{
    created: boolean;
    reason?: "SLUG_TAKEN" | "UNIT_EXISTS";
    unit?: UnitRecord;
  }> {
    return this.runSerialized(() => {
      const normalizedSlug = normalizeSlug(unit.slug);
      if (this.units.has(unit.unitId)) {
        return { created: false, reason: "UNIT_EXISTS" };
      }
      for (const existing of this.units.values()) {
        if (normalizeSlug(existing.slug) === normalizedSlug) {
          return { created: false, reason: "SLUG_TAKEN" };
        }
      }
      const normalized = normalizeUnitDocument(unit.unitId, {
        ...unit,
        slug: normalizedSlug,
        unitAdmins: Array.isArray(unit.unitAdmins) ? unit.unitAdmins : [],
      });
      this.units.set(normalized.unitId, this.clone(normalized));
      return { created: true, unit: this.clone(normalized) };
    });
  }

  async updateUnit(
    unitId: string,
    updater: (existing: UnitRecord) => { updated: UnitRecord }
  ): Promise<UnitRecord> {
    return this.runSerialized(() => {
      const rawExisting = this.units.get(unitId);
      if (!rawExisting) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(unitId, this.clone(rawExisting));
      const { updated } = updater(this.clone(existing));
      const nextSlug = normalizeSlug(updated.slug);

      if (nextSlug !== existing.slug) {
        for (const other of this.units.values()) {
          if (other.unitId !== unitId && normalizeSlug(other.slug) === nextSlug) {
            const err = new Error(
              `Slug "${nextSlug}" is already allocated to another unit.`
            ) as Error & { status?: number };
            err.status = 409;
            throw err;
          }
        }
      }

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

      this.units.set(unitId, this.clone(normalized));
      return this.clone(normalized);
    });
  }

  async getUnitById(unitId: string): Promise<UnitRecord | null> {
    const unit = this.units.get(unitId);
    return unit ? this.clone(normalizeUnitDocument(unitId, unit)) : null;
  }

  async getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    const normalized = normalizeSlug(slug);
    for (const unit of this.units.values()) {
      if (normalizeSlug(unit.slug) === normalized) {
        return this.clone(normalizeUnitDocument(unit.unitId, unit));
      }
    }
    return null;
  }

  async getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    if (!idempotencyKey) return null;
    for (const unit of this.units.values()) {
      if (unit.idempotencyKey === idempotencyKey) {
        return this.clone(normalizeUnitDocument(unit.unitId, unit));
      }
    }
    return null;
  }

  async saveIdempotencyKey(idempotencyKey: string, unitId: string): Promise<void> {
    if (!idempotencyKey || !unitId) return;
    await this.runSerialized(() => {
      const existing = this.units.get(unitId);
      if (!existing) return;
      this.units.set(unitId, { ...existing, idempotencyKey });
    });
  }

  async listUnits(): Promise<UnitRecord[]> {
    return Array.from(this.units.values())
      .map((u) => normalizeUnitDocument(u.unitId, u))
      .sort((a, b) => {
        const aTime = Date.parse(a.createdAt || a.updatedAt || "") || 0;
        const bTime = Date.parse(b.createdAt || b.updatedAt || "") || 0;
        if (bTime !== aTime) return bTime - aTime;
        return a.unitId.localeCompare(b.unitId);
      })
      .map((u) => this.clone(u));
  }

  async saveUnitAdminAssignment(assignment: UnitAdminAssignmentRecord): Promise<void> {
    return this.runSerialized(() => {
      const rawExisting = this.units.get(assignment.unitId);
      if (!rawExisting) {
        const err = new Error(`Unit "${assignment.unitId}" not found.`) as Error & {
          status?: number;
        };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(assignment.unitId, this.clone(rawExisting));
      const nextUnitAdmins = upsertUnitAdminEntryInArray(existing.unitAdmins || [], assignment);
      const derived = computeUnitAdminDerivedFields(nextUnitAdmins);

      this.units.set(assignment.unitId, {
        ...existing,
        unitAdmins: nextUnitAdmins,
        unitAdminEmails: derived.unitAdminEmails,
        unitAdminYvUserIds: derived.unitAdminYvUserIds,
        activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
        updatedAt: assignment.updatedAt || new Date().toISOString(),
      });
    });
  }

  async getUnitAdminAssignmentById(
    assignmentId: string
  ): Promise<UnitAdminAssignmentRecord | null> {
    for (const unit of this.units.values()) {
      const entry = (unit.unitAdmins || []).find((e) => e.assignmentId === assignmentId);
      if (entry) {
        return this.clone(unitAdminEntryToRecord(unit, entry));
      }
    }
    return null;
  }

  async listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }): Promise<UnitAdminAssignmentRecord[]> {
    const units = filter?.unitId
      ? (() => {
          const found = this.units.get(filter.unitId);
          return found ? [normalizeUnitDocument(found.unitId, found)] : [];
        })()
      : Array.from(this.units.values()).map((u) => normalizeUnitDocument(u.unitId, u));

    const results: UnitAdminAssignmentRecord[] = [];
    for (const unit of units) {
      for (const entry of unit.unitAdmins || []) {
        if (filter?.status && entry.status !== filter.status) continue;
        results.push(this.clone(unitAdminEntryToRecord(unit, entry)));
      }
    }

    return results.sort(
      (a, b) => (Date.parse(b.assignedAt) || 0) - (Date.parse(a.assignedAt) || 0)
    );
  }

  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const normalizedUid = normalizeYvUserId(yvUserId);
    const normalizedEmail = normalizeEmail(email);
    const results: UnitAdminAssignmentRecord[] = [];

    for (const unit of this.units.values()) {
      for (const entry of unit.unitAdmins || []) {
        const entryUid = normalizeYvUserId(entry.yvUserId);
        const entryEmail = normalizeEmail(entry.email);
        const uidMatches =
          Boolean(normalizedUid && entryUid) &&
          entryUid!.toLowerCase() === normalizedUid!.toLowerCase();
        const emailMatchesUnclaimed =
          !entryUid && Boolean(normalizedEmail && entryEmail) && entryEmail === normalizedEmail;
        if (uidMatches || emailMatchesUnclaimed) {
          results.push(this.clone(unitAdminEntryToRecord(unit, entry)));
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
    return this.runSerialized(() => {
      const normalizedEmail = normalizeEmail(expectedEmail);
      const normalizedUid = normalizeYvUserId(yvUserId);
      if (!normalizedUid || !normalizedEmail) return null;

      const candidates = unitId
        ? (() => {
            const u = this.units.get(unitId);
            return u ? [u] : [];
          })()
        : Array.from(this.units.values());

      for (const unit of candidates) {
        const entries = (unit.unitAdmins || []).map((e) => ({ ...e }));
        const idx = entries.findIndex((e) => e.assignmentId === assignmentId);
        if (idx === -1) continue;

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
          this.units.set(unit.unitId, {
            ...unit,
            unitAdmins: entries,
            unitAdminEmails: derived.unitAdminEmails,
            unitAdminYvUserIds: derived.unitAdminYvUserIds,
            activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
            updatedAt: now,
          });
          return this.clone(unitAdminEntryToRecord(unit, updatedEntry));
        }

        return this.clone(unitAdminEntryToRecord(unit, entry));
      }

      return null;
    });
  }

  async removeUnitAdminFromUnit(
    unitId: string,
    assignmentId: string
  ): Promise<UnitAdminEntry | null> {
    return this.runSerialized(() => {
      const rawExisting = this.units.get(unitId);
      if (!rawExisting) {
        const err = new Error("Unit not found.") as Error & { status?: number };
        err.status = 404;
        throw err;
      }

      const existing = normalizeUnitDocument(unitId, this.clone(rawExisting));
      const entries = existing.unitAdmins || [];
      const removed = entries.find((e) => e.assignmentId === assignmentId) || null;
      if (!removed) return null;

      const nextEntries = entries.filter((e) => e.assignmentId !== assignmentId);
      const derived = computeUnitAdminDerivedFields(nextEntries);

      this.units.set(unitId, {
        ...existing,
        unitAdmins: nextEntries,
        unitAdminEmails: derived.unitAdminEmails,
        unitAdminYvUserIds: derived.unitAdminYvUserIds,
        activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
        updatedAt: new Date().toISOString(),
      });

      return this.clone(removed);
    });
  }

  async saveSessionRevocation(record: SessionRevocationRecord): Promise<void> {
    this.sessionRevocations.set(record.key, this.clone(record));
  }

  async getSessionRevocation(key: string): Promise<SessionRevocationRecord | null> {
    const rec = this.sessionRevocations.get(key);
    return rec ? this.clone(rec) : null;
  }

  async replaceActiveVmvAdminSession(params: {
    sessionIdHash: string;
    yvUserId: string;
    issuedAt: string;
    expiresAt: string;
  }): Promise<VmvAdminActiveSessionRecord> {
    return this.runSerialized(() => {
      const nextGeneration = (this.activeVmvAdminSession?.generation ?? 0) + 1;
      const record: VmvAdminActiveSessionRecord = {
        activeSessionIdHash: params.sessionIdHash,
        yvUserId: params.yvUserId,
        issuedAt: params.issuedAt,
        expiresAt: params.expiresAt,
        updatedAt: new Date().toISOString(),
        generation: nextGeneration,
      };
      this.activeVmvAdminSession = this.clone(record);
      return this.clone(record);
    });
  }

  async getActiveVmvAdminSession(): Promise<VmvAdminActiveSessionRecord | null> {
    return this.activeVmvAdminSession ? this.clone(this.activeVmvAdminSession) : null;
  }

  async clearActiveVmvAdminSessionIfMatches(
    sessionIdHash: string,
    _reason?: string
  ): Promise<boolean> {
    return this.runSerialized(() => {
      if (
        !sessionIdHash ||
        !this.activeVmvAdminSession ||
        this.activeVmvAdminSession.activeSessionIdHash !== sessionIdHash
      ) {
        return false;
      }
      this.activeVmvAdminSession = null;
      return true;
    });
  }

  async clearAll(): Promise<void> {
    this.units.clear();
    this.sessionRevocations.clear();
    this.activeVmvAdminSession = null;
  }
}
