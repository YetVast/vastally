import type { Firestore } from "firebase-admin/firestore";

type Data = Record<string, unknown>;
type Filter = { field: string; op: string; value: unknown };

const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

function matches(data: Data, { field, op, value }: Filter): boolean {
  if (op === "==") return data[field] === value;
  if (op === "array-contains") return ((data[field] as unknown[]) ?? []).includes(value);
  throw new Error(`The fake Firestore does not know the operator ${op}.`);
}

/**
 * A stand-in for the parts of Firestore the app uses. Transactions run one after another and
 * write only when they succeed; `accessed` records every collection that was touched.
 */
export function createFakeFirestore() {
  const collections = new Map<string, Map<string, Data>>();
  const accessed = new Set<string>();
  let lastTransaction: Promise<unknown> = Promise.resolve();

  const open = (name: string) => {
    accessed.add(name);
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name)!;
  };
  const query = (name: string, filters: Filter[] = [], max = Infinity) => ({
    where: (field: string, op: string, value: unknown) =>
      query(name, [...filters, { field, op, value }], max),
    limit: (count: number) => query(name, filters, count),
    get: async () => ({
      docs: [...open(name)]
        .filter(([, data]) => filters.every((filter) => matches(data, filter)))
        .slice(0, max)
        .map(([id, data]) => ({ id, data: () => copy(data) })),
    }),
  });
  const doc = (name: string, id: string) => ({
    name,
    id,
    get: async () => ({ id, data: () => copy(open(name).get(id)) }),
  });
  type Ref = ReturnType<typeof doc>;

  const db = {
    collection: (name: string) => ({ ...query(name), doc: (id: string) => doc(name, id) }),
    runTransaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
      const run = lastTransaction.then(async () => {
        const writes: Array<() => void> = [];
        const result = await work({
          get: (target: { get: () => unknown }) => target.get(),
          create({ name, id }: Ref, data: Data) {
            if (open(name).has(id)) throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 });
            writes.push(() => open(name).set(id, copy(data)));
          },
          set: ({ name, id }: Ref, data: Data) =>
            writes.push(() => open(name).set(id, copy(data))),
          delete: ({ name, id }: Ref) => writes.push(() => open(name).delete(id)),
        });
        writes.forEach((write) => write());
        return result;
      });
      lastTransaction = run.catch(() => undefined);
      return run;
    },
  };
  return { db: db as unknown as Firestore, collections, accessed };
}
