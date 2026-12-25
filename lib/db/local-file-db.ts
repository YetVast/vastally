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
  SeekerUploadedFile,
  UnitConfig,
} from "@/types/seeker";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { resolveConfiguredTestDbPath, TestDataEnvironmentError } from "@/lib/test-data/environment";
import { IProfileStore } from "./types";
import {
  CreateSeekerAtomicResult,
  ISeekerStore,
  ReserveUploadSlotsResult,
} from "./seeker-types";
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
import {
  InMemoryVmvControlPlaneStore,
  type VmvControlPlaneSnapshot,
} from "./in-memory-vmv-store";
import {
  InMemoryVmvSeekerStore,
  type VmvSeekersSnapshot,
} from "./in-memory-vmv-seeker-store";
import type { IVmvControlPlaneStore } from "./vmv-types";
import type {
  IVmvSeekerStore,
  VmvSeekerListFilter,
} from "./vmv-seeker-types";
import type {
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import type { AllianceRecord } from "@/types/alliance";
import type { ProfileShareTokenRecord } from "@/types/profile-share";
import type { AllianceMutationOutcome, IAllianceStore } from "./alliance-types";
import type {
  IProfileShareTokenStore,
  ShareTokenMutationOutcome,
} from "./profile-share-token-types";
import { InMemoryAllianceStore } from "./in-memory-alliance-store";
import { InMemoryProfileShareTokenStore } from "./in-memory-profile-share-token-store";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";

export interface UnitLocalPartitionSnapshot {
  profiles: Record<string, ProfileRecord>;
  seekers: Record<string, SeekerRecord>;
  seekerNameIndex: Record<string, string>;
  alliances: Record<string, AllianceRecord>;
  profileShareTokens?: Record<string, ProfileShareTokenRecord>;
  documentSubmissions: Record<string, DocumentSubmissionRecord>;
  seekerSubmissions: Record<string, SeekerSubmissionRecord>;
  adminNotifications: Record<string, AdminNotification>;
  userNotifications: Record<string, UserNotification>;
  config: UnitConfig | null;
  githubConnection: GitHubConnectionRecord | null;
}

export interface LocalTestDatabaseSnapshot extends UnitLocalPartitionSnapshot {
  schemaVersion: 1;
  databaseKind: "vastally-isolated-test-db";
  updatedAt: string;
  vmvControlPlane?: VmvControlPlaneSnapshot;
  vmvSeekers?: VmvSeekersSnapshot;
  unitPartitions?: Record<string, UnitLocalPartitionSnapshot>;
}

function createEmptyUnitPartition(): UnitLocalPartitionSnapshot {
  return {
    profiles: {},
    seekers: {},
    seekerNameIndex: {},
    alliances: {},
    profileShareTokens: {},
    documentSubmissions: {},
    seekerSubmissions: {},
    adminNotifications: {},
    userNotifications: {},
    config: null,
    githubConnection: null,
  };
}

function createEmptySnapshot(): LocalTestDatabaseSnapshot {
  return {
    schemaVersion: 1,
    databaseKind: "vastally-isolated-test-db",
    updatedAt: new Date().toISOString(),
    ...createEmptyUnitPartition(),
    unitPartitions: {},
  };
}

function getOrCreatePartition(
  snap: LocalTestDatabaseSnapshot,
  unitId?: string
): UnitLocalPartitionSnapshot {
  if (!unitId || unitId === DEFAULT_LEGACY_UNIT_ID) {
    return snap;
  }
  if (!snap.unitPartitions) {
    snap.unitPartitions = {};
  }
  if (!snap.unitPartitions[unitId]) {
    snap.unitPartitions[unitId] = createEmptyUnitPartition();
  }
  return snap.unitPartitions[unitId];
}

function readPartition(
  snap: LocalTestDatabaseSnapshot,
  unitId?: string
): UnitLocalPartitionSnapshot {
  if (!unitId || unitId === DEFAULT_LEGACY_UNIT_ID) {
    return snap;
  }
  return snap.unitPartitions?.[unitId] ?? createEmptyUnitPartition();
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
    alliances: obj.alliances ?? {},
    profileShareTokens: obj.profileShareTokens ?? {},
    documentSubmissions: obj.documentSubmissions ?? {},
    seekerSubmissions: obj.seekerSubmissions ?? {},
    adminNotifications: obj.adminNotifications ?? {},
    userNotifications: obj.userNotifications ?? {},
    config: obj.config ?? null,
    githubConnection: obj.githubConnection ?? null,
    ...(obj.vmvControlPlane ? { vmvControlPlane: obj.vmvControlPlane } : {}),
    ...(obj.vmvSeekers ? { vmvSeekers: obj.vmvSeekers } : {}),
    unitPartitions: obj.unitPartitions ?? {},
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
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemoryProfileStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryProfileStore();
      mem.importSnapshot(part.profiles);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryProfileStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryProfileStore();
      mem.importSnapshot(part.profiles);
      const res = await fn(mem);
      part.profiles = mem.exportSnapshot();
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
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemorySeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemorySeekerStore();
      mem.importSnapshot({
        seekers: part.seekers,
        seekerNameIndex: part.seekerNameIndex,
      });
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemorySeekerStore();
      mem.importSnapshot({
        seekers: part.seekers,
        seekerNameIndex: part.seekerNameIndex,
      });
      const res = await fn(mem);
      const exported = mem.exportSnapshot();
      part.seekers = exported.seekers;
      part.seekerNameIndex = exported.seekerNameIndex;
      return res;
    });
  }

  createSeekerAtomic(params: {
    baseId: string;
    nameKeyHash: string;
    normalizedFirstName: string;
    normalizedSurname: string;
    idempotencyKey?: string;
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

  listSeekersByStorageSeekerId(storageSeekerId: string): Promise<SeekerRecord[]> {
    return this.withReadStore((s) => s.listSeekersByStorageSeekerId(storageSeekerId));
  }

  pinStorageSeekerIdAtomic(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    nowIso: string;
  }): Promise<SeekerRecord | null> {
    return this.withMutateStore((s) => s.pinStorageSeekerIdAtomic(params));
  }

  reserveUploadSlotsAtomic(params: {
    candidateProfileId: string;
    storageSeekerId: string;
    unitId: string;
    incomingFileCount: number;
    incomingTotalBytes: number;
    incomingHashes: string[];
    maxFiles: number;
    maxTotalBytes: number;
    reservationId: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<ReserveUploadSlotsResult> {
    return this.withMutateStore((s) => s.reserveUploadSlotsAtomic(params));
  }

  finalizeUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    storageSeekerId: string;
    uploadedFiles: SeekerUploadedFile[];
    nowIso: string;
  }): Promise<SeekerRecord> {
    return this.withMutateStore((s) => s.finalizeUploadReservationAtomic(params));
  }

  releaseUploadReservationAtomic(params: {
    candidateProfileId: string;
    reservationId: string;
    nowIso: string;
  }): Promise<void> {
    return this.withMutateStore((s) => s.releaseUploadReservationAtomic(params));
  }

  removeUploadedFileAtomic(params: {
    candidateProfileId: string;
    fileId: string;
    nowIso: string;
  }): Promise<{ removed: SeekerUploadedFile | null; seeker: SeekerRecord | null }> {
    return this.withMutateStore((s) => s.removeUploadedFileAtomic(params));
  }

  deleteSeekerById(seekerUniqueId: string, nameKeyHash?: string): Promise<void> {
    return this.withMutateStore((s) => s.deleteSeekerById(seekerUniqueId, nameKeyHash));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileSubmissionStore implements ISubmissionStore {
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemorySubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemorySubmissionStore();
      mem.importSnapshot(part.documentSubmissions);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemorySubmissionStore();
      mem.importSnapshot(part.documentSubmissions);
      const res = await fn(mem);
      part.documentSubmissions = mem.exportSnapshot();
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
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemorySeekerSubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemorySeekerSubmissionStore();
      mem.importSnapshot(part.seekerSubmissions);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemorySeekerSubmissionStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemorySeekerSubmissionStore();
      mem.importSnapshot(part.seekerSubmissions);
      const res = await fn(mem);
      part.seekerSubmissions = mem.exportSnapshot();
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
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemoryNotificationStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryNotificationStore();
      mem.importSnapshot({
        adminNotifications: part.adminNotifications,
        userNotifications: part.userNotifications,
      });
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryNotificationStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryNotificationStore();
      mem.importSnapshot({
        adminNotifications: part.adminNotifications,
        userNotifications: part.userNotifications,
      });
      const res = await fn(mem);
      const exported = mem.exportSnapshot();
      part.adminNotifications = exported.adminNotifications;
      part.userNotifications = exported.userNotifications;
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
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  getConfig(): Promise<UnitConfig | null> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryConfigStore();
      mem.importSnapshot(part.config);
      return mem.getConfig();
    });
  }

  saveConfig(config: UnitConfig): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryConfigStore();
      mem.importSnapshot(part.config);
      await mem.saveConfig(config);
      part.config = mem.exportSnapshot();
    });
  }
}

