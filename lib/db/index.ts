import { FirestoreProfileStore } from "./firestore-store";
import { InMemoryProfileStore } from "./in-memory-store";
import { IProfileStore } from "./types";
import { ISubmissionStore } from "./submission-types";
import { InMemorySubmissionStore } from "./in-memory-submission-store";
import { FirestoreSubmissionStore } from "./firestore-submission-store";
import { INotificationStore } from "./notification-types";
import { InMemoryNotificationStore } from "./in-memory-notification-store";
import { FirestoreNotificationStore } from "./firestore-notification-store";
import { ISeekerSubmissionStore } from "./seeker-submission-types";
import { InMemorySeekerSubmissionStore } from "./in-memory-seeker-submission-store";
import { FirestoreSeekerSubmissionStore } from "./firestore-seeker-submission-store";
import { IConfigStore } from "./config-types";
import { InMemoryConfigStore } from "./in-memory-config-store";
import { FirestoreConfigStore } from "./firestore-config-store";
import { IGitHubConnectionStore } from "./github-connection-types";
import { InMemoryGitHubConnectionStore } from "./in-memory-github-connection-store";
import { FirestoreGitHubConnectionStore } from "./firestore-github-connection-store";
import { ISeekerStore } from "./seeker-types";
import { InMemorySeekerStore } from "./in-memory-seeker-store";
import { FirestoreSeekerStore } from "./firestore-seeker-store";
import { IVmvControlPlaneStore } from "./vmv-types";
import { InMemoryVmvControlPlaneStore } from "./in-memory-vmv-store";
import { FirestoreVmvControlPlaneStore } from "./firestore-vmv-store";
import { IVmvSeekerStore } from "./vmv-seeker-types";
import { InMemoryVmvSeekerStore } from "./in-memory-vmv-seeker-store";
import { FirestoreVmvSeekerStore } from "./firestore-vmv-seeker-store";
import { IAllianceStore } from "./alliance-types";
import { InMemoryAllianceStore } from "./in-memory-alliance-store";
import { FirestoreAllianceStore } from "./firestore-alliance-store";
import { IProfileShareTokenStore } from "./profile-share-token-types";
import { InMemoryProfileShareTokenStore } from "./in-memory-profile-share-token-store";
import { FirestoreProfileShareTokenStore } from "./firestore-profile-share-token-store";
import {
  hasVmvFirebaseConfig,
  resolveUnitFirestoreBinding,
} from "./firebase-registry";
import {
  LocalFileAllianceStore,
  LocalFileConfigStore,
  LocalFileGitHubConnectionStore,
  LocalFileNotificationStore,
  LocalFileProfileShareTokenStore,
  LocalFileProfileStore,
  LocalFileSeekerStore,
  LocalFileSeekerSubmissionStore,
  LocalFileSubmissionStore,
  LocalFileVmvControlPlaneStore,
  LocalFileVmvSeekerStore,
} from "./local-file-db";
import { inspectTestDataEnvironment } from "@/lib/test-data/environment";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import type { UnitDataStoreConfig, UnitRecord } from "@/types/vmv";

export interface UnitDataPlane {
  unitId: string;
  profiles: IProfileStore;
  seekers: ISeekerStore;
  alliances: IAllianceStore;
  shareTokens: IProfileShareTokenStore;
  submissions: ISubmissionStore;
  seekerSubmissions: ISeekerSubmissionStore;
  notifications: INotificationStore;
  config: IConfigStore;
  githubConnection: IGitHubConnectionStore;
}

export interface UnitDataScope {
  unitId: string;
  isLegacyDefaultUnit?: boolean;
  dataStoreConfig?: UnitDataStoreConfig;
}

let currentStore: IProfileStore | null = null;
let currentSubmissionStore: ISubmissionStore | null = null;
let currentNotificationStore: INotificationStore | null = null;
let currentSeekerSubmissionStore: ISeekerSubmissionStore | null = null;
let currentConfigStore: IConfigStore | null = null;
let currentGitHubConnectionStore: IGitHubConnectionStore | null = null;
let currentSeekerStore: ISeekerStore | null = null;
let currentAllianceStore: IAllianceStore | null = null;
let currentProfileShareTokenStore: IProfileShareTokenStore | null = null;
let currentVmvControlPlaneStore: IVmvControlPlaneStore | null = null;
let currentVmvSeekerStore: IVmvSeekerStore | null = null;

