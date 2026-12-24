import fs from "fs";
import path from "path";
import type { Firestore } from "firebase-admin/firestore";
import {
  getDefaultFirestore,
  getVmvFirestore,
  hasVmvFirebaseConfig,
  resolveUnitFirestoreBinding,
} from "@/lib/db/firebase-registry";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";

export interface MigrationOptions {
  mode: "dry-run" | "apply" | "verify-only";
  unitSlug?: string;
  localTestDbPath?: string;
}

export interface CollectionMigrationStats {
  collectionPath: string;
  statusField: "status" | "profileStatus";
  examined: number;
  changed: number;
  skipped: number;
  failed: number;
  remainingLegacy: number;
  verifiedReadBack: number;
  anomalies: string[];
}

export interface MigrationReport {
  mode: MigrationOptions["mode"];
  target: string;
  startedAt: string;
  completedAt: string;
  collections: CollectionMigrationStats[];
  totals: {
    examined: number;
    changed: number;
    skipped: number;
    failed: number;
    remainingLegacy: number;
    verifiedReadBack: number;
  };
  readBackVerified: boolean;
}

const LEGACY_VALUES_TO_MIGRATE = new Set(["PENDING", "PENDING_REVIEW", "UNVERIFIED"]);

const COLLECTIONS_SPEC: Array<{
  name: string;
  statusField: "status" | "profileStatus";
  checkPrivateSeeker?: boolean;
}> = [
  { name: "profiles", statusField: "status" },
  { name: "seekers", statusField: "status", checkPrivateSeeker: true },
  { name: "document_submissions", statusField: "status" },
  { name: "seeker_submissions", statusField: "profileStatus" },
];

export function shouldMigrateStatusValue(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return LEGACY_VALUES_TO_MIGRATE.has(raw.trim().toUpperCase());
}

/**
 * Pure migration engine over a Firestore instance (real Cloud Firestore or mock/emulator).
 * Never deletes/recreates documents, never modifies ownership, timestamps, biodata, photos,
 * comments, activity, moderation history, or Yet Vast Auth identities (`vmv_seekers`).
 */
