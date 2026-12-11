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
import {
  LocalFileConfigStore,
  LocalFileGitHubConnectionStore,
  LocalFileNotificationStore,
  LocalFileProfileStore,
  LocalFileSeekerStore,
  LocalFileSeekerSubmissionStore,
  LocalFileSubmissionStore,
} from "./local-file-db";
import { inspectTestDataEnvironment } from "@/lib/test-data/environment";

let currentStore: IProfileStore | null = null;
let currentSubmissionStore: ISubmissionStore | null = null;
let currentNotificationStore: INotificationStore | null = null;
let currentSeekerSubmissionStore: ISeekerSubmissionStore | null = null;
let currentConfigStore: IConfigStore | null = null;
let currentGitHubConnectionStore: IGitHubConnectionStore | null = null;
let currentSeekerStore: ISeekerStore | null = null;

function hasFirebase(): boolean {
  return (
    Boolean(process.env.FIREBASE_PROJECT_ID) &&
    (Boolean(process.env.FIREBASE_CLIENT_EMAIL) || Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS))
  );
}

type ResolvedBackend = "firestore" | "local-test-db" | "memory";

function resolveBackend(): ResolvedBackend {
  if (process.env.NODE_ENV === "production") {
    return hasFirebase() ? "firestore" : "memory";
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
      console.warn(`Failed to initialize Firestore${name}, falling back to in-memory store:`, err);
    }
  } else if (backend === "local-test-db") {
    return createLocalFile();
  }
  return createMemory();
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

export function resetAllStoresForTesting() {
  currentStore = null;
  currentSubmissionStore = null;
  currentNotificationStore = null;
  currentSeekerSubmissionStore = null;
  currentConfigStore = null;
  currentGitHubConnectionStore = null;
  currentSeekerStore = null;
}
