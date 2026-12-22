import { SeekerRecord } from "@/types/seeker";
import { CreateSeekerAtomicResult, ISeekerStore } from "./seeker-types";

export class InMemorySeekerStore implements ISeekerStore {
  private seekers = new Map<string, SeekerRecord>();
  private nameIndex = new Map<string, string>(); // nameKeyHash -> seekerUniqueId
  private mutexChain: Promise<void> = Promise.resolve();

  exportSnapshot(): {
    seekers: Record<string, SeekerRecord>;
    seekerNameIndex: Record<string, string>;
  } {
    return {
      seekers: Object.fromEntries(
        Array.from(this.seekers.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      seekerNameIndex: Object.fromEntries(this.nameIndex.entries()),
    };
  }

  importSnapshot(data: {
    seekers?: Record<string, SeekerRecord>;
    seekerNameIndex?: Record<string, string>;
  }): void {
    this.seekers.clear();
    this.nameIndex.clear();
    for (const [k, v] of Object.entries(data?.seekers || {})) {
      this.seekers.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.seekerNameIndex || {})) {
      this.nameIndex.set(k, v);
    }
  }

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    idempotencyKey?: string;
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult> {
    return this.runSerialized(() => {
      const {
        baseId,
        nameKeyHash,
        normalizedFirstName,
        normalizedSurname,
        idempotencyKey,
        buildRecord,
      } = params;

      if (idempotencyKey) {
        for (const existing of this.seekers.values()) {
          if (!existing.isDeleted && existing.idempotencyKey === idempotencyKey) {
            return {
              created: true,
              seeker: JSON.parse(JSON.stringify(existing)),
              deduplicated: true,
            };
          }
        }
      }

      const indexedId = this.nameIndex.get(nameKeyHash);
      if (indexedId) {
        const existing = this.seekers.get(indexedId);
        if (existing && !existing.isDeleted) {
          return {
            created: false,
            duplicateOfSeekerId: existing.seekerUniqueId,
          };
        }
      }

      for (const existing of this.seekers.values()) {
        if (
          !existing.isDeleted &&
          existing.normalizedFirstName === normalizedFirstName &&
          existing.normalizedSurname === normalizedSurname
        ) {
          return {
            created: false,
            duplicateOfSeekerId: existing.seekerUniqueId,
          };
        }
      }

      let finalId = baseId;
      let suffix = 1;
      const maxAttempts = 500;
      while (suffix <= maxAttempts) {
        finalId = suffix === 1 ? baseId : `${baseId}${suffix}`;
        if (!this.seekers.has(finalId)) {
          break;
        }
        suffix++;
      }

      if (suffix > maxAttempts) {
        throw new Error(`Unable to allocate unique seeker ID from base "${baseId}".`);
      }

      const record = buildRecord(finalId);
      const cloned: SeekerRecord = JSON.parse(JSON.stringify(record));
      this.seekers.set(finalId, cloned);
      this.nameIndex.set(nameKeyHash, finalId);

      return {
        created: true,
        seeker: JSON.parse(JSON.stringify(cloned)),
      };
    });
  }

  async getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    const rec = this.seekers.get(seekerUniqueId);
    if (!rec || rec.isDeleted) return null;
    return JSON.parse(JSON.stringify(rec));
  }

  async updateSeeker(seeker: SeekerRecord): Promise<void> {
    await this.runSerialized(() => {
      this.seekers.set(seeker.seekerUniqueId, JSON.parse(JSON.stringify(seeker)));
    });
  }

  async claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null> {
    return this.runSerialized(() => {
      const rec = this.seekers.get(seekerUniqueId);
      if (!rec || rec.isDeleted) return null;
      if (
        !rec.ownerUserId &&
        rec.ownerEmail &&
        rec.ownerEmail.trim().toLowerCase() === expectedEmail.trim().toLowerCase()
      ) {
        const updated: SeekerRecord = {
          ...rec,
          ownerUserId,
          updatedAt: new Date().toISOString(),
        };
        this.seekers.set(seekerUniqueId, JSON.parse(JSON.stringify(updated)));
        return JSON.parse(JSON.stringify(updated));
      }
      return JSON.parse(JSON.stringify(rec));
    });
  }

  async listSeekers(): Promise<SeekerRecord[]> {
    return Array.from(this.seekers.values())
      .filter((s) => !s.isDeleted)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((s) => JSON.parse(JSON.stringify(s)));
  }

  async listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
    const normalized = email ? email.trim().toLowerCase() : null;
    return Array.from(this.seekers.values())
      .filter((s) => {
        if (s.isDeleted) return false;
        if (s.ownerUserId) return s.ownerUserId === userId;
        return Boolean(normalized && s.ownerEmail && s.ownerEmail === normalized);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((s) => JSON.parse(JSON.stringify(s)));
  }

  async deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
    await this.runSerialized(() => {
      this.seekers.delete(seekerUniqueId);
      if (nameKeyHash && this.nameIndex.get(nameKeyHash) === seekerUniqueId) {
        this.nameIndex.delete(nameKeyHash);
      } else {
        for (const [k, v] of this.nameIndex.entries()) {
          if (v === seekerUniqueId) {
            this.nameIndex.delete(k);
          }
        }
      }
    });
  }

  async clearAll(): Promise<void> {
    this.seekers.clear();
    this.nameIndex.clear();
  }
}
