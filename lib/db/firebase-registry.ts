import { applicationDefault, cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { UnitDataStoreConfig } from "@/types/vmv";

export const VMV_FIREBASE_APP_NAME = "vmv-control-plane";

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

export function hasVmvServiceAccountEnv(): boolean {
  return (
    Boolean(process.env.VMV_FIREBASE_PROJECT_ID?.trim()) &&
    Boolean(process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim()) &&
    Boolean(process.env.VMV_FIREBASE_PRIVATE_KEY?.trim())
  );
}

export function hasPartialVmvServiceAccountEnv(): boolean {
  const count = [
    process.env.VMV_FIREBASE_PROJECT_ID?.trim(),
    process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim(),
    process.env.VMV_FIREBASE_PRIVATE_KEY?.trim(),
  ].filter(Boolean).length;
  return count > 0 && count < 3;
}

/**
 * Pure environment check for VMV Firebase persistence without initializing any
 * Firebase Admin SDK app or triggering network calls.
 * Strictly isolated from unrelated `FIREBASE_*` variables used by other YVS apps.
 */
export function hasVmvFirebaseConfig(): boolean {
  if (hasVmvServiceAccountEnv()) return true;
  if (hasPartialVmvServiceAccountEnv()) return false;
  if (Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim())) return true;
  if (
    process.env.NODE_ENV !== "production" &&
    Boolean(process.env.FIRESTORE_EMULATOR_HOST?.trim())
  ) {
    return true;
  }
  return false;
}

/**
 * Lazy singleton Firebase Admin App strictly scoped to VMV (`vmv-control-plane`),
 * avoiding duplicate initialization and conflicts with any other Firebase apps.
 */
export function getVmvControlPlaneApp(): App {
  const existing = getApps().find((a) => a.name === VMV_FIREBASE_APP_NAME);
  if (existing) {
    return existing;
  }

  const projectId = process.env.VMV_FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = normalizePrivateKey(process.env.VMV_FIREBASE_PRIVATE_KEY);

  if (projectId && clientEmail && privateKey) {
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
  }

  if (hasPartialVmvServiceAccountEnv()) {
    const missing = [
      !projectId ? "VMV_FIREBASE_PROJECT_ID" : null,
      !clientEmail ? "VMV_FIREBASE_CLIENT_EMAIL" : null,
      !privateKey ? "VMV_FIREBASE_PRIVATE_KEY" : null,
    ].filter(Boolean);
    throw new Error(
      `Incomplete VMV Firebase configuration. Missing: ${missing.join(", ")}.`
    );
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    return initializeApp(
      {
        credential: applicationDefault(),
      },
      VMV_FIREBASE_APP_NAME
    );
  }

  if (
    process.env.NODE_ENV !== "production" &&
    process.env.FIRESTORE_EMULATOR_HOST?.trim()
  ) {
    return initializeApp(
      {
        projectId: process.env.VMV_FIREBASE_PROJECT_ID?.trim() || "demo-vmv-test",
      },
      VMV_FIREBASE_APP_NAME
    );
  }

  throw new Error(
    "VMV Firebase persistence is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY (or GOOGLE_APPLICATION_CREDENTIALS)."
  );
}

/**
 * Returns the Firestore instance for the VMV control plane (`vmv_units` collection).
 * Initialized lazily on first persistence call; never required for Yet Vast Auth login.
 */
export function getVmvFirestore(): Firestore {
  const app = getVmvControlPlaneApp();
  const databaseId = process.env.VMV_FIREBASE_DATABASE_ID?.trim();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}

function getDefaultApp(): App {
  if (getApps().some((a) => a.name === "[DEFAULT]")) {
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
  const fallbackClientEmail =
    process.env.VMV_FIREBASE_CLIENT_EMAIL?.trim() || process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const fallbackPrivateKey =
    normalizePrivateKey(process.env.VMV_FIREBASE_PRIVATE_KEY) ||
    normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  if (dataStoreConfig.firebaseProjectId && fallbackClientEmail && fallbackPrivateKey) {
    return initializeApp(
      {
        projectId: dataStoreConfig.firebaseProjectId,
        credential: cert({
          projectId: dataStoreConfig.firebaseProjectId,
          clientEmail: fallbackClientEmail,
          privateKey: fallbackPrivateKey,
        }),
        ...(dataStoreConfig.storageBucket ? { storageBucket: dataStoreConfig.storageBucket } : {}),
      },
      appName
    );
  }

  return hasVmvFirebaseConfig() ? getVmvControlPlaneApp() : getDefaultApp();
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

  const db = hasVmvServiceAccountEnv() ? getVmvFirestore() : getDefaultFirestore();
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
  const app =
    unitId && dataStoreConfig
      ? getFirebaseAppForUnit(unitId, dataStoreConfig)
      : hasVmvFirebaseConfig()
        ? getVmvControlPlaneApp()
        : getDefaultApp();
  const bucketName = dataStoreConfig?.storageBucket?.trim() || process.env.FIREBASE_STORAGE_BUCKET?.trim();
  return bucketName ? getStorage(app).bucket(bucketName) : getStorage(app).bucket();
}
