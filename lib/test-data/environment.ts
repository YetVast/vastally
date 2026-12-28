import path from "path";
import { HttpError } from "@/lib/errors";

export type TestDatabaseKind =
  | "local-test-db"
  | "firestore-emulator"
  | "firestore-test-project"
  | "memory"
  | "production-blocked";

export interface TestDataEnvironmentStatus {
  allowed: boolean;
  nodeEnv: string;
  dbKind: TestDatabaseKind;
  databaseLabel: string;
  testDbPath: string | null;
  reason?: string;
}

export class TestDataEnvironmentError extends HttpError {
  constructor(message: string, status = 403) {
    super(status, message);
    this.name = "TestDataEnvironmentError";
  }
}

const DEFAULT_TEST_DB_RELATIVE_PATH = path.join("data", "test-db", "vastally-test.json");
const PROD_IDENTIFIER_REGEX = /(?:^|[-_./])(prod|production|live)(?:$|[-_./])|yetvast-prod|vastalliance-prod/i;
const TEST_OR_DEV_INDICATOR_REGEX = /(?:^|[-_./])(test|dev|local|sandbox|staging|demo|emulator)(?:$|[-_./])/i;

export function resolveConfiguredTestDbPath(): string {
  const raw = process.env.VASTALLY_TEST_DB_PATH?.trim();
  if (!raw) {
    return path.resolve(process.cwd(), DEFAULT_TEST_DB_RELATIVE_PATH);
  }
  // The remark keeps the build from adding the whole project to the server code.
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), raw);
}

function getDisplayTestDbPath(absPath: string): string {
  const rel = path.relative(process.cwd(), absPath);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    return rel.replace(/\\/g, "/");
  }
  return absPath;
}

