import type { ProfileShareTokenRecord } from "@/types/profile-share";
import type {
  IProfileShareTokenStore,
  ShareTokenMutationOutcome,
} from "./profile-share-token-types";

export class InMemoryProfileShareTokenStore implements IProfileShareTokenStore {
  private tokens = new Map<string, ProfileShareTokenRecord>();
  private mutexChain: Promise<void> = Promise.resolve();

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  exportSnapshot(): Record<string, ProfileShareTokenRecord> {
    return Object.fromEntries(
      Array.from(this.tokens.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
    );
  }

  importSnapshot(data?: Record<string, ProfileShareTokenRecord> | null): void {
    this.tokens.clear();
    for (const [k, v] of Object.entries(data || {})) {
      this.tokens.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

  async createToken(record: ProfileShareTokenRecord): Promise<void> {
    await this.runSerialized(() => {
      this.tokens.set(record.tokenHash, JSON.parse(JSON.stringify(record)));
    });
  }

  async getByTokenHash(tokenHash: string): Promise<ProfileShareTokenRecord | null> {
    const rec = this.tokens.get(tokenHash);
    if (!rec) return null;
    return JSON.parse(JSON.stringify(rec));
  }

  async listByProfile(profileId: string): Promise<ProfileShareTokenRecord[]> {
    const target = profileId.trim();
    if (!target) return [];
    const out: ProfileShareTokenRecord[] = [];
    for (const rec of this.tokens.values()) {
      if (rec.profileId === target) {
        out.push(JSON.parse(JSON.stringify(rec)));
      }
    }
    return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async updateByTokenHashAtomic<T = void>(params: {
    tokenHash: string;
    mutate: (existing: ProfileShareTokenRecord) => ShareTokenMutationOutcome<T>;
  }): Promise<ShareTokenMutationOutcome<T> | null> {
    return this.runSerialized(() => {
      const existing = this.tokens.get(params.tokenHash);
      if (!existing) return null;
      const cloned = JSON.parse(JSON.stringify(existing)) as ProfileShareTokenRecord;
      const outcome = params.mutate(cloned);
      this.tokens.set(params.tokenHash, JSON.parse(JSON.stringify(outcome.record)));
      return {
        record: JSON.parse(JSON.stringify(outcome.record)),
        result: outcome.result,
      };
    });
  }

  async clearAll(): Promise<void> {
    this.tokens.clear();
  }
}
