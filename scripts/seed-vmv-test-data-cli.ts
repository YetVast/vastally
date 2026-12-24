import {
  getUnitDataPlane,
  getVmvControlPlaneStore,
  getVmvSeekerStore,
  setVmvControlPlaneStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { hasVmvFirebaseConfig, resolveUnitFirestoreBinding } from "@/lib/db/firebase-registry";
import { FirestoreSeekerStore } from "@/lib/db/firestore-seeker-store";
import { FirestoreVmvSeekerStore } from "@/lib/db/firestore-vmv-seeker-store";
import { FirestoreVmvControlPlaneStore } from "@/lib/db/firestore-vmv-store";
import { buildNormalizedSeekerNameKey } from "@/lib/seeker/profile";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import {
  buildSyntheticBiodata,
  ConfiguredTestOwnerAccount,
  getExpectedBaseSeekerId,
  isOwnedByVmv1TestSeed,
  parseConfiguredTestOwners,
  resolveFixtureOwner,
  SYNTHETIC_TEST_DATA_TAG,
  VMV1TEST_DEFAULT_UNIT_SLUG,
  VMV1TEST_SEED_ACTOR_DISPLAY_NAME,
  VMV1TEST_SEED_ACTOR_USER_ID,
  VMV1TEST_SEED_BATCH_ID,
  VMV1TEST_SEED_BATCH_TAG,
  VMV1TEST_SYNTHETIC_PROFILES,
} from "@/lib/test-data/vmv1test-synthetic-profiles";
import { seekerService } from "@/services/seeker.service";
import type { SeekerRecord } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

interface CliOptions {
  command: "seed" | "cleanup" | "status";
  unitSlug: string;
  dryRun: boolean;
  ownersArg?: string;
  confirmUnitTestSeed?: string;
}

interface SeedRowSummary {
  slot: string;
  profileId: string;
  profileType: string;
  fullName: string;
  status: string;
  completeness: string;
  ownerSlot: string;
  ownerKind: string;
  ownerUserId: string | null;
  ownerEmail: string;
  action: "CREATED" | "ALREADY_EXISTS" | "CONFLICT_SKIPPED" | "DRY_RUN" | "REMOVED" | "NOT_PRESENT";
  collectionPath: string;
  note?: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const first = (argv[0] || "seed").trim().toLowerCase();
  const isFlagFirst = first.startsWith("--");
  const command = isFlagFirst ? "seed" : first;
  if (command !== "seed" && command !== "cleanup" && command !== "status") {
    throw new Error(`Unknown command "${command}". Expected one of: seed, cleanup, status.`);
  }

  let unitSlug = VMV1TEST_DEFAULT_UNIT_SLUG as string;
  let dryRun = false;
  let ownersArg: string | undefined;
  let confirmUnitTestSeed: string | undefined;

  const rest = isFlagFirst ? argv : argv.slice(1);
  for (const arg of rest) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg.startsWith("--unit-slug=")) {
      unitSlug = arg.slice("--unit-slug=".length).trim().toLowerCase();
    } else if (arg.startsWith("--owners=")) {
      ownersArg = arg.slice("--owners=".length).trim();
    } else if (arg.startsWith("--confirm-unit-test-seed=")) {
      confirmUnitTestSeed = arg.slice("--confirm-unit-test-seed=".length).trim().toLowerCase();
    } else {
      throw new Error(
        `Unknown option "${arg}". Supported options: --dry-run, --unit-slug=<slug>, --owners=<pairs|json>, --confirm-unit-test-seed=vmv1test.`
      );
    }
  }

  if (!unitSlug) {
    throw new Error("--unit-slug cannot be empty.");
  }

  return { command, unitSlug, dryRun, ownersArg, confirmUnitTestSeed };
}

function buildSeedActorUser(): VastSessionUser {
  // Strictly internal synthetic actor descriptor passed to seekerService inside this dev CLI.
  // NOT a real Yet Vast Auth session or fabricated login credential.
  return {
    yvUserId: VMV1TEST_SEED_ACTOR_USER_ID,
    displayName: VMV1TEST_SEED_ACTOR_DISPLAY_NAME,
    email: "vmv1test-seed-script@example.invalid",
    emailVerified: false,
    role: "UNIT_ADMIN",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
  };
}

