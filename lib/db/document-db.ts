import { HttpError } from "@/lib/errors";

/**
 * The one storage interface behind every store in this folder. A store describes *what* is saved;
 * a database decides *where*: Firestore in production, a JSON file during local development, plain
 * memory in tests. Rules such as "one registration per email" are therefore written only once.
 */
export interface Condition {
  field: string;
  op: "==" | "array-contains";
  value: string | boolean;
}

export const equals = (field: string, value: string | boolean): Condition => ({
  field,
  op: "==",
  value,
});

export const contains = (field: string, value: string): Condition => ({
  field,
  op: "array-contains",
  value,
});

export interface StoredDocument {
  id: string;
  data: object;
}

export interface DocumentReader {
  get(collection: string, id: string): Promise<object | null>;
  /** Equality filters only and no ordering, so no hand-made Firestore indexes are needed. */
  find(collection: string, conditions: Condition[], limit?: number): Promise<StoredDocument[]>;
}

/** All reads must come before the first write, as Firestore requires. */
export interface DocumentTransaction extends DocumentReader {
  /** Fails if the document already exists. */
  create(collection: string, id: string, data: object): void;
  set(collection: string, id: string, data: object): void;
  delete(collection: string, id: string): void;
}

export interface DocumentDatabase extends DocumentReader {
  /** Runs `work` as one step: other writers wait or retry, and an error saves nothing. */
  transact<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T>;
}

/** Copies a record the way it will be stored: plain data, without `undefined` fields. */
export function toPlainData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export type DocumentCollections = Record<string, Record<string, object>>;

