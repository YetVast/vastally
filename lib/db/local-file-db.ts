import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { AdminNotification, UserNotification } from "@/types/notification";
import { AdminStats, ProfileListQuery, ProfileListResult, ProfileRecord, PublicProfileListResult } from "@/types/profile";
import {
  GitHubConnectionRecord,
  SeekerRecord,
  SeekerSubmissionRecord,
  SeekerSubmissionStatus,
  VastAllianceConfig,
} from "@/types/seeker";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { resolveConfiguredTestDbPath, TestDataEnvironmentError } from "@/lib/test-data/environment";
import { IProfileStore } from "./types";
import { CreateSeekerAtomicResult, ISeekerStore } from "./seeker-types";
import { ISubmissionStore } from "./submission-types";
import { ISeekerSubmissionStore } from "./seeker-submission-types";
import { INotificationStore } from "./notification-types";
import { IConfigStore } from "./config-types";
import { IGitHubConnectionStore } from "./github-connection-types";
import { InMemoryProfileStore } from "./in-memory-store";
import { InMemorySeekerStore } from "./in-memory-seeker-store";
import { InMemorySubmissionStore } from "./in-memory-submission-store";
import { InMemorySeekerSubmissionStore } from "./in-memory-seeker-submission-store";
import { InMemoryNotificationStore } from "./in-memory-notification-store";
import { InMemoryConfigStore } from "./in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "./in-memory-github-connection-store";

export interface LocalTestDatabaseSnapshot {
  schemaVersion: 1;
  databaseKind: "vastally-isolated-test-db";
  updatedAt: string;
  profiles: Record<string, ProfileRecord>;
  seekers: Record<string, SeekerRecord>;
  seekerNameIndex: Record<string, string>;
  documentSubmissions: Record<string, DocumentSubmissionRecord>;
  seekerSubmissions: Record<string, SeekerSubmissionRecord>;
  adminNotifications: Record<string, AdminNotification>;
  userNotifications: Record<string, UserNotification>;
  config: VastAllianceConfig | null;
  githubConnection: GitHubConnectionRecord | null;
}

function createEmptySnapshot(): LocalTestDatabaseSnapshot {
  return {
    schemaVersion: 1,
    databaseKind: "vastally-isolated-test-db",
    updatedAt: new Date().toISOString(),
    profiles: {},
    seekers: {},
    seekerNameIndex: {},
    documentSubmissions: {},
    seekerSubmissions: {},
    adminNotifications: {},
    userNotifications: {},
    config: null,
    githubConnection: null,
  };
}

function normalizeSnapshot(raw: unknown): LocalTestDatabaseSnapshot {
  if (!raw || typeof raw !== "object") {
    throw new TestDataEnvironmentError("Invalid isolated test database file format.", 500);
  }
  const obj = raw as Partial<LocalTestDatabaseSnapshot>;
  if (obj.databaseKind !== "vastally-isolated-test-db" || obj.schemaVersion !== 1) {
    throw new TestDataEnvironmentError(
      "Refusing to operate on database file: missing vastally-isolated-test-db header.",
      500
    );
  }

  return {
    schemaVersion: 1,
    databaseKind: "vastally-isolated-test-db",
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    profiles: obj.profiles ?? {},
    seekers: obj.seekers ?? {},
    seekerNameIndex: obj.seekerNameIndex ?? {},
    documentSubmissions: obj.documentSubmissions ?? {},
    seekerSubmissions: obj.seekerSubmissions ?? {},
    adminNotifications: obj.adminNotifications ?? {},
    userNotifications: obj.userNotifications ?? {},
    config: obj.config ?? null,
    githubConnection: obj.githubConnection ?? null,
  };
}

async function atomicWriteJson(filePath: string, payload: LocalTestDatabaseSnapshot): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(payload, null, 2), "utf-8");

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await fs.rename(tempPath, filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if ((code === "EPERM" || code === "EBUSY") && attempt < 4) {
        await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
        continue;
      }
      await fs.unlink(tempPath).catch(() => {});
      throw err;
    }
  }
}

export class LocalTestDatabaseFile {
  private mutexChain: Promise<void> = Promise.resolve();

  constructor(private readonly explicitPath?: string) {}

  getFilePath(): string {
    return this.explicitPath || resolveConfiguredTestDbPath();
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async readSnapshotInternal(): Promise<LocalTestDatabaseSnapshot> {
    const filePath = this.getFilePath();
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      return normalizeSnapshot(JSON.parse(raw));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return createEmptySnapshot();
      }
      throw err;
    }
  }

  async initialize(): Promise<{ filePath: string; created: boolean }> {
    return this.runSerialized(async () => {
      const filePath = this.getFilePath();
      try {
        const raw = await fs.readFile(filePath, "utf-8");
        normalizeSnapshot(JSON.parse(raw));
        return { filePath, created: false };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          throw err;
        }
        await atomicWriteJson(filePath, createEmptySnapshot());
        return { filePath, created: true };
      }
    });
  }

  async read<T>(fn: (snapshot: LocalTestDatabaseSnapshot) => T | Promise<T>): Promise<T> {
    return this.runSerialized(async () => {
      const snapshot = await this.readSnapshotInternal();
      return fn(snapshot);
    });
  }

  async mutate<T>(
    fn: (snapshot: LocalTestDatabaseSnapshot) => T | Promise<T>
  ): Promise<T> {
    return this.runSerialized(async () => {
      const snapshot = await this.readSnapshotInternal();
      const result = await fn(snapshot);
      snapshot.updatedAt = new Date().toISOString();
      await atomicWriteJson(this.getFilePath(), snapshot);
      return result;
    });
  }
}