function getCollectionPaths(unit: UnitRecord): {
  seekersCollection: string;
  nameIndexCollection: string;
  vmvSeekersCollection: string;
  vmvUnitsCollection: string;
} {
  const prefix = unit.isLegacyDefaultUnit ? "" : `units/${unit.unitId}/`;
  return {
    seekersCollection: `${prefix}seekers`,
    nameIndexCollection: `${prefix}seeker_name_index`,
    vmvSeekersCollection: "vmv_seekers",
    vmvUnitsCollection: "vmv_units (READ-ONLY — never modified)",
  };
}

function printSummaryTable(rows: SeedRowSummary[]): void {
  console.log("");
  console.log(
    [
      "SLOT".padEnd(5),
      "PROFILE ID".padEnd(24),
      "TYPE".padEnd(6),
      "STATUS".padEnd(9),
      "LEVEL".padEnd(8),
      "OWNER".padEnd(38),
      "ACTION".padEnd(16),
    ].join(" | ")
  );
  console.log("-".repeat(124));
  for (const r of rows) {
    const ownerLabel = r.ownerUserId ? `${r.ownerUserId} (${r.ownerSlot})` : `${r.ownerEmail} [unlinked]`;
    console.log(
      [
        r.slot.padEnd(5),
        r.profileId.padEnd(24),
        r.profileType.padEnd(6),
        r.status.padEnd(9),
        r.completeness.padEnd(8),
        ownerLabel.slice(0, 38).padEnd(38),
        r.action.padEnd(16),
      ].join(" | ")
    );
    if (r.note) {
      console.log(`      -> ${r.note}`);
    }
  }
  console.log("");
}

async function resolveTargetUnitReadOnly(unitSlug: string): Promise<UnitRecord> {
  const controlPlane = getVmvControlPlaneStore();
  const unit = await controlPlane.getUnitBySlug(unitSlug);
  if (!unit) {
    throw new Error(
      `Unit "${unitSlug}" was not found in vmv_units. This script never creates or modifies vmv_units; ensure "${unitSlug}" already exists in the target development/test database.`
    );
  }
  return unit;
}

async function inspectConfiguredOwnerRegistrations(
  unit: UnitRecord,
  configuredOwners: ConfiguredTestOwnerAccount[]
): Promise<void> {
  if (configuredOwners.length === 0) {
    console.log(
      "[seed:vmv-test-data] Owner mode: UNLINKED SYNTHETIC (ownerUserId=null, *.invalid marker emails). No vmv_seekers records created; no Auth identities fabricated."
    );
    return;
  }

  const vmvSeekerStore = getVmvSeekerStore();
  console.log(
    `[seed:vmv-test-data] Owner mode: ${configuredOwners.length} explicitly configured test owner account(s). Checking existing vmv_seekers registrations (read-only):`
  );
  for (const owner of configuredOwners) {
    const reg = await vmvSeekerStore.getSeekerByUserAndUnit(owner.yvUserId, unit.unitId);
    if (reg) {
      console.log(
        `  - ${owner.yvUserId} (${owner.email}): existing vmv_seekers/${reg.seekerId} [status=${reg.status}]`
      );
    } else {
      console.log(
        `  - ${owner.yvUserId} (${owner.email}): no vmv_seekers record in "${unit.slug}" (not fabricated; user must sign in via real Yet Vast Auth if needed)`
      );
    }
  }
}