const unitDataPlanes = new Map<string, { fingerprint: string; plane: UnitDataPlane }>();

function hasFirebase(): boolean {
  const hasServiceAccount =
    Boolean(process.env.FIREBASE_PROJECT_ID?.trim()) &&
    Boolean(process.env.FIREBASE_CLIENT_EMAIL?.trim()) &&
    Boolean(process.env.FIREBASE_PRIVATE_KEY?.trim());
  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
  return hasServiceAccount || hasAdc;
}

/**
 * Checks whether any production Firestore configuration is available for per-unit
 * data-plane stores (preferring VMV's dedicated `VMV_FIREBASE_*` credentials, or
 * falling back to legacy `FIREBASE_*` credentials).
 */
export function hasUnitDataPlaneFirebaseConfig(): boolean {
  return hasVmvFirebaseConfig() || hasFirebase();
}

function createProductionPersistenceError(message: string, cause?: unknown): Error {
  const err = new Error(message, cause !== undefined ? { cause } : undefined) as Error & {
    status?: number;
    code?: string;
  };
  err.status = 503;
  err.code = "FIRESTORE_UNAVAILABLE";
  return err;
}

type ResolvedBackend = "firestore" | "local-test-db" | "memory";

function resolveBackend(): ResolvedBackend {
  if (process.env.NODE_ENV === "production") {
    if (!hasUnitDataPlaneFirebaseConfig()) {
      throw createProductionPersistenceError(
        "Production VMV Firestore persistence is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY (or VMV_FIREBASE_PROJECT_ID with GOOGLE_APPLICATION_CREDENTIALS)."
      );
    }
    return "firestore";
  }

  const envStatus = inspectTestDataEnvironment();
  if (
    envStatus.allowed &&
    (envStatus.dbKind === "firestore-emulator" || envStatus.dbKind === "firestore-test-project")
  ) {
    return "firestore";
  }

  if (envStatus.allowed && envStatus.dbKind === "local-test-db") {
    return "local-test-db";
  }

  return "memory";
}

function createStore<T>(
  name: string,
  createFirestore: () => T,
  createLocalFile: () => T,
  createMemory: () => T
): T {
  const backend = resolveBackend();
  if (backend === "firestore") {
    try {
      return createFirestore();
    } catch (err) {
      if (process.env.NODE_ENV === "production") {
        throw createProductionPersistenceError(
          `Failed to initialize production Firestore ${name}: ${
            err instanceof Error ? err.message : String(err)
          }`,
          err
        );
      }
      console.warn(`Failed to initialize Firestore${name}, falling back to in-memory store:`, err);
    }
  } else if (backend === "local-test-db") {
    return createLocalFile();
  }
  return createMemory();
}

/**
 * Returns whether the VMV control-plane persistence backend is available without
 * triggering Firebase initialization or throwing. Used strictly by auth/session
 * paths so Yet Vast Auth login never depends on VMV's own Firestore configuration.
 *
 * Production unit persistence (`getVmvControlPlaneStore()`) still fails closed
 * with 503 FIRESTORE_UNAVAILABLE when Firebase credentials are absent.
 */
export function isVmvControlPlanePersistenceConfigured(): boolean {
  if (currentVmvControlPlaneStore) {
    return true;
  }
  if (process.env.NODE_ENV === "production") {
    return hasVmvFirebaseConfig();
  }
  return true;
}

export function getVmvControlPlaneStore(): IVmvControlPlaneStore {
  if (!currentVmvControlPlaneStore) {
    // Production control plane MUST use authoritative VMV Firestore persistence — never silently
    // fall back to ephemeral per-instance memory on serverless deployments, and never read
    // generic FIREBASE_* variables belonging to other applications.
    if (process.env.NODE_ENV === "production") {
      if (!hasVmvFirebaseConfig()) {
        throw createProductionPersistenceError(
          "Production VMV Firestore persistence is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY (or VMV_FIREBASE_PROJECT_ID with GOOGLE_APPLICATION_CREDENTIALS)."
        );
      }
      try {
        currentVmvControlPlaneStore = new FirestoreVmvControlPlaneStore();
      } catch (err) {
        throw createProductionPersistenceError(
          `Failed to initialize production VMV Firestore control plane: ${
            err instanceof Error ? err.message : String(err)
          }`,
          err
        );
      }
      return currentVmvControlPlaneStore;
    }

    currentVmvControlPlaneStore = createStore<IVmvControlPlaneStore>(
      "VmvControlPlaneStore",
      () => new FirestoreVmvControlPlaneStore(),
      () => new LocalFileVmvControlPlaneStore(),
      () => new InMemoryVmvControlPlaneStore()
    );
  }
  return currentVmvControlPlaneStore;
}

