import { LocalFileDocumentDatabase } from "@/lib/db/local-file-db";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import {
  isValidTestDataModuleId,
  TEST_DATA_MODULE_ORDER,
  type TestDataModuleId,
} from "@/lib/test-data/modules";
import { testSeedService, type ModuleSeedResult } from "@/services/test-seed.service";

const COMMANDS = ["init", "seed", "setup", "cleanup"];

function parseModules(args: string[]): TestDataModuleId[] {
  const value = args.find((arg) => arg.startsWith("--module="))?.slice("--module=".length).trim();
  if (value === undefined) return TEST_DATA_MODULE_ORDER;
  if (!isValidTestDataModuleId(value)) {
    throw new Error(
      `Unknown module "${value}". Valid modules: ${TEST_DATA_MODULE_ORDER.join(", ")}.`
    );
  }
  return [value];
}

function describe(result: ModuleSeedResult): string {
  const counts =
    result.action === "cleanup"
      ? { removed: result.removed, notPresent: result.notPresent, preserved: result.preserved }
      : {
          created: result.created,
          alreadyPresent: result.alreadyPresent,
          preserved: result.preserved,
        };
  const summary = Object.entries(counts).map(([name, items]) => `${name}=${items.length}`);
  return `- ${result.module} (${result.moduleTitle}): ${summary.join(", ")}`;
}

export async function run(argv: string[]): Promise<number> {
  try {
    const command = (argv[0] || "setup").trim().toLowerCase();
    if (!COMMANDS.includes(command)) {
      throw new Error(`Unknown command "${command}". Expected one of: ${COMMANDS.join(", ")}.`);
    }
    const environment = assertSafeTestDataEnvironment();
    const modules = parseModules(argv.slice(1));

    if (command !== "cleanup" && environment.dbKind === "local-test-db") {
      const { created } = await new LocalFileDocumentDatabase().initialize();
      console.log(
        `[test-db] ${created ? "Initialized" : "Verified existing"} isolated test DB: ${environment.databaseLabel}`
      );
    } else {
      console.log(`[test-db] Verified safe non-production target: ${environment.databaseLabel}`);
    }
    if (command === "init") return 0;

    const action = command === "cleanup" ? "cleanup" : "seed";
    for (const result of await testSeedService.runFromCli(action, modules)) {
      console.log(describe(result));
    }
    return 0;
  } catch (error) {
    const isBlocked = error instanceof TestDataEnvironmentError;
    console.error(
      `[test-db] ${isBlocked ? "BLOCKED" : "ERROR"}: ${error instanceof Error ? error.message : String(error)}`
    );
    return 1;
  }
}