async function runDryRun(
  options: CliOptions,
  configuredOwners: ConfiguredTestOwnerAccount[]
): Promise<number> {
  const placeholderUnitId = `<resolved-${options.unitSlug}-unitId>`;
  const seekersPath = `units/${placeholderUnitId}/seekers`;
  console.log(`[seed:vmv-test-data] DRY RUN — NO DATABASE WRITES`);
  console.log(`[seed:vmv-test-data] Seed batch: ${VMV1TEST_SEED_BATCH_ID}`);
  console.log(`[seed:vmv-test-data] Target unitSlug: ${options.unitSlug}`);
  console.log(`[seed:vmv-test-data] Target collection: ${seekersPath}`);
  console.log(`[seed:vmv-test-data] vmv_units: READ-ONLY (never modified)`);
  console.log(
    `[seed:vmv-test-data] vmv_seekers: NOT written (synthetic profiles never fabricate Auth identities)`
  );

  const rows: SeedRowSummary[] = VMV1TEST_SYNTHETIC_PROFILES.map((fixture) => {
    const owner = resolveFixtureOwner(fixture, configuredOwners);
    const expectedId = getExpectedBaseSeekerId(fixture);
    return {
      slot: fixture.slot,
      profileId: expectedId,
      profileType: fixture.profileType,
      fullName: `${fixture.firstName} ${fixture.surname}`,
      status: fixture.targetStatus,
      completeness: fixture.completeness,
      ownerSlot: fixture.ownerSlot,
      ownerKind: owner.ownerKind,
      ownerUserId: owner.ownerUserId,
      ownerEmail: owner.ownerEmail,
      action: "DRY_RUN",
      collectionPath: `${seekersPath}/${expectedId}`,
    };
  });

  printSummaryTable(rows);
  const byStatus = {
    VERIFIED: rows.filter((r) => r.status === "VERIFIED").length,
    NOT_VERIFIED: rows.filter((r) => r.status === "NOT_VERIFIED").length,
    IGNORED: rows.filter((r) => r.status === "IGNORED").length,
  };
  const byType = {
    BRIDE: rows.filter((r) => r.profileType === "BRIDE").length,
    GROOM: rows.filter((r) => r.profileType === "GROOM").length,
  };
  const byLevel = {
    FULL: rows.filter((r) => r.completeness === "FULL").length,
    PARTIAL: rows.filter((r) => r.completeness === "PARTIAL").length,
    MINIMAL: rows.filter((r) => r.completeness === "MINIMAL").length,
  };
  console.log(
    `[seed:vmv-test-data] Summary: total=${rows.length} | types=${JSON.stringify(byType)} | statuses=${JSON.stringify(byStatus)} | completeness=${JSON.stringify(byLevel)}`
  );
  return 0;
}