export function setVmvControlPlaneStoreForTesting(store: IVmvControlPlaneStore | null) {
  currentVmvControlPlaneStore = store;
}

/**
 * Dedicated VMV Seeker registration store (`vmv_seekers`).
 * Reuses VMV's isolated `vmv-control-plane` Firebase Admin app in production and
 * fails closed with 503 FIRESTORE_UNAVAILABLE when VMV_FIREBASE_* is not configured.
 */
export function isVmvSeekerPersistenceConfigured(): boolean {
  if (currentVmvSeekerStore) {
    return true;
  }
  if (process.env.NODE_ENV === "production") {
    return hasVmvFirebaseConfig();
  }
  return true;
}

export function getVmvSeekerStore(): IVmvSeekerStore {
  if (!currentVmvSeekerStore) {
    if (process.env.NODE_ENV === "production") {
      if (!hasVmvFirebaseConfig()) {
        throw createProductionPersistenceError(
          "Production VMV Seeker Firestore persistence is not configured. Set VMV_FIREBASE_PROJECT_ID, VMV_FIREBASE_CLIENT_EMAIL, and VMV_FIREBASE_PRIVATE_KEY (or VMV_FIREBASE_PROJECT_ID with GOOGLE_APPLICATION_CREDENTIALS)."
        );
      }
      try {
        currentVmvSeekerStore = new FirestoreVmvSeekerStore();
      } catch (err) {
        throw createProductionPersistenceError(
          `Failed to initialize production VMV Seeker Firestore store: ${
            err instanceof Error ? err.message : String(err)
          }`,
          err
        );
      }
      return currentVmvSeekerStore;
    }

    currentVmvSeekerStore = createStore<IVmvSeekerStore>(
      "VmvSeekerStore",
      () => new FirestoreVmvSeekerStore(),
      () => new LocalFileVmvSeekerStore(),
      () => new InMemoryVmvSeekerStore()
    );
  }
  return currentVmvSeekerStore;
}

export function setVmvSeekerStoreForTesting(store: IVmvSeekerStore | null) {
  currentVmvSeekerStore = store;
}

export function getProfileStore(): IProfileStore {
  if (!currentStore) {
    currentStore = createStore<IProfileStore>(
      "ProfileStore",
      () => new FirestoreProfileStore(),
      () => new LocalFileProfileStore(),
      () => new InMemoryProfileStore()
    );
  }
  return currentStore;
}

export function setProfileStoreForTesting(store: IProfileStore | null) {
  currentStore = store;
}

export function getSubmissionStore(): ISubmissionStore {
  if (!currentSubmissionStore) {
    currentSubmissionStore = createStore<ISubmissionStore>(
      "SubmissionStore",
      () => new FirestoreSubmissionStore(),
      () => new LocalFileSubmissionStore(),
      () => new InMemorySubmissionStore()
    );
  }
  return currentSubmissionStore;
}

export function setSubmissionStoreForTesting(store: ISubmissionStore | null) {
  currentSubmissionStore = store;
}

export function getNotificationStore(): INotificationStore {
  if (!currentNotificationStore) {
    currentNotificationStore = createStore<INotificationStore>(
      "NotificationStore",
      () => new FirestoreNotificationStore(),
      () => new LocalFileNotificationStore(),
      () => new InMemoryNotificationStore()
    );
  }
  return currentNotificationStore;
}

export function setNotificationStoreForTesting(store: INotificationStore | null) {
  currentNotificationStore = store;
}

export function getSeekerSubmissionStore(): ISeekerSubmissionStore {
  if (!currentSeekerSubmissionStore) {
    currentSeekerSubmissionStore = createStore<ISeekerSubmissionStore>(
      "SeekerSubmissionStore",
      () => new FirestoreSeekerSubmissionStore(),
      () => new LocalFileSeekerSubmissionStore(),
      () => new InMemorySeekerSubmissionStore()
    );
  }
  return currentSeekerSubmissionStore;
}