export async function migrateFirestoreCollection(params: {
  db: Firestore;
  collectionPath: string;
  statusField: "status" | "profileStatus";
  checkPrivateSeeker?: boolean;
  mode: MigrationOptions["mode"];
}): Promise<CollectionMigrationStats> {
  const stats: CollectionMigrationStats = {
    collectionPath: params.collectionPath,
    statusField: params.statusField,
    examined: 0,
    changed: 0,
    skipped: 0,
    failed: 0,
    remainingLegacy: 0,
    verifiedReadBack: 0,
    anomalies: [],
  };

  const colRef = params.db.collection(params.collectionPath);
  const snap = await colRef.get();
  const updatedDocIds: string[] = [];

  for (const doc of snap.docs) {
    stats.examined += 1;
    try {
      const data = (doc.data() || {}) as Record<string, unknown>;
      const rawStatus = data[params.statusField];
      const upperStatus = typeof rawStatus === "string" ? rawStatus.trim().toUpperCase() : "";

      // Never touch private seeker profiles — preserve PRIVATE strictly!
      if (params.checkPrivateSeeker) {
        const asSeeker = data as unknown as SeekerRecord;
        if (isPrivateSeekerProfile(asSeeker) || upperStatus === "PRIVATE") {
          if (upperStatus !== "PRIVATE") {
            stats.anomalies.push(
              `${params.collectionPath}/${doc.id}: Private profile had status "${String(rawStatus)}" instead of "PRIVATE"; left untouched for manual review.`
            );
          }
          stats.skipped += 1;
          continue;
        }
      }

      if (upperStatus === "VERIFIED" || upperStatus === "IGNORED" || upperStatus === "NOT_VERIFIED") {
        stats.skipped += 1;
        continue;
      }

      if (upperStatus === "DRAFT" || upperStatus === "UPLOADING" || upperStatus === "APPROVED" || upperStatus === "REJECTED") {
        stats.skipped += 1;
        continue;
      }

      if (!shouldMigrateStatusValue(rawStatus)) {
        stats.skipped += 1;
        if (rawStatus !== undefined && rawStatus !== null && upperStatus !== "") {
          stats.anomalies.push(
            `${params.collectionPath}/${doc.id}: Unexpected status value "${String(rawStatus)}" skipped.`
          );
        }
        continue;
      }

      if (params.mode === "verify-only") {
        stats.remainingLegacy += 1;
        continue;
      }

      if (params.mode === "dry-run") {
        stats.changed += 1;
        continue;
      }

      // Apply minimal single-field update: preserves doc ID, ownership, timestamps,
      // biodata, photos, comments, activity, and moderation history verbatim!
      await doc.ref.update({
        [params.statusField]: "NOT_VERIFIED",
      });
      stats.changed += 1;
      updatedDocIds.push(doc.id);
    } catch (err) {
      stats.failed += 1;
      stats.anomalies.push(
        `${params.collectionPath}/${doc.id}: Failed — ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Independent read-back verification after apply
  if (params.mode === "apply") {
    for (const id of updatedDocIds) {
      const readBack = await colRef.doc(id).get();
      const val = readBack.data()?.[params.statusField];
      if (val === "NOT_VERIFIED") {
        stats.verifiedReadBack += 1;
      } else {
        stats.failed += 1;
        stats.anomalies.push(
          `${params.collectionPath}/${id}: Read-back mismatch! Expected "NOT_VERIFIED", got "${String(val)}".`
        );
      }
    }

    const postCheckSnap = await colRef.get();
    for (const doc of postCheckSnap.docs) {
      const data = (doc.data() || {}) as Record<string, unknown>;
      if (params.checkPrivateSeeker && isPrivateSeekerProfile(data as unknown as SeekerRecord)) {
        continue;
      }
      if (shouldMigrateStatusValue(data[params.statusField])) {
        stats.remainingLegacy += 1;
      }
    }
  }

  return stats;
}

/**
 * Safe local JSON test-database migration runner (used in local dev/CI tests).
 */
export function migrateLocalTestDbFile(
  filePath: string,
  mode: MigrationOptions["mode"]
): MigrationReport {
  const startedAt = new Date().toISOString();
  const absPath = path.resolve(filePath);
  const raw = JSON.parse(fs.readFileSync(absPath, "utf-8")) as {
    units?: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    profiles?: Record<string, Record<string, unknown>>;
    seekers?: Record<string, Record<string, unknown>>;
    document_submissions?: Record<string, Record<string, unknown>>;
    seeker_submissions?: Record<string, Record<string, unknown>>;
  };

  const collections: CollectionMigrationStats[] = [];

  const processBucket = (
    collectionPath: string,
    bucket: Record<string, Record<string, unknown>> | undefined,
    statusField: "status" | "profileStatus",
    checkPrivateSeeker?: boolean
  ) => {
    const stats: CollectionMigrationStats = {
      collectionPath,
      statusField,
      examined: 0,
      changed: 0,
      skipped: 0,
      failed: 0,
      remainingLegacy: 0,
      verifiedReadBack: 0,
      anomalies: [],
    };
    if (!bucket) {
      collections.push(stats);
      return;
    }

    const updatedIds: string[] = [];
    for (const [docId, docData] of Object.entries(bucket)) {
      stats.examined += 1;
      const rawStatus = docData?.[statusField];
      const upperStatus = typeof rawStatus === "string" ? rawStatus.trim().toUpperCase() : "";

      if (checkPrivateSeeker && (isPrivateSeekerProfile(docData as unknown as SeekerRecord) || upperStatus === "PRIVATE")) {
        stats.skipped += 1;
        continue;
      }
      if (!shouldMigrateStatusValue(rawStatus)) {
        stats.skipped += 1;
        continue;
      }
      if (mode === "verify-only") {
        stats.remainingLegacy += 1;
        continue;
      }
      stats.changed += 1;
      if (mode === "apply") {
        docData[statusField] = "NOT_VERIFIED";
        updatedIds.push(docId);
      }
    }

    if (mode === "apply") {
      for (const id of updatedIds) {
        if (bucket[id]?.[statusField] === "NOT_VERIFIED") {
          stats.verifiedReadBack += 1;
        } else {
          stats.failed += 1;
        }
      }
      for (const docData of Object.values(bucket)) {
        if (checkPrivateSeeker && isPrivateSeekerProfile(docData as unknown as SeekerRecord)) {
          continue;
        }
        if (shouldMigrateStatusValue(docData?.[statusField])) {
          stats.remainingLegacy += 1;
        }
      }
    }
    collections.push(stats);
  };

  for (const spec of COLLECTIONS_SPEC) {
    processBucket(spec.name, raw[spec.name as keyof typeof raw] as Record<string, Record<string, unknown>> | undefined, spec.statusField, spec.checkPrivateSeeker);
  }
  if (raw.units) {
    for (const [unitId, unitData] of Object.entries(raw.units)) {
      for (const spec of COLLECTIONS_SPEC) {
        processBucket(
          `units/${unitId}/${spec.name}`,
          unitData[spec.name],
          spec.statusField,
          spec.checkPrivateSeeker
        );
      }
    }
  }

  if (mode === "apply") {
    fs.writeFileSync(absPath, JSON.stringify(raw, null, 2), "utf-8");
  }

  const totals = collections.reduce(
    (acc, c) => ({
      examined: acc.examined + c.examined,
      changed: acc.changed + c.changed,
      skipped: acc.skipped + c.skipped,
      failed: acc.failed + c.failed,
      remainingLegacy: acc.remainingLegacy + c.remainingLegacy,
      verifiedReadBack: acc.verifiedReadBack + c.verifiedReadBack,
    }),
    { examined: 0, changed: 0, skipped: 0, failed: 0, remainingLegacy: 0, verifiedReadBack: 0 }
  );

  return {
    mode,
    target: `local-test-db:${absPath}`,
    startedAt,
    completedAt: new Date().toISOString(),
    collections,
    totals,
    readBackVerified:
      mode === "apply"
        ? totals.failed === 0 && totals.remainingLegacy === 0 && totals.verifiedReadBack === totals.changed
        : mode === "verify-only"
          ? totals.remainingLegacy === 0 && totals.failed === 0
          : false,
  };
}

function parseArgs(argv: string[]): MigrationOptions {
  let mode: MigrationOptions["mode"] = "dry-run";
  let unitSlug: string | undefined;
  let localTestDbPath: string | undefined;

  for (const arg of argv) {
    if (arg === "--dry-run") {
      mode = "dry-run";
    } else if (arg === "--apply") {
      mode = "apply";
    } else if (arg === "--verify-only") {
      mode = "verify-only";
    } else if (arg.startsWith("--unit-slug=")) {
      unitSlug = arg.slice("--unit-slug=".length).trim().toLowerCase();
    } else if (arg.startsWith("--local-test-db=")) {
      localTestDbPath = arg.slice("--local-test-db=".length).trim();
    } else {
      throw new Error(
        `Unknown option "${arg}". Supported options: --dry-run (default), --apply, --verify-only, --unit-slug=<slug>, --local-test-db=<path>.`
      );
    }
  }
  return { mode, unitSlug, localTestDbPath };
}

function printReport(report: MigrationReport): void {
  console.log(`[migrate:status] Mode: ${report.mode.toUpperCase()}`);
  console.log(`[migrate:status] Target: ${report.target}`);
  console.log(`[migrate:status] Started: ${report.startedAt}`);
  for (const col of report.collections) {
    console.log(
      `  - ${col.collectionPath} (${col.statusField}): examined=${col.examined} changed=${col.changed} skipped=${col.skipped} failed=${col.failed} remainingLegacy=${col.remainingLegacy} verifiedReadBack=${col.verifiedReadBack}`
    );
    for (const anomaly of col.anomalies) {
      console.warn(`    [ANOMALY] ${anomaly}`);
    }
  }
  console.log(
    `[migrate:status] Totals: examined=${report.totals.examined} changed=${report.totals.changed} skipped=${report.totals.skipped} failed=${report.totals.failed} remainingLegacy=${report.totals.remainingLegacy} verifiedReadBack=${report.totals.verifiedReadBack}`
  );
  console.log(`[migrate:status] Read-back verified: ${report.readBackVerified}`);
}

export async function runStatusMigrationCli(argv: string[]): Promise<number> {
  const options = parseArgs(argv);

  if (options.localTestDbPath) {
    const report = migrateLocalTestDbFile(options.localTestDbPath, options.mode);
    printReport(report);
    if (report.totals.failed > 0 || (options.mode !== "dry-run" && !report.readBackVerified)) {
      return 1;
    }
    return 0;
  }

  const hasVmv = hasVmvFirebaseConfig();
  const hasDefault = Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.FIRESTORE_EMULATOR_HOST?.trim()
  );

  if (!hasVmv && !hasDefault) {
    console.error(
      "[migrate:status] ERROR: No Firestore credentials configured in environment.\n" +
        "Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY " +
        "(or FIREBASE_PROJECT_ID / FIRESTORE_EMULATOR_HOST) before running against Firestore.\n" +
        "No database records were examined or modified."
    );
    return 2;
  }

  const startedAt = new Date().toISOString();
  const controlDb = hasVmv ? getVmvFirestore() : getDefaultFirestore();
  const collections: CollectionMigrationStats[] = [];

  // Enumerate registered units from vmv_units (READ-ONLY — never modifies vmv_units!)
  const unitsSnap = await controlDb.collection("vmv_units").get();
  const units = unitsSnap.docs.map((d) => d.data() as UnitRecord);
  const filteredUnits = options.unitSlug
    ? units.filter((u) => u.slug?.toLowerCase() === options.unitSlug)
    : units;

  if (options.unitSlug && filteredUnits.length === 0) {
    console.error(`[migrate:status] ERROR: Unit slug "${options.unitSlug}" not found in vmv_units.`);
    return 1;
  }

  const visited = new Set<string>();
  const runForBinding = async (db: Firestore, prefix: string, labelPrefix: string) => {
    for (const spec of COLLECTIONS_SPEC) {
      const colPath = `${prefix}${spec.name}`;
      const visitKey = `${labelPrefix}::${colPath}`;
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);
      const stats = await migrateFirestoreCollection({
        db,
        collectionPath: colPath,
        statusField: spec.statusField,
        checkPrivateSeeker: spec.checkPrivateSeeker,
        mode: options.mode,
      });
      collections.push(stats);
    }
  };

  if (!options.unitSlug) {
    await runForBinding(hasDefault ? getDefaultFirestore() : controlDb, "", "root");
  }

  for (const unit of filteredUnits) {
    const binding = resolveUnitFirestoreBinding({
      unitId: unit.unitId,
      isLegacyDefaultUnit: unit.isLegacyDefaultUnit,
      dataStoreConfig: unit.dataStoreConfig,
    });
    await runForBinding(
      binding.db,
      binding.collectionPrefix,
      binding.collectionPrefix ? "control" : unit.unitId
    );
  }

  const totals = collections.reduce(
    (acc, c) => ({
      examined: acc.examined + c.examined,
      changed: acc.changed + c.changed,
      skipped: acc.skipped + c.skipped,
      failed: acc.failed + c.failed,
      remainingLegacy: acc.remainingLegacy + c.remainingLegacy,
      verifiedReadBack: acc.verifiedReadBack + c.verifiedReadBack,
    }),
    { examined: 0, changed: 0, skipped: 0, failed: 0, remainingLegacy: 0, verifiedReadBack: 0 }
  );

  const report: MigrationReport = {
    mode: options.mode,
    target: hasVmv
      ? `firestore:${process.env.VMV_FIREBASE_PROJECT_ID || "(vmv)"}`
      : `firestore:${process.env.FIREBASE_PROJECT_ID || process.env.FIRESTORE_EMULATOR_HOST || "(default)"}`,
    startedAt,
    completedAt: new Date().toISOString(),
    collections,
    totals,
    readBackVerified:
      options.mode === "apply"
        ? totals.failed === 0 && totals.remainingLegacy === 0 && totals.verifiedReadBack === totals.changed
        : options.mode === "verify-only"
          ? totals.remainingLegacy === 0 && totals.failed === 0
          : false,
  };

  printReport(report);

  if (totals.failed > 0 || (options.mode !== "dry-run" && !report.readBackVerified)) {
    return 1;
  }
  return 0;
}
