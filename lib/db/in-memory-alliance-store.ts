import type { AllianceRecord } from "@/types/alliance";
import {
  buildDeterministicAllianceId,
  normalizeLoadedAllianceRecord,
} from "./alliance-helpers";
import type { AllianceMutationOutcome, IAllianceStore } from "./alliance-types";

export class InMemoryAllianceStore implements IAllianceStore {
  private alliances = new Map<string, AllianceRecord>();
  private mutexChain: Promise<void> = Promise.resolve();

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  exportSnapshot(): Record<string, AllianceRecord> {
    return Object.fromEntries(
      Array.from(this.alliances.entries()).map(([k, v]) => [
        k,
        JSON.parse(JSON.stringify(v)),
      ])
    );
  }

  importSnapshot(data?: Record<string, AllianceRecord> | null): void {
    this.alliances.clear();
    for (const [k, v] of Object.entries(data || {})) {
      const normalized = normalizeLoadedAllianceRecord(k, v);
      this.alliances.set(normalized.allianceId, JSON.parse(JSON.stringify(normalized)));
    }
  }

  async getAllianceById(allianceId: string): Promise<AllianceRecord | null> {
    const rec = this.alliances.get(allianceId);
    if (!rec) return null;
    return JSON.parse(JSON.stringify(normalizeLoadedAllianceRecord(allianceId, rec)));
  }

  async getAllianceByProfilePair(
    unitId: string,
    profileIdA: string,
    profileIdB: string
  ): Promise<AllianceRecord | null> {
    const id = buildDeterministicAllianceId(unitId, profileIdA, profileIdB);
    return this.getAllianceById(id);
  }

  async listAlliancesForProfile(profileId: string): Promise<AllianceRecord[]> {
    const target = profileId.trim();
    if (!target) return [];
    const out: AllianceRecord[] = [];
    for (const [id, raw] of this.alliances.entries()) {
      const norm = normalizeLoadedAllianceRecord(id, raw);
      if (norm.participantProfileIds.includes(target)) {
        out.push(JSON.parse(JSON.stringify(norm)));
      }
    }
    return out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async listAlliancesForUser(userId: string): Promise<AllianceRecord[]> {
    const target = userId.trim();
    if (!target) return [];
    const out: AllianceRecord[] = [];
    for (const [id, raw] of this.alliances.entries()) {
      const norm = normalizeLoadedAllianceRecord(id, raw);
      if (norm.participantUserIds.includes(target)) {
        out.push(JSON.parse(JSON.stringify(norm)));
      }
    }
    return out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async upsertAllianceAtomic<T = void>(params: {
    allianceId: string;
    unitId: string;
    profileIdA: string;
    profileIdB: string;
    mutate: (existing: AllianceRecord | null) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T>> {
    return this.runSerialized(() => {
      const rawExisting = this.alliances.get(params.allianceId);
      const existing = rawExisting
        ? (JSON.parse(
            JSON.stringify(normalizeLoadedAllianceRecord(params.allianceId, rawExisting))
          ) as AllianceRecord)
        : null;

      const outcome = params.mutate(existing);
      const normalized = normalizeLoadedAllianceRecord(params.allianceId, outcome.alliance);
      this.alliances.set(params.allianceId, JSON.parse(JSON.stringify(normalized)));
      return {
        alliance: JSON.parse(JSON.stringify(normalized)),
        result: outcome.result,
      };
    });
  }

  async updateAllianceByIdAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T> | null> {
    return this.runSerialized(() => {
      const rawExisting = this.alliances.get(params.allianceId);
      if (!rawExisting) return null;
      const existing = JSON.parse(
        JSON.stringify(normalizeLoadedAllianceRecord(params.allianceId, rawExisting))
      ) as AllianceRecord;

      const outcome = params.mutate(existing);
      const normalized = normalizeLoadedAllianceRecord(params.allianceId, outcome.alliance);
      this.alliances.set(params.allianceId, JSON.parse(JSON.stringify(normalized)));
      return {
        alliance: JSON.parse(JSON.stringify(normalized)),
        result: outcome.result,
      };
    });
  }

  async clearAll(): Promise<void> {
    this.alliances.clear();
  }
}