export function setSeekerSubmissionStoreForTesting(store: ISeekerSubmissionStore | null) {
  currentSeekerSubmissionStore = store;
}

export function getConfigStore(): IConfigStore {
  if (!currentConfigStore) {
    currentConfigStore = createStore<IConfigStore>(
      "ConfigStore",
      () => new FirestoreConfigStore(),
      () => new LocalFileConfigStore(),
      () => new InMemoryConfigStore()
    );
  }
  return currentConfigStore;
}

export function setConfigStoreForTesting(store: IConfigStore | null) {
  currentConfigStore = store;
}

export function getGitHubConnectionStore(): IGitHubConnectionStore {
  if (!currentGitHubConnectionStore) {
    currentGitHubConnectionStore = createStore<IGitHubConnectionStore>(
      "GitHubConnectionStore",
      () => new FirestoreGitHubConnectionStore(),
      () => new LocalFileGitHubConnectionStore(),
      () => new InMemoryGitHubConnectionStore()
    );
  }
  return currentGitHubConnectionStore;
}

export function setGitHubConnectionStoreForTesting(store: IGitHubConnectionStore | null) {
  currentGitHubConnectionStore = store;
}

export function getSeekerStore(): ISeekerStore {
  if (!currentSeekerStore) {
    currentSeekerStore = createStore<ISeekerStore>(
      "SeekerStore",
      () => new FirestoreSeekerStore(),
      () => new LocalFileSeekerStore(),
      () => new InMemorySeekerStore()
    );
  }
  return currentSeekerStore;
}

export function setSeekerStoreForTesting(store: ISeekerStore | null) {
  currentSeekerStore = store;
}

export function getAllianceStore(): IAllianceStore {
  if (!currentAllianceStore) {
    currentAllianceStore = createStore<IAllianceStore>(
      "AllianceStore",
      () => new FirestoreAllianceStore(),
      () => new LocalFileAllianceStore(),
      () => new InMemoryAllianceStore()
    );
  }
  return currentAllianceStore;
}

export function setAllianceStoreForTesting(store: IAllianceStore | null) {
  currentAllianceStore = store;
}

export function getProfileShareTokenStore(): IProfileShareTokenStore {
  if (!currentProfileShareTokenStore) {
    currentProfileShareTokenStore = createStore<IProfileShareTokenStore>(
      "ProfileShareTokenStore",
      () => new FirestoreProfileShareTokenStore(),
      () => new LocalFileProfileShareTokenStore(),
      () => new InMemoryProfileShareTokenStore()
    );
  }
  return currentProfileShareTokenStore;
}

export function setProfileShareTokenStoreForTesting(store: IProfileShareTokenStore | null) {
  currentProfileShareTokenStore = store;
}