export class LocalFileGitHubConnectionStore implements IGitHubConnectionStore {
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  getConnection(): Promise<GitHubConnectionRecord | null> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(part.githubConnection);
      return mem.getConnection();
    });
  }

  saveConnection(connection: GitHubConnectionRecord): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(part.githubConnection);
      await mem.saveConnection(connection);
      part.githubConnection = mem.exportSnapshot();
    });
  }

  deleteConnection(): Promise<void> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryGitHubConnectionStore();
      mem.importSnapshot(part.githubConnection);
      await mem.deleteConnection();
      part.githubConnection = mem.exportSnapshot();
    });
  }
}

export class LocalFileVmvControlPlaneStore implements IVmvControlPlaneStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemoryVmvControlPlaneStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryVmvControlPlaneStore();
      mem.importSnapshot(snap.vmvControlPlane);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryVmvControlPlaneStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryVmvControlPlaneStore();
      mem.importSnapshot(snap.vmvControlPlane);
      const res = await fn(mem);
      snap.vmvControlPlane = mem.exportSnapshot();
      return res;
    });
  }

  createUnitAtomic(unit: UnitRecord) {
    return this.withMutateStore((s) => s.createUnitAtomic(unit));
  }

  updateUnit(unitId: string, updater: (existing: UnitRecord) => { updated: UnitRecord }) {
    return this.withMutateStore((s) => s.updateUnit(unitId, updater));
  }

  getUnitById(unitId: string) {
    return this.withReadStore((s) => s.getUnitById(unitId));
  }

  getUnitBySlug(slug: string) {
    return this.withReadStore((s) => s.getUnitBySlug(slug));
  }

  getUnitByIdempotencyKey(idempotencyKey: string) {
    return this.withReadStore((s) => s.getUnitByIdempotencyKey(idempotencyKey));
  }

  listUnits() {
    return this.withReadStore((s) => s.listUnits());
  }

  listUnitsForUser(yvUserId: string, email: string | null) {
    return this.withReadStore((s) => s.listUnitsForUser(yvUserId, email));
  }

  listUnitAdminAssignments(filter?: {
    unitId?: string;
    status?: UnitAdminAssignmentStatus;
  }) {
    return this.withReadStore((s) => s.listUnitAdminAssignments(filter));
  }

  listAssignmentsForUser(yvUserId: string, email: string | null) {
    return this.withReadStore((s) => s.listAssignmentsForUser(yvUserId, email));
  }

  claimUnitAdminInUnit(
    unitId: string,
    yvUserId: string,
    expectedEmail: string,
    displayName?: string | null
  ) {
    return this.withMutateStore((s) =>
      s.claimUnitAdminInUnit(unitId, yvUserId, expectedEmail, displayName)
    );
  }

  clearAll() {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileVmvSeekerStore implements IVmvSeekerStore {
  constructor(private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile) {}

  private withReadStore<T>(fn: (store: InMemoryVmvSeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const mem = new InMemoryVmvSeekerStore();
      mem.importSnapshot(snap.vmvSeekers);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryVmvSeekerStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const mem = new InMemoryVmvSeekerStore();
      mem.importSnapshot(snap.vmvSeekers);
      const res = await fn(mem);
      snap.vmvSeekers = mem.exportSnapshot();
      return res;
    });
  }

  getSeekerById(seekerId: string) {
    return this.withReadStore((s) => s.getSeekerById(seekerId));
  }

  getSeekerByUserAndUnit(yvUserId: string, unitId: string) {
    return this.withReadStore((s) => s.getSeekerByUserAndUnit(yvUserId, unitId));
  }

  getSeekerByEmailAndUnit(emailNormalized: string, unitId: string) {
    return this.withReadStore((s) => s.getSeekerByEmailAndUnit(emailNormalized, unitId));
  }

  listSeekersByUnit(unitId: string, filter?: VmvSeekerListFilter) {
    return this.withReadStore((s) => s.listSeekersByUnit(unitId, filter));
  }

  resolveOrLinkOrCreateAtomic(params: Parameters<IVmvSeekerStore["resolveOrLinkOrCreateAtomic"]>[0]) {
    return this.withMutateStore((s) => s.resolveOrLinkOrCreateAtomic(params));
  }

  createPendingSeekerAtomic(params: Parameters<IVmvSeekerStore["createPendingSeekerAtomic"]>[0]) {
    return this.withMutateStore((s) => s.createPendingSeekerAtomic(params));
  }

  updateStatusInUnitAtomic(params: Parameters<IVmvSeekerStore["updateStatusInUnitAtomic"]>[0]) {
    return this.withMutateStore((s) => s.updateStatusInUnitAtomic(params));
  }

  updateProfileInUnitAtomic(params: Parameters<IVmvSeekerStore["updateProfileInUnitAtomic"]>[0]) {
    return this.withMutateStore((s) => s.updateProfileInUnitAtomic(params));
  }

  setPrimaryProfileInUnitAtomic(params: Parameters<IVmvSeekerStore["setPrimaryProfileInUnitAtomic"]>[0]) {
    return this.withMutateStore((s) => s.setPrimaryProfileInUnitAtomic(params));
  }

  updateSharePreferencesInUnitAtomic(
    params: Parameters<IVmvSeekerStore["updateSharePreferencesInUnitAtomic"]>[0]
  ) {
    return this.withMutateStore((s) => s.updateSharePreferencesInUnitAtomic(params));
  }

  clearAll() {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileAllianceStore implements IAllianceStore {
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(fn: (store: InMemoryAllianceStore) => Promise<T>): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryAllianceStore();
      mem.importSnapshot(part.alliances);
      return fn(mem);
    });
  }

  private withMutateStore<T>(fn: (store: InMemoryAllianceStore) => Promise<T>): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryAllianceStore();
      mem.importSnapshot(part.alliances);
      const res = await fn(mem);
      part.alliances = mem.exportSnapshot();
      return res;
    });
  }

  getAllianceById(allianceId: string): Promise<AllianceRecord | null> {
    return this.withReadStore((s) => s.getAllianceById(allianceId));
  }

  getAllianceByProfilePair(
    unitId: string,
    profileIdA: string,
    profileIdB: string
  ): Promise<AllianceRecord | null> {
    return this.withReadStore((s) => s.getAllianceByProfilePair(unitId, profileIdA, profileIdB));
  }

  listAlliancesForProfile(profileId: string): Promise<AllianceRecord[]> {
    return this.withReadStore((s) => s.listAlliancesForProfile(profileId));
  }

  listAlliancesForUser(userId: string): Promise<AllianceRecord[]> {
    return this.withReadStore((s) => s.listAlliancesForUser(userId));
  }

  upsertAllianceAtomic<T = void>(params: {
    allianceId: string;
    unitId: string;
    profileIdA: string;
    profileIdB: string;
    mutate: (existing: AllianceRecord | null) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T>> {
    return this.withMutateStore((s) => s.upsertAllianceAtomic(params));
  }

  updateAllianceByIdAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T> | null> {
    return this.withMutateStore((s) => s.updateAllianceByIdAtomic(params));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}

export class LocalFileProfileShareTokenStore implements IProfileShareTokenStore {
  constructor(
    private readonly dbFile: LocalTestDatabaseFile = defaultLocalTestDbFile,
    private readonly unitId?: string
  ) {}

  private withReadStore<T>(
    fn: (store: InMemoryProfileShareTokenStore) => Promise<T>
  ): Promise<T> {
    return this.dbFile.read((snap) => {
      const part = readPartition(snap, this.unitId);
      const mem = new InMemoryProfileShareTokenStore();
      mem.importSnapshot(part.profileShareTokens);
      return fn(mem);
    });
  }

  private withMutateStore<T>(
    fn: (store: InMemoryProfileShareTokenStore) => Promise<T>
  ): Promise<T> {
    return this.dbFile.mutate(async (snap) => {
      const part = getOrCreatePartition(snap, this.unitId);
      const mem = new InMemoryProfileShareTokenStore();
      mem.importSnapshot(part.profileShareTokens);
      const res = await fn(mem);
      part.profileShareTokens = mem.exportSnapshot();
      return res;
    });
  }

  createToken(record: ProfileShareTokenRecord): Promise<void> {
    return this.withMutateStore((s) => s.createToken(record));
  }

  getByTokenHash(tokenHash: string): Promise<ProfileShareTokenRecord | null> {
    return this.withReadStore((s) => s.getByTokenHash(tokenHash));
  }

  listByProfile(profileId: string): Promise<ProfileShareTokenRecord[]> {
    return this.withReadStore((s) => s.listByProfile(profileId));
  }

  updateByTokenHashAtomic<T = void>(params: {
    tokenHash: string;
    mutate: (existing: ProfileShareTokenRecord) => ShareTokenMutationOutcome<T>;
  }): Promise<ShareTokenMutationOutcome<T> | null> {
    return this.withMutateStore((s) => s.updateByTokenHashAtomic(params));
  }

  clearAll(): Promise<void> {
    return this.withMutateStore((s) => s.clearAll());
  }
}