export class MemoryDocumentDatabase implements DocumentDatabase {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly collections: DocumentCollections = {}) {}

  async get(collection: string, id: string): Promise<object | null> {
    const found = this.collections[collection]?.[id];
    return found ? toPlainData(found) : null;
  }

  async find(
    collection: string,
    conditions: Condition[],
    limit = Infinity
  ): Promise<StoredDocument[]> {
    const found: StoredDocument[] = [];
    for (const [id, data] of Object.entries(this.collections[collection] ?? {})) {
      if (found.length >= limit) break;
      if (conditions.every((condition) => matches(data, condition))) {
        found.push({ id, data: toPlainData(data) });
      }
    }
    return found;
  }

  transact<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T> {
    const run = async () => {
      const writes: Array<() => void> = [];
      const read = <R>(result: Promise<R>): Promise<R> => {
        if (writes.length > 0) throw new Error("A transaction must read before it writes.");
        return result;
      };
      const write = (collection: string, id: string, data: object | null) => {
        const copy = data && toPlainData(data);
        writes.push(() => {
          const documents = (this.collections[collection] ??= {});
          if (copy) documents[id] = copy;
          else delete documents[id];
        });
      };
      const result = await work({
        get: async (collection, id) => read(this.get(collection, id)),
        find: async (collection, conditions, limit) =>
          read(this.find(collection, conditions, limit)),
        create: (collection, id, data) => {
          if (this.collections[collection]?.[id]) {
            throw new Error(`Document ${collection}/${id} already exists.`);
          }
          write(collection, id, data);
        },
        set: write,
        delete: (collection, id) => write(collection, id, null),
      });
      writes.forEach((apply) => apply());
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function matches(data: object, { field, op, value }: Condition): boolean {
  const actual = (data as Record<string, unknown>)[field];
  return op === "==" ? actual === value : Array.isArray(actual) && actual.includes(value);
}

/** Firestore answers that mean "try again later", as gRPC numbers and as names. */
const UNAVAILABLE_CODES = new Set<unknown>([
  ...[2, 4, 7, 8, 10, 13, 14, 16],
  "UNKNOWN",
  "DEADLINE_EXCEEDED",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "ABORTED",
  "INTERNAL",
  "UNAVAILABLE",
  "UNAUTHENTICATED",
]);

export function databaseUnavailable(reason: string): HttpError {
  console.error("Database unavailable:", reason);
  return new HttpError(
    503,
    "The database is temporarily unavailable. Please try again in a few minutes.",
    "FIRESTORE_UNAVAILABLE"
  );
}

export class FirestoreDocumentDatabase implements DocumentDatabase {
  /** `open` is called on first use, so creating a store never connects to Firebase. */
  constructor(private readonly open: () => FirebaseFirestore.Firestore) {}

  get(collection: string, id: string): Promise<object | null> {
    return this.guard(async (db) => {
      const snapshot = await db.collection(collection).doc(id).get();
      return snapshot.data() ?? null;
    });
  }

  find(collection: string, conditions: Condition[], limit?: number): Promise<StoredDocument[]> {
    return this.guard(async (db) =>
      toStoredDocuments(await buildQuery(db, collection, conditions, limit).get())
    );
  }

  transact<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T> {
    return this.guard((db) =>
      db.runTransaction((tx) => {
        const ref = (collection: string, id: string) => db.collection(collection).doc(id);
        return work({
          get: async (collection, id) => (await tx.get(ref(collection, id))).data() ?? null,
          find: async (collection, conditions, limit) =>
            toStoredDocuments(await tx.get(buildQuery(db, collection, conditions, limit))),
          create: (collection, id, data) => void tx.create(ref(collection, id), toPlainData(data)),
          set: (collection, id, data) => void tx.set(ref(collection, id), toPlainData(data)),
          delete: (collection, id) => void tx.delete(ref(collection, id)),
        });
      })
    );
  }

  private async guard<T>(work: (db: FirebaseFirestore.Firestore) => Promise<T>): Promise<T> {
    try {
      return await work(this.open());
    } catch (error) {
      if (!(error instanceof HttpError) && UNAVAILABLE_CODES.has((error as { code?: unknown }).code)) {
        throw databaseUnavailable(String(error));
      }
      throw error;
    }
  }
}

function buildQuery(
  db: FirebaseFirestore.Firestore,
  collection: string,
  conditions: Condition[],
  limit?: number
): FirebaseFirestore.Query {
  let query: FirebaseFirestore.Query = db.collection(collection);
  for (const { field, op, value } of conditions) query = query.where(field, op, value);
  return limit === undefined ? query : query.limit(limit);
}

function toStoredDocuments(snapshot: FirebaseFirestore.QuerySnapshot): StoredDocument[] {
  return snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
}

/** One collection whose records are cleaned up both when loaded and when saved. */
export class Collection<T extends object> {
  constructor(
    private readonly db: DocumentDatabase,
    readonly name: string,
    private readonly normalize: (id: string, raw: Partial<T>) => T = (_id, raw) => raw as T
  ) {}

  async get(id: string): Promise<T | null> {
    return id ? this.load(id, await this.db.get(this.name, id)) : null;
  }

  async find(conditions: Condition[] = [], limit?: number): Promise<T[]> {
    return this.loadAll(await this.db.find(this.name, conditions, limit));
  }

  save(id: string, value: T): Promise<void> {
    return this.transact(async (tx) => void tx.set(id, value));
  }

  delete(...ids: string[]): Promise<void> {
    return inBatches(ids, (batch) =>
      this.transact(async (tx) => batch.forEach((id) => tx.delete(id)))
    );
  }

  /**
   * Replaces one record with `change(current)` so that two people saving at the same moment can
   * never undo each other's work. `change` may return the record unchanged, or `null` to leave a
   * missing record missing.
   */
  update<R extends T | null>(id: string, change: (current: T | null) => R): Promise<R> {
    return this.transact(async (tx) => {
      const current = await tx.get(id);
      const next = change(current);
      return next && next !== current ? (tx.set(id, next) as R) : next;
    });
  }

  transact<R>(work: (tx: CollectionTransaction<T>) => Promise<R>): Promise<R> {
    return this.db.transact((tx) =>
      work({
        get: async (id) => this.load(id, await tx.get(this.name, id)),
        find: async (conditions, limit) =>
          this.loadAll(await tx.find(this.name, conditions, limit)),
        create: (id, value) => {
          const saved = this.normalize(id, toPlainData(value));
          tx.create(this.name, id, saved);
          return saved;
        },
        set: (id, value) => {
          const saved = this.normalize(id, toPlainData(value));
          tx.set(this.name, id, saved);
          return saved;
        },
        delete: (id) => tx.delete(this.name, id),
      })
    );
  }

  private load(id: string, raw: object | null): T | null {
    return raw && this.normalize(id, raw as Partial<T>);
  }

  private loadAll(documents: StoredDocument[]): T[] {
    return documents.map(({ id, data }) => this.normalize(id, data as Partial<T>));
  }
}

export interface CollectionTransaction<T> {
  get(id: string): Promise<T | null>;
  find(conditions: Condition[], limit?: number): Promise<T[]>;
  /** `create` and `set` return the record exactly as it was saved. */
  create(id: string, value: T): T;
  set(id: string, value: T): T;
  delete(id: string): void;
}

/** Firestore accepts at most 500 writes at once. */
async function inBatches<T>(items: T[], work: (batch: T[]) => Promise<void>): Promise<void> {
  for (let start = 0; start < items.length; start += 400) {
    await work(items.slice(start, start + 400));
  }
}

/** Sort helper: newest first. Records without a readable date go last. */
export function newestFirst<K extends string>(field: K) {
  return (a: { [key in K]?: string }, b: { [key in K]?: string }) =>
    (Date.parse(b[field] ?? "") || 0) - (Date.parse(a[field] ?? "") || 0);
}
