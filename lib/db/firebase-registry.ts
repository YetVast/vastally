import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { databaseUnavailable } from "./document-db";

export const VMV_FIREBASE_APP_NAME = "vmv-control-plane";

function readSettings() {
  const read = (name: string) => process.env[name]?.trim() ?? "";
  return {
    projectId: read("VMV_FIREBASE_PROJECT_ID"),
    clientEmail: read("VMV_FIREBASE_CLIENT_EMAIL"),
    // Hosting dashboards store the key on one line, sometimes with quotes around it.
    privateKey: read("VMV_FIREBASE_PRIVATE_KEY")
      .replace(/^(["'])([\s\S]*)\1$/, "$2")
      .replace(/\\n/g, "\n"),
    databaseId: read("VMV_FIREBASE_DATABASE_ID"),
    storageBucket: read("VMV_FIREBASE_STORAGE_BUCKET") || read("FIREBASE_STORAGE_BUCKET"),
    credentialsFile: read("GOOGLE_APPLICATION_CREDENTIALS"),
    emulatorHost: read("FIRESTORE_EMULATOR_HOST"),
  };
}

/**
 * Whether VMV's own Firebase project is configured. Only `VMV_FIREBASE_*` settings count: the
 * general `FIREBASE_*` ones may belong to another application on the same host.
 */
export function hasVmvFirebaseConfig(): boolean {
  const { projectId, clientEmail, privateKey, credentialsFile } = readSettings();
  return Boolean(projectId && ((clientEmail && privateKey) || credentialsFile));
}

/** The one Firebase connection of this app, opened on first use and then reused. */
export function getVmvFirebaseApp(): App {
  const existing = getApps().find((app) => app.name === VMV_FIREBASE_APP_NAME);
  if (existing) return existing;

  const { projectId, clientEmail, privateKey, storageBucket, emulatorHost } = readSettings();
  const bucket = storageBucket ? { storageBucket } : {};
  if (!hasVmvFirebaseConfig()) {
    if (emulatorHost && process.env.NODE_ENV !== "production") {
      const demoProject = projectId || "demo-vastalliance-test";
      return initializeApp({ projectId: demoProject, ...bucket }, VMV_FIREBASE_APP_NAME);
    }
    throw databaseUnavailable(
      "VMV Firestore is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL and VMV_FIREBASE_PRIVATE_KEY (or VMV_FIREBASE_PROJECT_ID with GOOGLE_APPLICATION_CREDENTIALS)."
    );
  }
  try {
    const credential =
      clientEmail && privateKey
        ? cert({ projectId, clientEmail, privateKey })
        : applicationDefault();
    return initializeApp({ projectId, credential, ...bucket }, VMV_FIREBASE_APP_NAME);
  } catch (error) {
    throw databaseUnavailable(`VMV Firebase could not start: ${String(error)}`);
  }
}

export function getVmvFirestore(): Firestore {
  const { databaseId } = readSettings();
  const app = getVmvFirebaseApp();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}

export function hasVmvStorageBucket(): boolean {
  return Boolean(readSettings().storageBucket);
}

export function getVmvStorageBucket() {
  return getStorage(getVmvFirebaseApp()).bucket();
}
