import { FirestoreDocumentDatabase, type DocumentDatabase } from "@/lib/db/document-db";
import { getVmvFirestore, hasVmvFirebaseConfig } from "@/lib/db/firebase-registry";
import { LocalFileDocumentDatabase } from "@/lib/db/local-file-db";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";

/**
 * Rewrites the old names of "not verified" (PENDING, PENDING_REVIEW, UNVERIFIED) in stored
 * profiles. The app already understands the old names; this only tidies up the database.
 */
export type MigrationMode = "dry-run" | "apply" | "verify-only";

export interface MigrationReport {
  mode: MigrationMode;
  collections: CollectionReport[];
  changed: number;
  /** Records that still carry an old name afterwards. */
  remaining: number;
}

interface CollectionReport {
  name: string;
  examined: number;
  changed: number;
  remaining: number;
  anomalies: string[];
}

const OLD_NAMES = ["PENDING", "PENDING_REVIEW", "UNVERIFIED"];
const CURRENT_NAMES = ["NOT_VERIFIED", "VERIFIED", "IGNORED", "DRAFT", "PRIVATE"];

const statusOf = (record: object): string => {
  const { status } = record as { status?: unknown };
  return typeof status === "string" ? status.trim().toUpperCase() : "";
};

export function shouldMigrateStatusValue(raw: unknown): boolean {
  return OLD_NAMES.includes(statusOf({ status: raw }));
}

/** Private profiles never enter moderation, so an unexpected status there is only reported. */
const needsChange = (record: object) =>
  OLD_NAMES.includes(statusOf(record)) && !isPrivateSeekerProfile(record as SeekerRecord);

async function migrateCollection(
  db: DocumentDatabase,
  name: string,
  mode: MigrationMode
): Promise<CollectionReport> {
  const documents = await db.find(name, []);
  const outdated = documents.filter(({ data }) => needsChange(data));
  const anomalies = documents
    .filter(({ data }) => {
      const status = statusOf(data);
      return status && !needsChange(data) && !CURRENT_NAMES.includes(status);
    })
    .map(({ id, data }) => `${name}/${id}: status "${statusOf(data)}" was left as it is.`);

  if (mode === "apply") {
    for (const { id } of outdated) {
      await db.transact(async (tx) => {
        const current = await tx.get(name, id);
        if (current && needsChange(current)) {
          tx.set(name, id, { ...current, status: "NOT_VERIFIED" });
        }
      });
    }
  }
  const after = mode === "apply" ? await db.find(name, []) : documents;
  return {
    name,
    examined: documents.length,
    changed: mode === "verify-only" ? 0 : outdated.length,
    remaining: after.filter(({ data }) => needsChange(data)).length,
    anomalies,
  };
}

export async function migrateStatuses(
  db: DocumentDatabase,
  mode: MigrationMode,
  unitSlug?: string
): Promise<MigrationReport> {
  const units = (await db.find("vmv_units", [])).map(({ data }) => data as UnitRecord);
  const selected = units.filter((unit) => !unitSlug || unit.slug?.toLowerCase() === unitSlug);
  if (unitSlug && selected.length === 0) throw new Error(`Unit "${unitSlug}" was not found.`);

  const prefixes = new Set(
    selected.map((unit) => (unit.isLegacyDefaultUnit ? "" : `units/${unit.unitId}/`))
  );
  if (!unitSlug) prefixes.add("");

  const collections: CollectionReport[] = [];
  for (const prefix of prefixes) {
    for (const name of ["profiles", "seekers"]) {
      collections.push(await migrateCollection(db, `${prefix}${name}`, mode));
    }
  }
  const total = (field: "changed" | "remaining") =>
    collections.reduce((sum, report) => sum + report[field], 0);
  return { mode, collections, changed: total("changed"), remaining: total("remaining") };
}

function parseOptions(argv: string[]) {
  const options: { mode: MigrationMode; unitSlug?: string; localPath?: string } = {
    mode: "dry-run",
  };
  for (const arg of argv) {
    const [name, value = ""] = arg.split(/=(.*)/s);
    if (name === "--dry-run" || name === "--apply" || name === "--verify-only") {
      options.mode = name.slice(2) as MigrationMode;
    } else if (name === "--unit-slug") {
      options.unitSlug = value.trim().toLowerCase();
    } else if (name === "--local-test-db") {
      options.localPath = value.trim();
    } else {
      throw new Error(
        `Unknown option "${arg}". Supported options: --dry-run (default), --apply, --verify-only, --unit-slug=<slug>, --local-test-db=<path>.`
      );
    }
  }
  return options;
}

export async function run(argv: string[]): Promise<number> {
  const { mode, unitSlug, localPath } = parseOptions(argv);
  if (!localPath && !hasVmvFirebaseConfig() && !process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
    console.error(
      "[migrate:status] ERROR: No Firestore credentials configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL and VMV_FIREBASE_PRIVATE_KEY first. Nothing was read or changed."
    );
    return 2;
  }
  const db = localPath
    ? new LocalFileDocumentDatabase(localPath)
    : new FirestoreDocumentDatabase(getVmvFirestore);
  const report = await migrateStatuses(db, mode, unitSlug);

  console.log(`[migrate:status] Mode: ${mode}`);
  for (const { name, examined, changed, remaining, anomalies } of report.collections) {
    console.log(`  - ${name}: examined=${examined} changed=${changed} remaining=${remaining}`);
    anomalies.forEach((text) => console.warn(`    [ANOMALY] ${text}`));
  }
  console.log(`[migrate:status] Total: changed=${report.changed} remaining=${report.remaining}`);
  return mode !== "dry-run" && report.remaining > 0 ? 1 : 0;
}