const defaultLocalTestDbFile = new LocalTestDatabaseFile();

export function getDefaultLocalTestDatabaseFile(): LocalTestDatabaseFile {
  return defaultLocalTestDbFile;
}

export class LocalFileProfileStore implements IProfileStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemoryProfileStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryProfileStore();
      mem.importSnapshot(snap.profiles);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryProfileStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryProfileStore();
      mem.importSnapshot(snap.profiles);
      const res = await fn(mem);
      snap.profiles = mem.exportSnapshot();
      return res;
    });
  }

  saveProfile(profile: ProfileRecord): Promise<void> {
    return this.withMutateStore((s) => s.saveProfile(profile));
  }

  getProfileById(profileId: string): Promise<ProfileRecord | null> {
    return this.withReadStore((s) => s.getProfileById(profileId));
  }

  getActiveProfileByUserId(userId: string): Promise<ProfileRecord | null> {
    return this.withReadStore((s) => s.getActiveProfileByUserId(userId));
  }

  checkProfileIdExists(profileId: string): Promise<boolean> {
    return this.withReadStore((s) => s.checkProfileIdExists(profileId));
  }

  listProfiles(query: ProfileListQuery): Promise<ProfileListResult> {
    return this.withReadStore((s) => s.listProfiles(query));
  }

  listPublicProfiles(query: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PublicProfileListResult> {
    return this.withReadStore((s) => s.listPublicProfiles(query));
  }

  getStats(includeTest?: boolean): Promise<AdminStats> {
    return this.withReadStore((s) => s.getStats(includeTest));
  }

  deleteProfileById(profileId: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteProfileById(profileId));
  }

  deleteTestProfiles(): Promise<void> {
    return this.withMutateStore((s) => s.deleteTestProfiles());
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileSeekerStore implements ISeekerStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemorySeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemorySeekerStore();
      mem.importSnapshot({
        seekers: snap.seekers,
        seekerNameIndex: snap.seekerNameIndex,
      });
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemorySeekerStore();
      mem.importSnapshot({
        seekers: snap.seekers,
        seekerNameIndex: snap.seekerNameIndex,
      });
      const res = await fn(mem);
      const exported = mem.exportSnapshot();
      snap.seekers = exported.seekers;
      snap.seekerNameIndex = exported.seekerNameIndex;
      return res;
    });
  }

  createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    buildRecord: (seekerUniqueId: string) => SeekerRecord;
  }): Promise<CreateSeekerAtomicResult> {
    return this.withMutateStore((s) => s.createSeekerAtomic(params));
  }

  getSeekerById(seekerUniqueId: string): Promise<SeekerRecord | null> {
    return this.withReadStore((s) => s.getSeekerById(seekerUniqueId));
  }

  updateSeeker(seeker: SeekerRecord): Promise<void> {
    return this.withMutateStore((s) => s.updateSeeker(seeker));
  }

  claimOwnerUserId(
    seekerUniqueId: string,
    ownerUserId: string,
    expectedEmail: string
  ): Promise<SeekerRecord | null> {
    return this.withMutateStore((s) => s.claimOwnerUserId(seekerUniqueId, ownerUserId, expectedEmail));
  }

  listSeekers(): Promise<SeekerRecord[]> {
    return this.withReadStore((s) => s.listSeekers());
  }

  listSeekersByOwner(userId: string, email: string | null): Promise<SeekerRecord[]> {
    return this.withReadStore((s) => s.listSeekersByOwner(userId, email));
  }

  deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteSeekerById(seekerUniqueId, nameKeyHash));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileSubmissionStore implements ISubmissionStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemorySubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemorySubmissionStore();
      mem.importSnapshot(snap.documentSubmissions);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemorySubmissionStore();
      mem.importSnapshot(snap.documentSubmissions);
      const res = await fn(mem);
      snap.documentSubmissions = mem.exportSnapshot();
      return res;
    });
  }

  saveSubmission(submission: DocumentSubmissionRecord): Promise<void> {
    return this.withMutateStore((s) => s.saveSubmission(submission));
  }

  getSubmissionById(submissionId: string): Promise<DocumentSubmissionRecord | null> {
    return this.withReadStore((s) => s.getSubmissionById(submissionId));
  }

  listSubmissionsByUserId(userId: string): Promise<DocumentSubmissionRecord[]> {
    return this.withReadStore((s) => s.listSubmissionsByUserId(userId));
  }

  listAllSubmissions(status?: SubmissionStatus): Promise<DocumentSubmissionRecord[]> {
    return this.withReadStore((s) => s.listAllSubmissions(status));
  }

  hasActivePendingSubmission(userId: string): Promise<boolean> {
    return this.withReadStore((s) => s.hasActivePendingSubmission(userId));
  }

  deleteSubmissionById(submissionId: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteSubmissionById(submissionId));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileSeekerSubmissionStore implements ISeekerSubmissionStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemorySeekerSubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemorySeekerSubmissionStore();
      mem.importSnapshot(snap.seekerSubmissions);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySeekerSubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemorySeekerSubmissionStore();
      mem.importSnapshot(snap.seekerSubmissions);
      const res = await fn(mem);
      snap.seekerSubmissions = mem.exportSnapshot();
      return res;
    });
  }

  generateSubmissionId(): string {
    return crypto.randomBytes(10).toString("hex");
  }

  saveSubmission(submission: SeekerSubmissionRecord): Promise<void> {
    return this.withMutateStore((s) => s.saveSubmission(submission));
  }

  getSubmissionById(submissionId: string): Promise<SeekerSubmissionRecord | null> {
    return this.withReadStore((s) => s.getSubmissionById(submissionId));
  }

  getActiveSubmissionByUserId(userId: string): Promise<SeekerSubmissionRecord | null> {
    return this.withReadStore((s) => s.getActiveSubmissionByUserId(userId));
  }

  listAllSubmissions(
    status?: SeekerSubmissionStatus,
    includeTest?: boolean
  ): Promise<SeekerSubmissionRecord[]> {
    return this.withReadStore((s) => s.listAllSubmissions(status, includeTest));
  }

  listSubmissionsByUserId(userId: string): Promise<SeekerSubmissionRecord[]> {
    return this.withReadStore((s) => s.listSubmissionsByUserId(userId));
  }

  hasActivePendingSubmission(userId: string): Promise<boolean> {
    return this.withReadStore((s) => s.hasActivePendingSubmission(userId));
  }

  deleteSubmissionById(submissionId: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteSubmissionById(submissionId));
  }

  deleteTestSubmissions(): Promise<void> {
    return this.withMutateStore((s) => s.deleteTestSubmissions());
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileNotificationStore implements INotificationStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemoryNotificationStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryNotificationStore();
      mem.importSnapshot({
        adminNotifications: snap.adminNotifications,
        userNotifications: snap.userNotifications,
      });
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryNotificationStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryNotificationStore();
      mem.importSnapshot({
        adminNotifications: snap.adminNotifications,
        userNotifications: snap.userNotifications,
      });
      const res = await fn(mem);
      const exported = mem.exportSnapshot();
      snap.adminNotifications = exported.adminNotifications;
      snap.userNotifications = exported.userNotifications;
      return res;
    });
  }

  saveNotification(notification: AdminNotification): Promise<void> {
    return this.withMutateStore((s) => s.saveNotification(notification));
  }

  listNotifications(limit?: number): Promise<AdminNotification[]> {
    return this.withReadStore((s) => s.listNotifications(limit));
  }

  markAsRead(notificationId: string): Promise<void> {
    return this.withMutateStore((s) => s.markAsRead(notificationId));
  }

  hasNotificationForSubmission(submissionId: string): Promise<boolean> {
    return this.withReadStore((s) => s.hasNotificationForSubmission(submissionId));
  }

  deleteAdminNotificationById(notificationId: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteAdminNotificationById(notificationId));
  }

  saveUserNotification(notification: UserNotification): Promise<void> {
    return this.withMutateStore((s) => s.saveUserNotification(notification));
  }

  listUserNotifications(userId: string, limit?: number): Promise<UserNotification[]> {
    return this.withReadStore((s) => s.listUserNotifications(userId, limit));
  }

  markUserNotificationAsRead(userId: string, notificationId: string): Promise<void> {
    return this.withMutateStore((s) => s.markUserNotificationAsRead(userId, notificationId));
  }

  deleteUserNotificationById(notificationId: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteUserNotificationById(notificationId));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileConfigStore implements IConfigStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  getConfig(): Promise<VastAllianceConfig | null> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryConfigStore();
      mem.importSnapshot(snap.config);
      return mem.getConfig();
    });
  }

  saveConfig(config: VastAllianceConfig): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryConfigStore();
      mem.importSnapshot(snap.config);
      await mem.saveConfig(config);
      snap.config = mem.exportSnapshot();
    });
  }
}

export class LocalFileGitHubConnectionStore implements IGitHubConnectionStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  getConnection(): Promise<GitHubConnectionRecord | null> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(snap.githubConnection);
      return mem.getConnection();
    });
  }

  saveConnection(connection: GitHubConnectionRecord): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(snap.githubConnection);
      await mem.saveConnection(connection);
      snap.githubConnection = mem.exportSnapshot();
    });
  }

  deleteConnection(): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(snap.githubConnection);
      await mem.deleteConnection();
      snap.githubConnection = mem.exportSnapshot();
    });
  }
}