async function runSeed(
  unit: UnitRecord,
  configuredOwners: ConfiguredTestOwnerAccount[]
): Promise<number> {
  const actorUser = buildSeedActorUser();
  const dataPlane = getUnitDataPlane(unit);
  const paths = getCollectionPaths(unit);

  console.log(`[seed:vmv-test-data] Target unit: ${unit.slug} (unitId=${unit.unitId})`);
  console.log(`[seed:vmv-test-data] Seed batch: ${VMV1TEST_SEED_BATCH_ID}`);
  console.log(`[seed:vmv-test-data] Seekers collection: ${paths.seekersCollection}`);
  console.log(`[seed:vmv-test-data] Name index collection: ${paths.nameIndexCollection}`);
  console.log(`[seed:vmv-test-data] vmv_units: ${paths.vmvUnitsCollection}`);

  await inspectConfiguredOwnerRegistrations(unit, configuredOwners);

  const existingAll = await dataPlane.seekers.listSeekers();
  const existingByIdem = new Map<string, SeekerRecord>();
  for (const rec of existingAll) {
    if (rec.idempotencyKey) {
      existingByIdem.set(rec.idempotencyKey, rec);
    }
  }

  const rows: SeedRowSummary[] = [];

  for (const fixture of VMV1TEST_SYNTHETIC_PROFILES) {
    const owner = resolveFixtureOwner(fixture, configuredOwners);
    const existingSeeded = existingByIdem.get(fixture.idempotencyKey);

    if (existingSeeded) {
      if (isOwnedByVmv1TestSeed(existingSeeded, unit.unitId, unit.slug)) {
        rows.push({
          slot: fixture.slot,
          profileId: existingSeeded.seekerUniqueId,
          profileType: existingSeeded.profileType,
          fullName: existingSeeded.fullName,
          status: existingSeeded.status,
          completeness: fixture.completeness,
          ownerSlot: fixture.ownerSlot,
          ownerKind: owner.ownerKind,
          ownerUserId: existingSeeded.ownerUserId,
          ownerEmail: existingSeeded.ownerEmail || owner.ownerEmail,
          action: "ALREADY_EXISTS",
          collectionPath: `${paths.seekersCollection}/${existingSeeded.seekerUniqueId}`,
        });
        continue;
      }
      rows.push({
        slot: fixture.slot,
        profileId: existingSeeded.seekerUniqueId,
        profileType: fixture.profileType,
        fullName: `${fixture.firstName} ${fixture.surname}`,
        status: existingSeeded.status,
        completeness: fixture.completeness,
        ownerSlot: fixture.ownerSlot,
        ownerKind: owner.ownerKind,
        ownerUserId: existingSeeded.ownerUserId,
        ownerEmail: existingSeeded.ownerEmail || owner.ownerEmail,
        action: "CONFLICT_SKIPPED",
        collectionPath: `${paths.seekersCollection}/${existingSeeded.seekerUniqueId}`,
        note: "Existing record lacks synthetic seed markers; preserved untouched.",
      });
      continue;
    }

    let created: SeekerRecord & { deduplicated?: boolean };
    try {
      created = await seekerService.createSeeker(
        actorUser,
        {
          profileType: fixture.profileType,
          firstName: fixture.firstName,
          surname: fixture.surname,
          dateOfBirth: fixture.dateOfBirth,
          timeOfBirth: fixture.timeOfBirth,
          seekerEmail: owner.ownerEmail,
          idempotencyKey: fixture.idempotencyKey,
        },
        { unit }
      );
    } catch (err) {
      const code = (err as { payload?: { code?: string } })?.payload?.code;
      if (code === "DUPLICATE_SEEKER_NAME") {
        rows.push({
          slot: fixture.slot,
          profileId: getExpectedBaseSeekerId(fixture),
          profileType: fixture.profileType,
          fullName: `${fixture.firstName} ${fixture.surname}`,
          status: "N/A",
          completeness: fixture.completeness,
          ownerSlot: fixture.ownerSlot,
          ownerKind: owner.ownerKind,
          ownerUserId: owner.ownerUserId,
          ownerEmail: owner.ownerEmail,
          action: "CONFLICT_SKIPPED",
          collectionPath: `${paths.seekersCollection}/${getExpectedBaseSeekerId(fixture)}`,
          note: "Duplicate name already exists in unit; real/existing record preserved untouched.",
        });
        continue;
      }
      throw err;
    }

    if (created.deduplicated) {
      rows.push({
        slot: fixture.slot,
        profileId: created.seekerUniqueId,
        profileType: created.profileType,
        fullName: created.fullName,
        status: created.status,
        completeness: fixture.completeness,
        ownerSlot: fixture.ownerSlot,
        ownerKind: owner.ownerKind,
        ownerUserId: created.ownerUserId,
        ownerEmail: created.ownerEmail || owner.ownerEmail,
        action: "ALREADY_EXISTS",
        collectionPath: `${paths.seekersCollection}/${created.seekerUniqueId}`,
      });
      continue;
    }

    // Populate structured biodata via the existing seekerService.updateSeekerBiodata
    const biodata = buildSyntheticBiodata(fixture, created.seekerUniqueId);
    let updated = await seekerService.updateSeekerBiodata(
      created.seekerUniqueId,
      actorUser,
      biodata,
      unit,
      {
        profileType: fixture.profileType,
        dateOfBirth: fixture.dateOfBirth,
        timeOfBirth: fixture.timeOfBirth,
      }
    );

    // Apply target moderation status via the existing seekerService.updateSeekerModerationStatus
    if (fixture.targetStatus !== "NOT_VERIFIED") {
      updated = await seekerService.updateSeekerModerationStatus(
        updated.seekerUniqueId,
        actorUser,
        fixture.targetStatus,
        fixture.moderationReason,
        unit
      );
    }

    // Attach explicit synthetic seed marker tags + configured test owner ID (if supplied)
    const tagSet = new Set<string>(updated.tags || []);
    tagSet.add(SYNTHETIC_TEST_DATA_TAG);
    tagSet.add(VMV1TEST_SEED_BATCH_TAG);

    const finalized: SeekerRecord = {
      ...updated,
      ownerUserId: owner.ownerUserId,
      ownerEmail: owner.ownerEmail,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      idempotencyKey: fixture.idempotencyKey,
      tags: Array.from(tagSet),
      updatedAt: new Date().toISOString(),
    };
    await dataPlane.seekers.updateSeeker(finalized);

    rows.push({
      slot: fixture.slot,
      profileId: finalized.seekerUniqueId,
      profileType: finalized.profileType,
      fullName: finalized.fullName,
      status: finalized.status,
      completeness: fixture.completeness,
      ownerSlot: fixture.ownerSlot,
      ownerKind: owner.ownerKind,
      ownerUserId: finalized.ownerUserId,
      ownerEmail: finalized.ownerEmail || owner.ownerEmail,
      action: "CREATED",
      collectionPath: `${paths.seekersCollection}/${finalized.seekerUniqueId}`,
    });
  }

  printSummaryTable(rows);
  const createdCount = rows.filter((r) => r.action === "CREATED").length;
  const existingCount = rows.filter((r) => r.action === "ALREADY_EXISTS").length;
  const skippedCount = rows.filter((r) => r.action === "CONFLICT_SKIPPED").length;
  console.log(
    `[seed:vmv-test-data] Seed complete: created=${createdCount}, alreadyExists=${existingCount}, conflictSkipped=${skippedCount}`
  );
  return 0;
}

