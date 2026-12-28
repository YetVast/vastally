import {
  createUnitDataPlane,
  getDatabase,
  getVmvControlPlaneStore,
  getVmvSeekerStore,
  type UnitDataPlane,
} from "@/lib/db";
import { FirestoreDocumentDatabase } from "@/lib/db/document-db";
import { getVmvFirestore, hasVmvFirebaseConfig } from "@/lib/db/firebase-registry";
import { VmvSeekerStore } from "@/lib/db/registration-store";
import { VmvControlPlaneStore } from "@/lib/db/unit-store";
import { buildNewSeekerRecord } from "@/lib/seeker/new-record";
import { buildNormalizedSeekerNameKey } from "@/lib/seeker/profile";
import {
  assertSafeTestDataEnvironment,
  isProductionDeployment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { syntheticProfileId } from "@/lib/test-data/profile-ids";
import {
  buildSyntheticBiodata,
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
  type ConfiguredTestOwnerAccount,
  type SyntheticProfileFixture,
} from "@/lib/test-data/vmv1test-synthetic-profiles";
import type { SeekerRecord } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";

/**
 * Fills a test bureau with 20 made-up candidates, or takes exactly those out again. Bureaus and
 * registrations are only read, and no sign-in accounts are made up.
 */
const LOG = "[seed:vmv-test-data]";
const COMMANDS = ["seed", "cleanup", "status"];

interface Options {
  command: string;
  unitSlug: string;
  isDryRun: boolean;
  owners?: string;
  confirmedUnit?: string;
}

interface Row {
  profileId: string;
  profileType: string;
  fullName: string;
  status: string;
  owner: string;
  result: string;
}

function parseOptions(argv: string[]): Options {
  const hasCommand = Boolean(argv[0] && !argv[0].startsWith("--"));
  const options: Options = {
    command: hasCommand ? argv[0]!.trim().toLowerCase() : "seed",
    unitSlug: VMV1TEST_DEFAULT_UNIT_SLUG,
    isDryRun: false,
  };
  if (!COMMANDS.includes(options.command)) {
    throw new Error(
      `Unknown command "${options.command}". Expected one of: ${COMMANDS.join(", ")}.`
    );
  }
  for (const arg of hasCommand ? argv.slice(1) : argv) {
    const [name, value = ""] = arg.split(/=(.*)/s);
    if (name === "--dry-run") options.isDryRun = true;
    else if (name === "--unit-slug") options.unitSlug = value.trim().toLowerCase();
    else if (name === "--owners") options.owners = value.trim();
    else if (name === "--confirm-unit-test-seed") {
      options.confirmedUnit = value.trim().toLowerCase();
    } else {
      throw new Error(
        `Unknown option "${arg}". Supported options: --dry-run, --unit-slug=<slug>, --owners=<pairs|json>, --confirm-unit-test-seed=vmv1test.`
      );
    }
  }
  if (!options.unitSlug) throw new Error("--unit-slug cannot be empty.");
  return options;
}

/**
 * Normally only a local or emulated database is allowed. Writing to the shared test bureau in the
 * real database needs its name typed out, and no other bureau can be chosen that way.
 */
function openStores(options: Options) {
  const confirmedUnit =
    options.confirmedUnit ?? process.env.VMV_CONFIRM_UNIT_TEST_SEED?.trim().toLowerCase();
  if (confirmedUnit !== VMV1TEST_DEFAULT_UNIT_SLUG) {
    console.log(`${LOG} Verified safe target: ${assertSafeTestDataEnvironment().databaseLabel}`);
    return { db: getDatabase(), units: getVmvControlPlaneStore(), members: getVmvSeekerStore() };
  }
  if (isProductionDeployment()) {
    throw new TestDataEnvironmentError("Refusing to add test data in production.");
  }
  if (options.unitSlug !== VMV1TEST_DEFAULT_UNIT_SLUG) {
    throw new TestDataEnvironmentError(
      `--confirm-unit-test-seed=vmv1test only works for the unit "${VMV1TEST_DEFAULT_UNIT_SLUG}".`
    );
  }
  if (!hasVmvFirebaseConfig()) {
    throw new Error("VMV Firebase credentials are not configured. Set the VMV_FIREBASE_* values.");
  }
  console.log(`${LOG} Using Firestore project ${process.env.VMV_FIREBASE_PROJECT_ID}`);
  const db = new FirestoreDocumentDatabase(getVmvFirestore);
  return { db, units: new VmvControlPlaneStore(db), members: new VmvSeekerStore(db) };
}

function buildRecord(
  fixture: SyntheticProfileFixture,
  unit: UnitRecord,
  owners: ConfiguredTestOwnerAccount[]
): SeekerRecord {
  const nowIso = new Date().toISOString();
  const id = syntheticProfileId(fixture);
  const owner = resolveFixtureOwner(fixture, owners);
  const record = buildNewSeekerRecord({
    // Only names the origin of the records. It is not an account that could sign in.
    user: {
      yvUserId: VMV1TEST_SEED_ACTOR_USER_ID,
      displayName: VMV1TEST_SEED_ACTOR_DISPLAY_NAME,
      email: "vmv1test-seed-script@example.invalid",
      emailVerified: false,
      role: "UNIT_ADMIN",
      provider: "google",
      authenticatedAt: nowIso,
    },
    unit,
    isPrivate: false,
    profileType: fixture.profileType,
    name: buildNormalizedSeekerNameKey(fixture.firstName, fixture.surname),
    dateOfBirth: fixture.dateOfBirth,
    timeOfBirth: fixture.timeOfBirth,
    familyEmail: owner.ownerEmail,
    biodata: buildSyntheticBiodata(fixture, id),
    idempotencyKey: fixture.idempotencyKey,
    nowIso,
  });
  const status = fixture.targetStatus;
  return {
    ...record,
    seekerUniqueId: id,
    profileId: id,
    ownerUserId: owner.ownerUserId,
    status,
    tags: [
      ...record.tags,
      ...(status === "VERIFIED" ? ["Verified by Admin"] : []),
      SYNTHETIC_TEST_DATA_TAG,
      VMV1TEST_SEED_BATCH_TAG,
    ],
    moderationHistory:
      status === "NOT_VERIFIED"
        ? []
        : [
            {
              action: status === "VERIFIED" ? "VERIFY" : "IGNORE",
              actorId: VMV1TEST_SEED_ACTOR_USER_ID,
              actorDisplayName: VMV1TEST_SEED_ACTOR_DISPLAY_NAME,
              timestamp: nowIso,
              fromStatus: "NOT_VERIFIED",
              toStatus: status,
              reason: fixture.moderationReason,
            },
          ],
  };
}

const toRow = (record: SeekerRecord, result: string): Row => ({
  profileId: record.seekerUniqueId,
  profileType: record.profileType,
  fullName: record.fullName,
  status: record.status,
  owner: record.ownerUserId ?? `${record.ownerEmail} (no account)`,
  result,
});

async function seed(
  { seekers }: UnitDataPlane,
  unit: UnitRecord,
  owners: ConfiguredTestOwnerAccount[]
): Promise<Row[]> {
  const existing = new Map((await seekers.listSeekers()).map((s) => [s.idempotencyKey, s]));
  const rows: Row[] = [];
  for (const fixture of VMV1TEST_SYNTHETIC_PROFILES) {
    const found = existing.get(fixture.idempotencyKey);
    if (found) {
      rows.push(toRow(found, isOwnedByVmv1TestSeed(found, unit.unitId, unit.slug) ? "PRESENT" : "SKIPPED"));
      continue;
    }
    const record = buildRecord(fixture, unit, owners);
    const { created } = await seekers.createSeeker(record, { refuseDuplicate: true });
    rows.push(toRow(record, created ? "CREATED" : "SKIPPED (same person exists)"));
  }
  return rows;
}

export async function run(argv: string[]): Promise<number> {
  try {
    const options = parseOptions(argv);
    const owners = parseConfiguredTestOwners(
      options.owners ?? process.env.VMV_TEST_OWNER_ACCOUNTS
    );
    console.log(`${LOG} ${options.command} "${options.unitSlug}", batch ${VMV1TEST_SEED_BATCH_ID}`);

    if (options.isDryRun) {
      const unit = { unitId: "dry-run", slug: options.unitSlug } as UnitRecord;
      const records = VMV1TEST_SYNTHETIC_PROFILES.map((item) => buildRecord(item, unit, owners));
      console.table(records.map((record) => toRow(record, "DRY RUN")));
      console.log(`${LOG} Dry run: nothing was read or written.`);
      return 0;
    }

    const { db, units, members } = openStores(options);
    const unit = await units.getUnitBySlug(options.unitSlug);
    if (!unit) {
      throw new Error(`Unit "${options.unitSlug}" was not found. Create it first.`);
    }
    for (const { yvUserId } of owners) {
      const member = await members.getSeekerByUserAndUnit(yvUserId, unit.unitId);
      console.log(`${LOG} Test owner ${yvUserId}: ${member?.status ?? "not registered here"}`);
    }

    const dataPlane = createUnitDataPlane(db, unit);
    let rows: Row[];
    if (options.command === "seed") {
      rows = await seed(dataPlane, unit, owners);
    } else {
      const seeded = (await dataPlane.seekers.listSeekers()).filter((record) =>
        isOwnedByVmv1TestSeed(record, unit.unitId, unit.slug)
      );
      if (options.command === "cleanup") {
        for (const { seekerUniqueId } of seeded) {
          await dataPlane.seekers.deleteSeekerById(seekerUniqueId);
        }
      }
      rows = seeded.map((record) =>
        toRow(record, options.command === "cleanup" ? "REMOVED" : "PRESENT")
      );
    }
    console.table(rows);
    console.log(`${LOG} Done: ${rows.length} of ${VMV1TEST_SYNTHETIC_PROFILES.length} test candidates.`);
    return 0;
  } catch (error) {
    const isBlocked = error instanceof TestDataEnvironmentError;
    console.error(
      `${LOG} ${isBlocked ? "BLOCKED" : "ERROR"}: ${error instanceof Error ? error.message : String(error)}`
    );
    return 1;
  }
}
