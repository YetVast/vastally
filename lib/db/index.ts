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

export function getProfileStore(): IProfileStore {
  if (currentStore) {
    return currentStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentStore = new FirestoreProfileStore();
      return currentStore;
    } catch (err) {
      console.warn("Failed to initialize FirestoreProfileStore, falling back to in-memory store:", err);
    }
  }

  currentStore = new InMemoryProfileStore();
  return currentStore;
}

export function setProfileStoreForTesting(store: IProfileStore | null) {
  currentStore = store;
}

export function getSubmissionStore(): ISubmissionStore {
  if (currentSubmissionStore) {
    return currentSubmissionStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentSubmissionStore = new FirestoreSubmissionStore();
      return currentSubmissionStore;
    } catch (err) {
      console.warn("Failed to initialize FirestoreSubmissionStore, falling back to in-memory store:", err);
    }
  }

  currentSubmissionStore = new InMemorySubmissionStore();
  return currentSubmissionStore;
}

export function setSubmissionStoreForTesting(store: ISubmissionStore | null) {
  currentSubmissionStore = store;
}

export function getNotificationStore(): INotificationStore {
  if (currentNotificationStore) {
    return currentNotificationStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentNotificationStore = new FirestoreNotificationStore();
      return currentNotificationStore;
    } catch (err) {
      console.warn("Failed to initialize FirestoreNotificationStore, falling back to in-memory store:", err);
    }
  }

  currentNotificationStore = new InMemoryNotificationStore();
  return currentNotificationStore;
}

export function setNotificationStoreForTesting(store: INotificationStore | null) {
  currentNotificationStore = store;
}

export function getSeekerSubmissionStore(): ISeekerSubmissionStore {
  if (currentSeekerSubmissionStore) {
    return currentSeekerSubmissionStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentSeekerSubmissionStore = new FirestoreSeekerSubmissionStore();
      return currentSeekerSubmissionStore;
    } catch (err) {
      console.warn("Failed to initialize FirestoreSeekerSubmissionStore, falling back to in-memory:", err);
    }
  }

  currentSeekerSubmissionStore = new InMemorySeekerSubmissionStore();
  return currentSeekerSubmissionStore;
}

export function setSeekerSubmissionStoreForTesting(store: ISeekerSubmissionStore | null) {
  currentSeekerSubmissionStore = store;
}

export function getConfigStore(): IConfigStore {
  if (currentConfigStore) {
    return currentConfigStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentConfigStore = new FirestoreConfigStore();
      return currentConfigStore;
    } catch (err) {
      console.warn("Failed to initialize FirestoreConfigStore, falling back to in-memory:", err);
    }
  }

  currentConfigStore = new InMemoryConfigStore();
  return currentConfigStore;
}

export function setConfigStoreForTesting(store: IConfigStore | null) {
  currentConfigStore = store;
}

export function getGitHubConnectionStore(): IGitHubConnectionStore {
  if (currentGitHubConnectionStore) {
    return currentGitHubConnectionStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentGitHubConnectionStore = new FirestoreGitHubConnectionStore();
      return currentGitHubConnectionStore;
    } catch (err) {
      console.warn(
        "Failed to initialize FirestoreGitHubConnectionStore, falling back to in-memory:",
        err
      );
    }
  }

  currentGitHubConnectionStore = new InMemoryGitHubConnectionStore();
  return currentGitHubConnectionStore;
}

export function setGitHubConnectionStoreForTesting(store: IGitHubConnectionStore | null) {
  currentGitHubConnectionStore = store;
}

export function getSeekerStore(): ISeekerStore {
  if (currentSeekerStore) {
    return currentSeekerStore;
  }

  if (hasFirebase() && process.env.NODE_ENV === "production") {
    try {
      currentSeekerStore = new FirestoreSeekerStore();
      return currentSeekerStore;
    } catch (err) {
      console.warn(
        "Failed to initialize FirestoreSeekerStore, falling back to in-memory:",
        err
      );
    }
  }

  currentSeekerStore = new InMemorySeekerStore();
  return currentSeekerStore;
}

export function setSeekerStoreForTesting(store: ISeekerStore | null) {
  currentSeekerStore = store;
}
