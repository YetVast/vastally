import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { resolveConfiguredTestDbPath, TestDataEnvironmentError } from "@/lib/test-data/environment";
import {
  MemoryDocumentDatabase,
  type Condition,
  type DocumentCollections,
  type DocumentDatabase,
  type DocumentTransaction,
  type StoredDocument,
} from "./document-db";

const DATABASE_KIND = "vastally-isolated-test-db";

interface DatabaseFile {
  schemaVersion: 2;
  databaseKind: typeof DATABASE_KIND;
  updatedAt: string;
  collections: DocumentCollections;
}

type Documents = Record<string, object>;

/** The first format kept each bureau's records in fields of their own. */
interface VersionOnePartition {
  profiles?: Documents;
  seekers?: Documents;
  alliances?: Documents;
  profileShareTokens?: Documents;
  config?: object | null;
}

interface VersionOneFile extends VersionOnePartition {
  schemaVersion: 1;
  databaseKind: typeof DATABASE_KIND;
  vmvControlPlane?: { units?: Documents };
  vmvSeekers?: { seekers?: Documents };
  unitPartitions?: Record<string, VersionOnePartition>;
}

function upgradeVersionOne(file: VersionOneFile): DocumentCollections {
  const collections: DocumentCollections = {
    vmv_units: file.vmvControlPlane?.units ?? {},
    vmv_seekers: file.vmvSeekers?.seekers ?? {},
  };
  const addPartition = (prefix: string, partition: VersionOnePartition) => {
    collections[`${prefix}profiles`] = partition.profiles ?? {};
    collections[`${prefix}seekers`] = partition.seekers ?? {};
    collections[`${prefix}alliances`] = partition.alliances ?? {};
    collections[`${prefix}profileShareTokens`] = partition.profileShareTokens ?? {};
    collections[`${prefix}app_config`] = partition.config
      ? { vastalliance_config: partition.config }
      : {};
  };
  addPartition("", file);
  for (const [unitId, partition] of Object.entries(file.unitPartitions ?? {})) {
    addPartition(`units/${unitId}/`, partition);
  }
  return collections;
}

function readDatabaseFile(raw: string): DatabaseFile | VersionOneFile {
  const file = JSON.parse(raw) as DatabaseFile | VersionOneFile | null;
  if (file?.databaseKind === DATABASE_KIND && [1, 2].includes(file.schemaVersion)) return file;
  throw new TestDataEnvironmentError(
    `Refusing to operate on database file: missing ${DATABASE_KIND} header.`,
    500
  );
}

/** Everything in one readable JSON file, for local development without Firebase. */
export class LocalFileDocumentDatabase implements DocumentDatabase {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly explicitPath?: string) {}

  private get filePath(): string {
    return this.explicitPath ?? resolveConfiguredTestDbPath();
  }

  /** Creates the file if it is missing and checks that an existing one belongs to this app. */
  initialize(): Promise<{ filePath: string; created: boolean }> {
    return this.enqueue(async () => {
      const collections = await this.load();
      if (!collections) await this.save({});
      return { filePath: this.filePath, created: !collections };
    });
  }

  get(collection: string, id: string): Promise<object | null> {
    return this.enqueue(async () => (await this.open()).get(collection, id));
  }

  find(collection: string, conditions: Condition[], limit?: number): Promise<StoredDocument[]> {
    return this.enqueue(async () => (await this.open()).find(collection, conditions, limit));
  }

  transact<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const memory = await this.open();
      const result = await memory.transact(work);
      await this.save(memory.collections);
      return result;
    });
  }

  /** One at a time, so that no request overwrites what another one just saved. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async open(): Promise<MemoryDocumentDatabase> {
    return new MemoryDocumentDatabase((await this.load()) ?? {});
  }

  private async load(): Promise<DocumentCollections | null> {
    try {
      const file = readDatabaseFile(await fs.readFile(this.filePath, "utf-8"));
      if (file.schemaVersion === 2) return file.collections;
      // The new format leaves out records that nothing reads any more, so the old file is kept.
      await fs.copyFile(this.filePath, `${this.filePath}.version-1.json`);
      return upgradeVersionOne(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  /** Writes a second file and swaps it in, so a crash never leaves half a database behind. */
  private async save(collections: DocumentCollections): Promise<void> {
    const file: DatabaseFile = {
      schemaVersion: 2,
      databaseKind: DATABASE_KIND,
      updatedAt: new Date().toISOString(),
      collections,
    };
    const target = this.filePath;
    const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(temporary, JSON.stringify(file, null, 2), "utf-8");
    for (let attempt = 1; ; attempt++) {
      try {
        return await fs.rename(temporary, target);
      } catch (error) {
        // Windows refuses the swap for a moment while another program has the file open.
        const busy = ["EPERM", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "");
        if (!busy || attempt === 5) {
          await fs.unlink(temporary).catch(() => undefined);
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 15 * attempt));
      }
    }
  }
}
