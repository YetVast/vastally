import { assertAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataPlane, type UnitDataScope } from "@/lib/db";
import { getDocumentStorage } from "@/lib/storage";
import {
  assertSafeTestDataEnvironment,
  type TestDataEnvironmentStatus,
} from "@/lib/test-data/environment";
import { buildProfileFixtures, buildSeekerFixtures } from "@/lib/test-data/fixtures";
import {
  TEST_DATA_MODULE_ORDER,
  TEST_DATA_MODULES,
  type TestDataModuleId,
} from "@/lib/test-data/modules";
import { DEFAULT_LEGACY_UNIT_ID, DEFAULT_LEGACY_UNIT_SLUG } from "@/lib/vmv/slug";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { UnitConfig } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

export interface FixtureItemSummary {
  key: string;
  label: string;
  status: string;
  detail?: string;
}

export interface ModuleSeedResult {
  module: TestDataModuleId;
  moduleTitle: string;
  action: "seed" | "cleanup";
  environment: TestDataEnvironmentStatus;
  created: FixtureItemSummary[];
  alreadyPresent: FixtureItemSummary[];
  /** Things a person set themselves, which are never touched. */
  preserved: FixtureItemSummary[];
  removed: FixtureItemSummary[];
  notPresent: FixtureItemSummary[];
}

export interface ModuleTestStatusSnapshot {
  module: TestDataModuleId;
  moduleTitle: string;
  environment: TestDataEnvironmentStatus;
  totalFixtures: number;
  presentCount: number;
  items: Array<FixtureItemSummary & { present: boolean }>;
}

export type TestSeedUnitScope = UnitDataScope & { slug?: string; displayName?: string };

/** One piece of sample data, with its state in the database right now. */
interface Fixture {
  summary: FixtureItemSummary;
  state: "ABSENT" | "PRESENT" | "SET_BY_USER";
  add: () => Promise<unknown>;
  remove: () => Promise<unknown>;
}

const DEFAULT_UNIT: TestSeedUnitScope = {
  unitId: DEFAULT_LEGACY_UNIT_ID,
  slug: DEFAULT_LEGACY_UNIT_SLUG,
  displayName: "VastAlliance",
  isLegacyDefaultUnit: true,
};

const CONTACT_PHONE = "+91 90000 12345";
/** Tells a sample picture's address apart from one that a person chose. */
const IMAGE_MARKER = "fixture=vastally-settings-v1";
/** The smallest possible picture: one pixel. */
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function listProfileFixtures({ profiles }: UnitDataPlane): Promise<Fixture[]> {
  return Promise.all(
    buildProfileFixtures().map(async (record): Promise<Fixture> => {
      const existing = await profiles.getProfileById(record.profileId);
      return {
        summary: {
          key: record.profileId,
          label: record.name,
          status: (existing ?? record).status,
          detail: `${record.creationSource} · ${record.details.length} details`,
        },
        state: existing ? "PRESENT" : "ABSENT",
        add: () => profiles.saveProfile(record),
        remove: () => profiles.deleteProfileById(record.profileId),
      };
    })
  );
}

function listSeekerFixtures(
  { seekers }: UnitDataPlane,
  unit: TestSeedUnitScope
): Promise<Fixture[]> {
  return Promise.all(
    buildSeekerFixtures().map(async (record): Promise<Fixture> => {
      const id = record.seekerUniqueId;
      const existing = await seekers.getSeekerById(id);
      return {
        summary: {
          key: id,
          label: record.fullName,
          status: (existing ?? record).status,
          detail: `${record.candidateIdentity} · ${record.creationSource}`,
        },
        state: existing ? "PRESENT" : "ABSENT",
        add: () => seekers.createSeeker({ ...record, unitId: unit.unitId, unitSlug: unit.slug }),
        remove: () => seekers.deleteSeekerById(id),
      };
    })
  );
}