async function runCleanup(unit: UnitRecord): Promise<number> {
  const dataPlane = getUnitDataPlane(unit);
  const paths = getCollectionPaths(unit);

  console.log(`[seed:vmv-test-data] CLEANUP on unit: ${unit.slug} (unitId=${unit.unitId})`);
  console.log(`[seed:vmv-test-data] Seekers collection: ${paths.seekersCollection}`);
  console.log(`[seed:vmv-test-data] Batch marker required: ${SYNTHETIC_TEST_DATA_TAG} + ${VMV1TEST_SEED_BATCH_TAG}`);

  const allSeekers = await dataPlane.seekers.listSeekers();
  const toDelete = allSeekers.filter((rec) => isOwnedByVmv1TestSeed(rec, unit.unitId, unit.slug));
  const preservedCount = allSeekers.length - toDelete.length;

  const rows: SeedRowSummary[] = [];
  for (const rec of toDelete) {
    const nameKey = buildNormalizedSeekerNameKey(rec.firstName, rec.surname);
    if (!dataPlane.seekers.deleteSeekerById) {
      throw new Error("Configured seeker store does not implement deleteSeekerById.");
    }
    await dataPlane.seekers.deleteSeekerById(rec.seekerUniqueId, nameKey.nameKeyHash);
    rows.push({
      slot: rec.idempotencyKey?.slice(-3) || "?",
      profileId: rec.seekerUniqueId,
      profileType: rec.profileType,
      fullName: rec.fullName,
      status: rec.status,
      completeness: "-",
      ownerSlot: "-",
      ownerKind: rec.ownerUserId ? "CONFIGURED_TEST_ACCOUNT" : "UNLINKED_SYNTHETIC",
      ownerUserId: rec.ownerUserId,
      ownerEmail: rec.ownerEmail || "-",
      action: "REMOVED",
      collectionPath: `${paths.seekersCollection}/${rec.seekerUniqueId}`,
    });
  }

  if (rows.length > 0) {
    printSummaryTable(rows);
  }
  console.log(
    `[seed:vmv-test-data] Cleanup complete: removed=${rows.length}, preservedNonSeedRecords=${preservedCount}`
  );
  return 0;
}

async function runStatus(unit: UnitRecord): Promise<number> {
  const dataPlane = getUnitDataPlane(unit);
  const paths = getCollectionPaths(unit);
  const allSeekers = await dataPlane.seekers.listSeekers();
  const seeded = allSeekers.filter((rec) => isOwnedByVmv1TestSeed(rec, unit.unitId, unit.slug));

  console.log(`[seed:vmv-test-data] STATUS on unit: ${unit.slug} (unitId=${unit.unitId})`);
  console.log(`[seed:vmv-test-data] Seekers collection: ${paths.seekersCollection}`);
  console.log(
    `[seed:vmv-test-data] Seeded synthetic profiles present: ${seeded.length} / ${VMV1TEST_SYNTHETIC_PROFILES.length} (other non-seed records: ${allSeekers.length - seeded.length})`
  );

  if (seeded.length > 0) {
    const rows: SeedRowSummary[] = seeded.map((rec) => ({
      slot: rec.idempotencyKey?.slice(-3) || "?",
      profileId: rec.seekerUniqueId,
      profileType: rec.profileType,
      fullName: rec.fullName,
      status: rec.status,
      completeness: "-",
      ownerSlot: "-",
      ownerKind: rec.ownerUserId ? "CONFIGURED_TEST_ACCOUNT" : "UNLINKED_SYNTHETIC",
      ownerUserId: rec.ownerUserId,
      ownerEmail: rec.ownerEmail || "-",
      action: "ALREADY_EXISTS",
      collectionPath: `${paths.seekersCollection}/${rec.seekerUniqueId}`,
    }));
    printSummaryTable(rows);
  }
  return 0;
}

