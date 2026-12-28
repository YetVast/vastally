import { inspectTestDataEnvironment } from "@/lib/test-data/environment";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { AllianceStore } from "./alliance-store";
import { ConfigStore } from "./config-store";
import {
  databaseUnavailable,
  FirestoreDocumentDatabase,
  MemoryDocumentDatabase,
  type DocumentDatabase,
} from "./document-db";
import { getVmvFirestore, hasVmvFirebaseConfig } from "./firebase-registry";
import { LocalFileDocumentDatabase } from "./local-file-db";
import { ProfileStore } from "./profile-store";
import { VmvSeekerStore } from "./registration-store";
import { SeekerStore } from "./seeker-store";
import { ShareTokenStore } from "./share-token-store";
import { VmvControlPlaneStore } from "./unit-store";

/** What identifies a bureau's own data. */
export interface UnitDataScope {
  unitId: string;
  slug?: string;
  isLegacyDefaultUnit?: boolean;
}

/** The stores that hold one bureau's data, separate from every other bureau's. */
export interface UnitDataPlane {
  unitId: string;
  profiles: ProfileStore;
  seekers: SeekerStore;
  alliances: AllianceStore;
  shareTokens: ShareTokenStore;
  config: ConfigStore;
}

let database: DocumentDatabase | null = null;
let controlPlaneStore: VmvControlPlaneStore | null = null;
let seekerStore: VmvSeekerStore | null = null;
const unitDataPlanes = new Map<string, UnitDataPlane>();

/**
 * Production always uses Firestore and refuses to work without it: falling back to memory would
 * accept registrations and lose them minutes later.
 */
function openDatabase(): DocumentDatabase {
  if (process.env.NODE_ENV === "production") {
    if (!hasVmvFirebaseConfig()) {
      throw databaseUnavailable("Production needs the VMV_FIREBASE_* settings.");
    }
    return new FirestoreDocumentDatabase(getVmvFirestore);
  }
  const environment = inspectTestDataEnvironment();
  switch (environment.dbKind) {
    case "firestore-emulator":
    case "firestore-test-project":
      return new FirestoreDocumentDatabase(getVmvFirestore);
    case "local-test-db":
      return new LocalFileDocumentDatabase();
    case "memory":
      return new MemoryDocumentDatabase();
    case "production-blocked":
      console.warn(`Using a temporary in-memory database. ${environment.reason}`);
      return new MemoryDocumentDatabase();
  }
}

export function getDatabase(): DocumentDatabase {
  return (database ??= openDatabase());
}

/**
 * Whether bureaus and registrations can be read at all. Signing in checks this first, so that a
 * missing database never locks anybody out of their account.
 */
export function isVmvControlPlanePersistenceConfigured(): boolean {
  return Boolean(
    controlPlaneStore || process.env.NODE_ENV !== "production" || hasVmvFirebaseConfig()
  );
}

export function getVmvControlPlaneStore(): VmvControlPlaneStore {
  return (controlPlaneStore ??= new VmvControlPlaneStore(getDatabase()));
}

export function getVmvSeekerStore(): VmvSeekerStore {
  return (seekerStore ??= new VmvSeekerStore(getDatabase()));
}

export function createUnitDataPlane(db: DocumentDatabase, scope: UnitDataScope): UnitDataPlane {
  // The first bureau existed before there were several, so its data is not in a folder of its own.
  const isFirstBureau = scope.unitId === DEFAULT_LEGACY_UNIT_ID || scope.isLegacyDefaultUnit;
  const prefix = isFirstBureau ? "" : `units/${scope.unitId}/`;
  return {
    unitId: scope.unitId,
    profiles: new ProfileStore(db, prefix),
    seekers: new SeekerStore(db, prefix),
    alliances: new AllianceStore(db, prefix),
    shareTokens: new ShareTokenStore(db, prefix),
    config: new ConfigStore(db, prefix),
  };
}

export function getUnitDataPlane(
  unit: UnitDataScope | null | undefined = { unitId: DEFAULT_LEGACY_UNIT_ID }
): UnitDataPlane {
  const scope = unit ?? { unitId: DEFAULT_LEGACY_UNIT_ID };
  let plane = unitDataPlanes.get(scope.unitId);
  if (!plane) {
    plane = createUnitDataPlane(getDatabase(), scope);
    unitDataPlanes.set(scope.unitId, plane);
  }
  return plane;
}

export function setVmvControlPlaneStoreForTesting(store: VmvControlPlaneStore | null): void {
  controlPlaneStore = store;
}

export function setVmvSeekerStoreForTesting(store: VmvSeekerStore | null): void {
  seekerStore = store;
}

export function resetAllStoresForTesting(): void {
  database = null;
  controlPlaneStore = null;
  seekerStore = null;
  unitDataPlanes.clear();
}