function isProductionAppOrigin(rawOrigin: string | undefined): boolean {
  if (!rawOrigin) return false;
  try {
    const parsed = new URL(rawOrigin.trim());
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return false;
    }
    if (host.endsWith(".test") || host.endsWith(".local") || host.endsWith(".localhost")) {
      return false;
    }
    if (
      (host === "vastalliance.yetvast.com" || host.endsWith(".yetvast.com")) &&
      !TEST_OR_DEV_INDICATOR_REGEX.test(host)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isProductionDeployment(): boolean {
  return [
    process.env.NODE_ENV,
    process.env.VERCEL_ENV,
    process.env.APP_ENV,
    process.env.VASTALLY_ENV,
  ].some((value) => value?.trim().toLowerCase() === "production");
}

function blocked(databaseLabel: string, reason: string): TestDataEnvironmentStatus {
  return {
    allowed: false,
    nodeEnv: process.env.NODE_ENV || "development",
    dbKind: "production-blocked",
    databaseLabel,
    testDbPath: null,
    reason,
  };
}

function allowed(
  dbKind: TestDatabaseKind,
  databaseLabel: string,
  testDbPath: string | null = null
): TestDataEnvironmentStatus {
  return {
    allowed: true,
    nodeEnv: process.env.NODE_ENV || "development",
    dbKind,
    databaseLabel,
    testDbPath,
  };
}

/**
 * Decides from the settings whether sample data may be added or removed here. Refuses whenever
 * the environment or the configured database looks like the real one.
 */
export function inspectTestDataEnvironment(): TestDataEnvironmentStatus {
  /** The first of these settings that has a value. */
  const setting = (...names: string[]) =>
    names.map((name) => process.env[name]?.trim()).find(Boolean) ?? "";
  const nodeEnv = process.env.NODE_ENV || "development";

  if (isProductionDeployment() || setting("NEXT_PUBLIC_APP_ENV").toLowerCase() === "production") {
    return blocked(
      "Production Environment (Blocked)",
      "Test routes and fixture actions are unavailable outside development and test environments."
    );
  }
  if (nodeEnv !== "development" && nodeEnv !== "test") {
    return blocked(
      `Unsupported Environment (${nodeEnv})`,
      `Test routes and fixture actions are disabled in NODE_ENV="${nodeEnv}".`
    );
  }
  if (isProductionAppOrigin(setting("NEXT_PUBLIC_APP_ORIGIN", "APP_ORIGIN"))) {
    return blocked(
      "Production Origin Detected (Blocked)",
      "Refusing test-data operation: configured application origin appears to target production."
    );
  }

  const projectId = setting(
    "VMV_FIREBASE_PROJECT_ID",
    "FIREBASE_PROJECT_ID",
    "GOOGLE_CLOUD_PROJECT",
    "GCLOUD_PROJECT"
  );
  const clientEmail = setting("VMV_FIREBASE_CLIENT_EMAIL", "FIREBASE_CLIENT_EMAIL");
  const bucket = setting("VMV_FIREBASE_STORAGE_BUCKET", "FIREBASE_STORAGE_BUCKET");
  if (PROD_IDENTIFIER_REGEX.test(projectId)) {
    return blocked(
      `Production Firebase Project (${projectId})`,
      "Refusing test-data operation: configured FIREBASE_PROJECT_ID appears to be a production project."
    );
  }
  if (PROD_IDENTIFIER_REGEX.test(clientEmail)) {
    return blocked(
      "Production Firebase Service Account (Blocked)",
      "Refusing test-data operation: configured FIREBASE_CLIENT_EMAIL appears to belong to production."
    );
  }
  if (PROD_IDENTIFIER_REGEX.test(bucket) && !TEST_OR_DEV_INDICATOR_REGEX.test(bucket)) {
    return blocked(
      `Production Storage Bucket (${bucket})`,
      "Refusing test-data operation: configured FIREBASE_STORAGE_BUCKET appears to be production."
    );
  }

  const emulatorHost = setting("FIRESTORE_EMULATOR_HOST");
  if (emulatorHost) {
    return allowed(
      "firestore-emulator",
      `Firestore Emulator (${emulatorHost} · ${projectId || "demo-vastalliance-test"})`
    );
  }

  const mode = (setting("VASTALLY_DB_MODE") || "auto").toLowerCase();
  const credentials = setting(
    "VMV_FIREBASE_PRIVATE_KEY",
    "FIREBASE_PRIVATE_KEY",
    "GOOGLE_APPLICATION_CREDENTIALS"
  );
  if (projectId || clientEmail || credentials) {
    const isChosenTestProject =
      process.env.VASTALLY_ALLOW_FIRESTORE_TEST_DB === "true" &&
      TEST_OR_DEV_INDICATOR_REGEX.test(projectId) &&
      (mode === "firestore" || mode === "auto");
    return isChosenTestProject
      ? allowed("firestore-test-project", `Isolated Test Firestore Project (${projectId})`)
      : blocked(
          projectId ? `Cloud Firestore (${projectId})` : "Cloud Firestore Credentials Configured",
          "Refusing test-data operation: Cloud Firestore credentials are configured without FIRESTORE_EMULATOR_HOST or explicit non-production test project opt-in."
        );
  }

  const isPlainTestRun =
    nodeEnv === "test" && mode !== "local-test-db" && !setting("VASTALLY_TEST_DB_PATH");
  if (mode === "memory" || isPlainTestRun) {
    return allowed("memory", "In-Memory Isolated Test Store");
  }
  const testDbPath = resolveConfiguredTestDbPath();
  return allowed(
    "local-test-db",
    `Local Isolated Test DB (${getDisplayTestDbPath(testDbPath)})`,
    testDbPath
  );
}

export function isTestDataEnvironmentAllowed(): boolean {
  return inspectTestDataEnvironment().allowed;
}

export function assertSafeTestDataEnvironment(): TestDataEnvironmentStatus {
  const status = inspectTestDataEnvironment();
  if (!status.allowed) {
    throw new TestDataEnvironmentError(
      status.reason || "Test-data operations are blocked in the current environment.",
      403
    );
  }
  return status;
}
