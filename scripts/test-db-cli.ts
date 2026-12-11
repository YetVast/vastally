import { getDefaultLocalTestDatabaseFile } from "@/lib/db/local-file-db";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { isValidTestDataModuleId, TestDataModuleId } from "@/lib/test-data/modules";
import { ModuleSeedResult, testSeedService } from "@/services/test-seed.service";

function parseModuleArg(args: string[]): TestDataModuleId | null {
  for (const arg of args) {
    if (arg.startsWith("--module=")) {
      const value = arg.slice("--module=".length).trim();
      if (!isValidTestDataModuleId(value)) {
        throw new Error(
          `Unknown module "${value}". Valid modules: profiles, seekers, submissions, seeker-submissions, settings.`
        );
      }
      return value;
    }
  }
  return null;
}

function formatSeedSummary(res: ModuleSeedResult): string {
  if (res.action === "cleanup") {
    return `- ${res.module} (${res.moduleTitle}): removed=${res.removed.length}, notPresent=${res.notPresent.length}, preserved=${res.preserved.length}`;
  }
  return `- ${res.module} (${res.moduleTitle}): created=${res.created.length}, alreadyPresent=${res.alreadyPresent.length}, preserved=${res.preserved.length}`;
}

export async function runCli(argv: string[]): Promise<number> {
  const command = (argv[0] || "setup").trim().toLowerCase();
  const rest = argv.slice(1);

  try {
    const env = assertSafeTestDataEnvironment();

    if (command !== "init" && command !== "seed" && command !== "setup" && command !== "cleanup") {
      console.error(
        `Unknown command "${command}". Expected one of: init, seed, setup, cleanup.`
      );
      return 1;
    }

    const moduleFilter = parseModuleArg(rest);

    if (command === "init" || command === "setup") {
      if (env.dbKind === "local-test-db") {
        const initRes = await getDefaultLocalTestDatabaseFile().initialize();
        console.log(
          `[test-db] ${initRes.created ? "Initialized" : "Verified existing"} isolated test DB: ${env.databaseLabel}`
        );
      } else {
        console.log(`[test-db] Verified safe non-production target: ${env.databaseLabel}`);
      }

      if (command === "init") {
        return 0;
      }
    }

    if (command === "seed" || command === "setup") {
      if (env.dbKind === "local-test-db" && command === "seed") {
        await getDefaultLocalTestDatabaseFile().initialize();
      }
      const results = moduleFilter
        ? [await testSeedService.seedModuleFromCli(moduleFilter)]
        : await testSeedService.seedAllModulesFromCli();
      console.log(`[test-db] Seeded fixtures into ${env.databaseLabel}:`);
      for (const r of results) {
        console.log(formatSeedSummary(r));
      }
      return 0;
    }

    if (command === "cleanup") {
      const results = await testSeedService.cleanupAllModulesFromCli();
      console.log(`[test-db] Scoped fixture cleanup on ${env.databaseLabel}:`);
      for (const r of results) {
        console.log(formatSeedSummary(r));
      }
      return 0;
    }

    return 0;
  } catch (err) {
    if (err instanceof TestDataEnvironmentError) {
      console.error(`[test-db] BLOCKED (${err.status}): ${err.message}`);
      return 1;
    }
    console.error(`[test-db] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}