function buildUnitDataPlane(scope: UnitDataScope): UnitDataPlane {
  const firestoreScope = () =>
    resolveUnitFirestoreBinding({
      unitId: scope.unitId,
      isLegacyDefaultUnit: scope.isLegacyDefaultUnit,
      dataStoreConfig: scope.dataStoreConfig,
    });

  return {
    unitId: scope.unitId,
    profiles: createStore<IProfileStore>(
      `ProfileStore(${scope.unitId})`,
      () => new FirestoreProfileStore(firestoreScope()),
      () => new LocalFileProfileStore(undefined, scope.unitId),
      () => new InMemoryProfileStore()
    ),
    seekers: createStore<ISeekerStore>(
      `SeekerStore(${scope.unitId})`,
      () => new FirestoreSeekerStore(firestoreScope()),
      () => new LocalFileSeekerStore(undefined, scope.unitId),
      () => new InMemorySeekerStore()
    ),
    alliances: createStore<IAllianceStore>(
      `AllianceStore(${scope.unitId})`,
      () => new FirestoreAllianceStore(firestoreScope()),
      () => new LocalFileAllianceStore(undefined, scope.unitId),
      () => new InMemoryAllianceStore()
    ),
    shareTokens: createStore<IProfileShareTokenStore>(
      `ProfileShareTokenStore(${scope.unitId})`,
      () => new FirestoreProfileShareTokenStore(firestoreScope()),
      () => new LocalFileProfileShareTokenStore(undefined, scope.unitId),
      () => new InMemoryProfileShareTokenStore()
    ),
    submissions: createStore<ISubmissionStore>(
      `SubmissionStore(${scope.unitId})`,
      () => new FirestoreSubmissionStore(firestoreScope()),
      () => new LocalFileSubmissionStore(undefined, scope.unitId),
      () => new InMemorySubmissionStore()
    ),
    seekerSubmissions: createStore<ISeekerSubmissionStore>(
      `SeekerSubmissionStore(${scope.unitId})`,
      () => new FirestoreSeekerSubmissionStore(firestoreScope()),
      () => new LocalFileSeekerSubmissionStore(undefined, scope.unitId),
      () => new InMemorySeekerSubmissionStore()
    ),
    notifications: createStore<INotificationStore>(
      `NotificationStore(${scope.unitId})`,
      () => new FirestoreNotificationStore(firestoreScope()),
      () => new LocalFileNotificationStore(undefined, scope.unitId),
      () => new InMemoryNotificationStore()
    ),
    config: createStore<IConfigStore>(
      `ConfigStore(${scope.unitId})`,
      () => new FirestoreConfigStore(firestoreScope()),
      () => new LocalFileConfigStore(undefined, scope.unitId),
      () => new InMemoryConfigStore()
    ),
    githubConnection: createStore<IGitHubConnectionStore>(
      `GitHubConnectionStore(${scope.unitId})`,
      () => new FirestoreGitHubConnectionStore(firestoreScope()),
      () => new LocalFileGitHubConnectionStore(undefined, scope.unitId),
      () => new InMemoryGitHubConnectionStore()
    ),
  };
}

/**
 * Resolves the strictly isolated Data Plane stores for a validated Unit context.
 * For the backward-compatible legacy default unit (`vastalliance`), delegates to the
 * top-level singleton getters so existing VastAlly data and unit tests work identically.
 * For every other unit, resolves isolated per-unit stores (dedicated Firebase project/DB,
 * `units/{unitId}/...` Firestore subcollections, or isolated local/in-memory unit partition).
 */
export function getUnitDataPlane(
  unitOrScope?: Pick<UnitRecord, "unitId" | "isLegacyDefaultUnit" | "dataStoreConfig"> | UnitDataScope | null
): UnitDataPlane {
  if (
    !unitOrScope ||
    unitOrScope.unitId === DEFAULT_LEGACY_UNIT_ID ||
    unitOrScope.isLegacyDefaultUnit
  ) {
    return {
      unitId: unitOrScope?.unitId || DEFAULT_LEGACY_UNIT_ID,
      profiles: getProfileStore(),
      seekers: getSeekerStore(),
      alliances: getAllianceStore(),
      shareTokens: getProfileShareTokenStore(),
      submissions: getSubmissionStore(),
      seekerSubmissions: getSeekerSubmissionStore(),
      notifications: getNotificationStore(),
      config: getConfigStore(),
      githubConnection: getGitHubConnectionStore(),
    };
  }

  const fingerprint = `${resolveBackend()}:${hasVmvFirebaseConfig() ? "vmv" : "def"}:${JSON.stringify(unitOrScope.dataStoreConfig ?? {})}`;
  const cached = unitDataPlanes.get(unitOrScope.unitId);
  if (cached && cached.fingerprint === fingerprint) {
    return cached.plane;
  }

  const plane = buildUnitDataPlane(unitOrScope);
  unitDataPlanes.set(unitOrScope.unitId, { fingerprint, plane });
  return plane;
}

export function setUnitDataPlaneForTesting(unitId: string, plane: UnitDataPlane | null) {
  if (!plane) {
    unitDataPlanes.delete(unitId);
    return;
  }
  unitDataPlanes.set(unitId, { fingerprint: "test-override", plane });
}

export function resetAllStoresForTesting() {
  currentStore = null;
  currentSubmissionStore = null;
  currentNotificationStore = null;
  currentSeekerSubmissionStore = null;
  currentConfigStore = null;
  currentGitHubConnectionStore = null;
  currentSeekerStore = null;
  currentAllianceStore = null;
  currentProfileShareTokenStore = null;
  currentVmvControlPlaneStore = null;
  currentVmvSeekerStore = null;
  unitDataPlanes.clear();
}
