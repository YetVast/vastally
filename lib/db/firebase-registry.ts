import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { UnitDataStoreConfig } from "@/types/vmv";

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

function getDefaultApp(): App {
  if (getApps().length > 0) {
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
