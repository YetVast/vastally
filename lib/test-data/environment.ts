import path from "path";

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

export class TestDataEnvironmentError extends Error {
  public readonly status: number;

  constructor(message: string, status = 403) {
    super(message);
    this.name = "TestDataEnvironmentError";
    this.status = status;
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
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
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

/**
 * Inspects runtime environment and database configuration to determine whether
 * test routes and fixture seeding/cleanup may safely execute.
 * Fails closed whenever the environment or configured database looks like production.
 */
export function inspectTestDataEnvironment(): TestDataEnvironmentStatus {
  const nodeEnv = process.env.NODE_ENV || "development";
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  const appEnv = (
    process.env.APP_ENV ||
    process.env.VASTALLY_ENV ||
    process.env.NEXT_PUBLIC_APP_ENV ||
    ""
  )
    .trim()
    .toLowerCase();

  if (nodeEnv === "production" || vercelEnv === "production" || appEnv === "production") {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: "Production Environment (Blocked)",
      testDbPath: null,
      reason:
        "Test routes and fixture actions are unavailable outside development and test environments.",
    };
  }

  if (nodeEnv !== "development" && nodeEnv !== "test") {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: `Unsupported Environment (${nodeEnv})`,
      testDbPath: null,
      reason: `Test routes and fixture actions are disabled in NODE_ENV="${nodeEnv}".`,
    };
  }

  const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN || process.env.APP_ORIGIN;
  if (isProductionAppOrigin(appOrigin)) {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: "Production Origin Detected (Blocked)",
      testDbPath: null,
      reason:
        "Refusing test-data operation: configured application origin appears to target production.",
    };
  }

  const firebaseProjectId = (
    process.env.VMV_FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    ""
  ).trim();
  const firebaseClientEmail = (
    process.env.VMV_FIREBASE_CLIENT_EMAIL ||
    process.env.FIREBASE_CLIENT_EMAIL ||
    ""
  ).trim();
  const firebasePrivateKey = (
    process.env.VMV_FIREBASE_PRIVATE_KEY ||
    process.env.FIREBASE_PRIVATE_KEY ||
    ""
  ).trim();
  const googleAppCreds = (process.env.GOOGLE_APPLICATION_CREDENTIALS || "").trim();
  const firebaseStorageBucket = (process.env.FIREBASE_STORAGE_BUCKET || "").trim();
  const emulatorHost = (process.env.FIRESTORE_EMULATOR_HOST || "").trim();
  const allowCloudTestDb = process.env.VASTALLY_ALLOW_FIRESTORE_TEST_DB === "true";
  const requestedMode = (process.env.VASTALLY_DB_MODE || "auto").trim().toLowerCase();

  if (firebaseProjectId && PROD_IDENTIFIER_REGEX.test(firebaseProjectId)) {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: `Production Firebase Project (${firebaseProjectId})`,
      testDbPath: null,
      reason:
        "Refusing test-data operation: configured FIREBASE_PROJECT_ID appears to be a production project.",
    };
  }

  if (firebaseClientEmail && PROD_IDENTIFIER_REGEX.test(firebaseClientEmail)) {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: "Production Firebase Service Account (Blocked)",
      testDbPath: null,
      reason:
        "Refusing test-data operation: configured FIREBASE_CLIENT_EMAIL appears to belong to production.",
    };
  }

  if (
    firebaseStorageBucket &&
    PROD_IDENTIFIER_REGEX.test(firebaseStorageBucket) &&
    !TEST_OR_DEV_INDICATOR_REGEX.test(firebaseStorageBucket)
  ) {
    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: `Production Storage Bucket (${firebaseStorageBucket})`,
      testDbPath: null,
      reason:
        "Refusing test-data operation: configured FIREBASE_STORAGE_BUCKET appears to be production.",
    };
  }

  const hasCloudFirebaseCredentials = Boolean(
    firebaseProjectId || firebaseClientEmail || firebasePrivateKey || googleAppCreds
  );

  if (emulatorHost) {
    const project = firebaseProjectId || "demo-vastalliance-test";
    return {
      allowed: true,
      nodeEnv,
      dbKind: "firestore-emulator",
      databaseLabel: `Firestore Emulator (${emulatorHost} · ${project})`,
      testDbPath: null,
    };
  }

  if (hasCloudFirebaseCredentials) {
    if (
      allowCloudTestDb &&
      firebaseProjectId &&
      TEST_OR_DEV_INDICATOR_REGEX.test(firebaseProjectId) &&
      (requestedMode === "firestore" || requestedMode === "auto")
    ) {
      return {
        allowed: true,
        nodeEnv,
        dbKind: "firestore-test-project",
        databaseLabel: `Isolated Test Firestore Project (${firebaseProjectId})`,
        testDbPath: null,
      };
    }

    return {
      allowed: false,
      nodeEnv,
      dbKind: "production-blocked",
      databaseLabel: firebaseProjectId
        ? `Cloud Firestore (${firebaseProjectId})`
        : "Cloud Firestore Credentials Configured",
      testDbPath: null,
      reason:
        "Refusing test-data operation: Cloud Firestore credentials are configured without FIRESTORE_EMULATOR_HOST or explicit non-production test project opt-in.",
    };
  }

  if (
    requestedMode === "memory" ||
    (nodeEnv === "test" &&
      requestedMode !== "local-test-db" &&
      !process.env.VASTALLY_TEST_DB_PATH?.trim())
  ) {
    return {
      allowed: true,
      nodeEnv,
      dbKind: "memory",
      databaseLabel: "In-Memory Isolated Test Store",
      testDbPath: null,
    };
  }

  const absDbPath = resolveConfiguredTestDbPath();
  return {
    allowed: true,
    nodeEnv,
    dbKind: "local-test-db",
    databaseLabel: `Local Isolated Test DB (${getDisplayTestDbPath(absDbPath)})`,
    testDbPath: absDbPath,
  };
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