async function listSettingsFixtures(
  { config }: UnitDataPlane,
  unit: TestSeedUnitScope,
  actorId: string
): Promise<Fixture[]> {
  const current = await config.getConfig();
  const storage = getDocumentStorage(unit);
  const change = async (changes: Partial<UnitConfig>) =>
    config.saveConfig({
      id: "vastalliance_config",
      displayName: unit.displayName || "VastAlliance",
      ...(await config.getConfig()),
      ...changes,
      updatedAt: new Date().toISOString(),
      updatedBy: actorId,
    });

  const describe = (
    key: string,
    label: string,
    sample: string,
    value: string | undefined
  ): Pick<Fixture, "summary" | "state"> => ({
    summary: {
      key,
      label,
      status: value === sample ? "FIXTURE_SEEDED" : value ? "CUSTOM_SET" : "UNSET",
      detail: value || sample,
    },
    state: value === sample ? "PRESENT" : value ? "SET_BY_USER" : "ABSENT",
  });

  const describeImage = (slot: "bride" | "groom"): Fixture => {
    const field = `${slot}SelectionImage` as const;
    const url = `${unitPaths(unit.slug || DEFAULT_LEGACY_UNIT_SLUG).api}/config/image?slot=${slot}&${IMAGE_MARKER}`;
    const storagePath = current?.[`${field}StoragePath`];
    return {
      ...describe(
        field,
        slot === "bride" ? "Bride Selection Image" : "Groom Selection Image",
        url,
        // Sample pictures made by an older version have a shorter address.
        current?.[`${field}Url`]?.includes(IMAGE_MARKER)
          ? url
          : current?.[`${field}Url`] || current?.[`${field}Path`]
      ),
      add: async () =>
        change({
          [`${field}Url`]: url,
          [`${field}StoragePath`]: await storage.saveDocument(
            Buffer.from(SAMPLE_PNG_BASE64, "base64"),
            `fixture-${slot}-selection.png`,
            "image/png",
            "config_fixture"
          ),
        }),
      remove: async () => {
        await change({ [`${field}Url`]: undefined, [`${field}StoragePath`]: undefined });
        if (storagePath) await storage.deleteDocument(storagePath);
      },
    };
  };

  return [
    {
      ...describe(
        "adminContactPhone",
        "Admin Contact Phone",
        CONTACT_PHONE,
        current?.adminContactPhone
      ),
      add: () => change({ adminContactPhone: CONTACT_PHONE }),
      remove: () => change({ adminContactPhone: undefined }),
    },
    describeImage("bride"),
    describeImage("groom"),
  ];
}

function listFixtures(
  moduleId: TestDataModuleId,
  unit: TestSeedUnitScope,
  actorId: string
): Promise<Fixture[]> {
  const dataPlane = getUnitDataPlane(unit);
  if (moduleId === "profiles") return listProfileFixtures(dataPlane);
  if (moduleId === "seekers") return listSeekerFixtures(dataPlane, unit);
  return listSettingsFixtures(dataPlane, unit, actorId);
}

/** Adds sample data to a test database, and takes exactly that data out again. */
export class TestSeedService {
  /** Looks at what is there without writing anything. */
  async getModuleStatus(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit: TestSeedUnitScope = DEFAULT_UNIT
  ): Promise<ModuleTestStatusSnapshot> {
    assertAdmin(adminUser);
    const environment = assertSafeTestDataEnvironment();
    const fixtures = await listFixtures(moduleId, unit, adminUser.yvUserId);
    const items = fixtures.map(({ summary, state }) => ({
      ...summary,
      present: state === "PRESENT",
    }));
    return {
      module: moduleId,
      moduleTitle: TEST_DATA_MODULES[moduleId].title,
      environment,
      totalFixtures: items.length,
      presentCount: items.filter((item) => item.present).length,
      items,
    };
  }

  async seedModuleAsAdmin(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    assertAdmin(adminUser);
    return this.run("seed", moduleId, adminUser.yvUserId, unit);
  }

  async cleanupModuleAsAdmin(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    assertAdmin(adminUser);
    return this.run("cleanup", moduleId, adminUser.yvUserId, unit);
  }

  /** For the command line, where the test database itself is the only thing to protect. */
  async runFromCli(
    action: "seed" | "cleanup",
    modules: TestDataModuleId[] = TEST_DATA_MODULE_ORDER
  ): Promise<ModuleSeedResult[]> {
    const results: ModuleSeedResult[] = [];
    for (const moduleId of modules) {
      results.push(await this.run(action, moduleId, `cli_test_${action}`));
    }
    return results;
  }

  private async run(
    action: "seed" | "cleanup",
    moduleId: TestDataModuleId,
    actorId: string,
    unit: TestSeedUnitScope = DEFAULT_UNIT
  ): Promise<ModuleSeedResult> {
    const result: ModuleSeedResult = {
      module: moduleId,
      moduleTitle: TEST_DATA_MODULES[moduleId].title,
      action,
      environment: assertSafeTestDataEnvironment(),
      created: [],
      alreadyPresent: [],
      preserved: [],
      removed: [],
      notPresent: [],
    };
    // One after another: the settings are all kept in the same record.
    for (const { summary, state, add, remove } of await listFixtures(moduleId, unit, actorId)) {
      if (state === "SET_BY_USER") {
        result.preserved.push({ ...summary, status: "PRESERVED_CUSTOM" });
      } else if (action === "seed" && state === "ABSENT") {
        await add();
        result.created.push(summary);
      } else if (action === "seed") {
        result.alreadyPresent.push(summary);
      } else if (state === "PRESENT") {
        await remove();
        result.removed.push({ ...summary, status: "REMOVED" });
      } else {
        result.notPresent.push({ ...summary, status: "NOT_PRESENT" });
      }
    }
    return result;
  }
}

export const testSeedService = new TestSeedService();
