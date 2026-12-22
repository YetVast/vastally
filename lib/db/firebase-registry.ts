import {
  applicationDefault,
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { UnitDataStoreConfig } from "@/types/vmv";

export const VMV_FIREBASE_APP_NAME = "vmv-control-plane" as const;

function normalizePrivateKey(raw?: string): string | undefined {
  if (!raw) return undefined;
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value.replace(/\\n/g, "\n");
}

function createVmvPersistenceConfigError(message: string, cause?: unknown): Error {
  const err = new Error(message, cause !== undefined ? { cause } : undefined) as Error & {
    status?: number;
    code?: string;
  };
  err.status = 503;
  err.code = "FIRESTORE_UNAVAILABLE";
  return err;
}

/**
 * Pure environment check for VMV's isolated Firebase Admin configuration.
 * Never imports or initializes any Firebase app, never reads generic `FIREBASE_*`
 * variables, and never touches Yet Vast Auth configuration.
 */
export function hasVmvFirebaseConfig(): boolean {
  const projectId = process.env.VMV_FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizePrivateKey(process.env.VMV_FIREBASE_PRIVATE_KEY);
  if (projectId && clientEmail && privateKey) {
    return true;
  }
  // Support GOOGLE_APPLICATION_CREDENTIALS strictly when paired with explicit
  // VMV_FIREBASE_PROJECT_ID so shared host credentials cannot silently target
  // another Yet Vast Solutions project.
  const gac = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  return Boolean(projectId && gac);
}

/**
 * Lazily initializes and returns the named singleton Firebase Admin App dedicated
 * exclusively to VMV control-plane Firestore persistence (`vmv-control-plane`).
 * Never touches the unnamed `[DEFAULT]` app or any Yet Vast Auth credentials.
 */
export function getVmvFirebaseApp(): App {
  const existing = getApps().find((a) => a.name === VMV_FIREBASE_APP_NAME);
  if (existing) {
    return existing;
  }

  const projectId = process.env.VMV_FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizePrivateKey(process.env.VMV_FIREBASE_PRIVATE_KEY);

  if (projectId && clientEmail && privateKey) {
    try {
      return initializeApp(
        {
          projectId,
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        },
        VMV_FIREBASE_APP_NAME
      );
    } catch (err) {
      throw createVmvPersistenceConfigError(
        `Failed to initialize VMV Firebase Admin app: ${
          err instanceof Error ? err.message : String(err)
        }`,
        err
      );
    }
  }

  const gac = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (projectId && gac) {
    try {
      return initializeApp(
        {
          projectId,
          credential: applicationDefault(),
        },
        VMV_FIREBASE_APP_NAME
      );
    } catch (err) {
      throw createVmvPersistenceConfigError(
        `Failed to initialize VMV Firebase Admin app with GOOGLE_APPLICATION_CREDENTIALS: ${
          err instanceof Error ? err.message : String(err)
        }`,
        err
      );
    }
  }

  throw createVmvPersistenceConfigError(
    "VMV Firestore persistence is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY (or VMV_FIREBASE_PROJECT_ID with GOOGLE_APPLICATION_CREDENTIALS)."
  );
}

/**
 * Lazily returns the Firestore client bound to the named VMV control-plane app.
 * Never initializes Firebase Authentication or reads generic `FIREBASE_*` variables.
 */
export function getVmvFirestore(): Firestore {
  const app = getVmvFirebaseApp();
  const databaseId = process.env.VMV_FIREBASE_DATABASE_ID?.trim();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}

function getDefaultApp(): App {
  const existingDefault = getApps().find((a) => a.name === "[DEFAULT]");
  if (existingDefault) {
    return getApp();
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  if (projectId && clientEmail && privateKey) {
    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  }

  return initializeApp();
}

export function getDefaultFirestore(): Firestore {
  const app = getDefaultApp();
  const databaseId = process.env.FIREBASE_DATABASE_ID?.trim();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}

interface ParsedServiceAccountEnv {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

function readDedicatedCredentialsFromEnv(envKey?: string): ParsedServiceAccountEnv | null {
  if (!envKey) return null;
  // Strictly allow valid uppercase env key identifiers
  if (!/^[A-Z0-9_]+$/.test(envKey)) return null;
  const raw = process.env[envKey]?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      project_id?: string;
      projectId?: string;
      client_email?: string;
      clientEmail?: string;
      private_key?: string;
      privateKey?: string;
    };
    const projectId = parsed.projectId || parsed.project_id;
    const clientEmail = parsed.clientEmail || parsed.client_email;
    const privateKey = (parsed.privateKey || parsed.private_key)?.replace(/\\n/g, "\n");
    if (!projectId || !clientEmail || !privateKey) return null;
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

/**
 * Resolves a Firebase Admin App instance for a dedicated unit configuration,
 * caching named apps per unitId so warm serverless instances reuse connections.
 */
export function getFirebaseAppForUnit(
  unitId: string,
  dataStoreConfig?: UnitDataStoreConfig
): App {
  if (!dataStoreConfig || dataStoreConfig.mode !== "dedicated_firebase_app") {
    return getDefaultApp();
  }

  const appName = `vmv-unit-${unitId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) {
    return existing;
  }

  const creds = readDedicatedCredentialsFromEnv(dataStoreConfig.credentialsEnvKey);
  if (creds) {
    return initializeApp(
      {
        credential: cert(creds),
        ...(dataStoreConfig.storageBucket ? { storageBucket: dataStoreConfig.storageBucket } : {}),
      },
      appName
    );
  }

  // Fallback to default credentials targeting named project/database when ADC is shared
  if (dataStoreConfig.firebaseProjectId && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return initializeApp(
      {
        projectId: dataStoreConfig.firebaseProjectId,
        credential: cert({
          projectId: dataStoreConfig.firebaseProjectId,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        }),
        ...(dataStoreConfig.storageBucket ? { storageBucket: dataStoreConfig.storageBucket } : {}),
      },
      appName
    );
  }

  return getDefaultApp();
}

export function resolveUnitFirestoreBinding(params: {
  unitId: string;
  isLegacyDefaultUnit?: boolean;
  dataStoreConfig?: UnitDataStoreConfig;
}): { db: Firestore; collectionPrefix: string } {
  const { unitId, isLegacyDefaultUnit, dataStoreConfig } = params;

  if (dataStoreConfig?.mode === "dedicated_firebase_app") {
    const app = getFirebaseAppForUnit(unitId, dataStoreConfig);
    const db = dataStoreConfig.firebaseDatabaseId
      ? getFirestore(app, dataStoreConfig.firebaseDatabaseId)
      : getFirestore(app);
    return {
      db,
      collectionPrefix: "",
    };
  }

  if (hasVmvFirebaseConfig()) {
    const db = getVmvFirestore();
    if (isLegacyDefaultUnit) {
      return {
        db,
        collectionPrefix: "",
      };
    }
    // Strict per-unit Firestore subcollection namespace: units/{unitId}/{collection}
    return {
      db,
      collectionPrefix: `units/${unitId}/`,
    };
  }

  const db = getDefaultFirestore();
  if (isLegacyDefaultUnit) {
    return {
      db,
      collectionPrefix: "",
    };
  }

  // Strict per-unit Firestore subcollection namespace: units/{unitId}/{collection}
  return {
    db,
    collectionPrefix: `units/${unitId}/`,
  };
}

export function getUnitStorageBucket(
  unitId?: string,
  dataStoreConfig?: UnitDataStoreConfig
) {
  const app = unitId && dataStoreConfig ? getFirebaseAppForUnit(unitId, dataStoreConfig) : getDefaultApp();
  const bucketName = dataStoreConfig?.storageBucket?.trim() || process.env.FIREBASE_STORAGE_BUCKET?.trim();
  return bucketName ? getStorage(app).bucket(bucketName) : getStorage(app).bucket();
}