export async function runSeedCli(argv: string[]): Promise<number> {
  try {
    const options = parseCliArgs(argv);
    const configuredOwners = parseConfiguredTestOwners(
      options.ownersArg ?? process.env.VMV_TEST_OWNER_ACCOUNTS
    );

    if (options.dryRun) {
      return await runDryRun(options, configuredOwners);
    }

    const explicitVmv1TestOptIn =
      options.confirmUnitTestSeed === VMV1TEST_DEFAULT_UNIT_SLUG ||
      process.env.VMV_CONFIRM_UNIT_TEST_SEED?.trim().toLowerCase() ===
        VMV1TEST_DEFAULT_UNIT_SLUG;

    let unit: UnitRecord;

    if (explicitVmv1TestOptIn) {
      const nodeEnv = process.env.NODE_ENV || "development";
      const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
      const appEnv = (process.env.APP_ENV || process.env.VASTALLY_ENV || "").trim().toLowerCase();
      if (nodeEnv === "production" || vercelEnv === "production" || appEnv === "production") {
        throw new TestDataEnvironmentError(
          "Refusing to run synthetic seed script in NODE_ENV/VERCEL_ENV/APP_ENV=production.",
          403
        );
      }
      if (options.unitSlug !== VMV1TEST_DEFAULT_UNIT_SLUG) {
        throw new TestDataEnvironmentError(
          `--confirm-unit-test-seed=vmv1test is strictly restricted to unit "${VMV1TEST_DEFAULT_UNIT_SLUG}".`,
          403
        );
      }
      if (!hasVmvFirebaseConfig()) {
        throw new Error(
          "VMV Firebase credentials are not configured. Set VMV_FIREBASE_PROJECT_ID paired with GOOGLE_APPLICATION_CREDENTIALS or VMV_FIREBASE_CLIENT_EMAIL + VMV_FIREBASE_PRIVATE_KEY."
        );
      }

      const projectId = process.env.VMV_FIREBASE_PROJECT_ID!.trim();
      const databaseId = process.env.VMV_FIREBASE_DATABASE_ID?.trim() || "(default)";
      console.log(
        `[seed:vmv-test-data] Explicit vmv1test Firestore opt-in active: project=${projectId}, database=${databaseId}`
      );

      // Explicitly bind real Firestore stores so NODE_ENV=development never falls back to in-memory.
      setVmvControlPlaneStoreForTesting(new FirestoreVmvControlPlaneStore());
      setVmvSeekerStoreForTesting(new FirestoreVmvSeekerStore());
      unit = await resolveTargetUnitReadOnly(options.unitSlug);
      const scope = resolveUnitFirestoreBinding({
        unitId: unit.unitId,
        isLegacyDefaultUnit: unit.isLegacyDefaultUnit,
        dataStoreConfig: unit.dataStoreConfig,
      });
      // Bind real Firestore stores in place on the cached UnitDataPlane (matching its
      // fingerprint) so seekerService writes directly to units/{unitId}/seekers and
      // never falls back to an in-memory store.
      const cachedPlane = getUnitDataPlane(unit);
      cachedPlane.seekers = new FirestoreSeekerStore(scope);
    } else {
      const env = assertSafeTestDataEnvironment();
      console.log(`[seed:vmv-test-data] Verified safe target: ${env.databaseLabel}`);
      unit = await resolveTargetUnitReadOnly(options.unitSlug);
    }

    if (options.command === "cleanup") {
      return await runCleanup(unit);
    }
    if (options.command === "status") {
      return await runStatus(unit);
    }
    return await runSeed(unit, configuredOwners);
  } catch (err) {
    if (err instanceof TestDataEnvironmentError) {
      console.error(`[seed:vmv-test-data] BLOCKED (${err.status}): ${err.message}`);
      return 1;
    }
    console.error(
      `[seed:vmv-test-data] ERROR: ${err instanceof Error ? err.message : String(err)}`
    );
    return 1;
  }
}
