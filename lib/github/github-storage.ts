/**
 * Central VMV Storage Adapter over Yet Vast Auth's Yet Vast-Owned Central Storage API
 * (`POST /api/services/github/storage`, `storage_mode: "yetvast_owned"`).
 *
 * All operations execute server-side through Yet Vast Auth using the central PAT and
 * the dynamically assigned private repository (`YVSApps_Data_VastMatchesVerse`).
 * VMV never holds GitHub credentials and never exposes GitHub endpoints or URLs to browsers.
 *
 * Folder layout (preserving existing paths for backward compatibility):
 * - Registered VMV units:
 *   - `appData/units/${unitId}/unitdata/` (unit metadata + selection images)
 *   - `appData/units/${unitId}/biodata/` (unit-scoped biodata submissions)
 *   - `appData/units/${unitId}/seekers/${seekerId}/` (seeker-scoped uploads)
 * - Legacy default unit (`vastalliance`):
 *   - `appData/config/` (legacy unit config & selection images)
 *   - `appData/${submissionId}/` (legacy biodata submissions)
 *   - `appData/seekers/${seekerId}/` (seeker-scoped uploads)
 */
import {
  DATA_REPO_NAME,
  resolveActiveCentralStorageContext,
  type CentralStorageContext,
  type GitHubUnitContext,
} from "./github-storage-auth";
import {
  CentralStorageError,
  invokeCentralStorageOperation,
  type CentralFileContentData,
  type CentralRepoMetadata,
  type CentralTreeEntry,
} from "./yetvast-central-storage-client";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";

export { DATA_REPO_NAME };

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function assertSafeRelativeStoragePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "STORAGE_OPERATION_ERROR",
      httpStatus: 400,
      message: "Storage path cannot be empty.",
    });
  }
  if (
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("\0") ||
    /[\r\n]/.test(trimmed) ||
    trimmed.split("/").some((seg) => !seg || seg === "." || seg === "..")
  ) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "STORAGE_OPERATION_ERROR",
      httpStatus: 400,
      message: "Invalid storage path.",
    });
  }
  return trimmed;
}

export function assertSafePathSegment(rawSegment: string, label: string): string {
  const trimmed = rawSegment.trim();
  if (!trimmed || !SAFE_SEGMENT_PATTERN.test(trimmed) || trimmed === "." || trimmed === "..") {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "STORAGE_OPERATION_ERROR",
      httpStatus: 400,
      message: `Invalid ${label}.`,
    });
  }
  return trimmed;
}

export function getUnitAppDataPrefix(unit?: GitHubUnitContext): string {
  if (unit && unit.unitId && unit.unitId !== DEFAULT_LEGACY_UNIT_ID && !unit.isLegacyDefaultUnit) {
    const safeUnitId = assertSafePathSegment(unit.unitId, "unitId");
    return `appData/units/${safeUnitId}`;
  }
  return "appData";
}

export interface UnitGitHubFolderPaths {
  rootFolder: string;
  unitDataFolder: string;
  unitDataFilePath: string;
  biodataFolder: string;
  biodataKeepPath: string;
  seekersFolder: string;
}

export function getUnitGitHubFolderPaths(unitId: string): UnitGitHubFolderPaths {
  const safeUnitId = assertSafePathSegment(unitId, "unitId");
  const rootFolder = `appData/units/${safeUnitId}`;
  return {
    rootFolder,
    unitDataFolder: `${rootFolder}/unitdata`,
    unitDataFilePath: `${rootFolder}/unitdata/unit.json`,
    biodataFolder: `${rootFolder}/biodata`,
    biodataKeepPath: `${rootFolder}/biodata/.gitkeep`,
    seekersFolder: `${rootFolder}/seekers`,
  };
}

export function getSeekerFolderPath(seekerId: string, unit?: GitHubUnitContext): string {
  const safeSeekerId = assertSafePathSegment(seekerId, "seekerId");
  const prefix = getUnitAppDataPrefix(unit);
  return `${prefix}/seekers/${safeSeekerId}`;
}

export function getSeekerBiodataFolderPath(
  seekerId: string,
  unit?: GitHubUnitContext,
): string {
  return `${getSeekerFolderPath(seekerId, unit)}/biodata`;
}

export function getSeekerBiodataManifestPath(
  seekerId: string,
  unit?: GitHubUnitContext,
): string {
  return `${getSeekerBiodataFolderPath(seekerId, unit)}/manifest.json`;
}

export interface SeekerBiodataManifestFileEntry {
  fileId: string;
  seekerId: string;
  unitId: string;
  candidateProfileId: string;
  fileIndex: number;
  originalFileName: string;
  storedFileName: string;
  githubPath: string;
  githubSha: string;
  mimeType: string;
  fileSize: number;
  contentSha256: string;
  uploadedAt: string;
  uploadTimestamp: string;
  uploadedByYvUserId: string;
}

export interface SeekerBiodataManifest {
  schemaVersion: 1;
  seekerId: string;
  unitId: string;
  nextFileIndex: number;
  updatedAt: string;
  files: SeekerBiodataManifestFileEntry[];
}

export function isPathWithinUnitBoundary(filePath: string, unit?: GitHubUnitContext): boolean {
  let safePath: string;
  try {
    safePath = assertSafeRelativeStoragePath(filePath);
  } catch {
    return false;
  }
  const prefix = getUnitAppDataPrefix(unit);
  if (prefix === "appData") {
    return safePath.startsWith("appData/") && !safePath.startsWith("appData/units/");
  }
  return safePath.startsWith(`${prefix}/`);
}

export function isPathWithinSeekerFolder(
  filePath: string,
  seekerId: string,
  unit?: GitHubUnitContext,
): boolean {
  let safePath: string;
  let folder: string;
  try {
    safePath = assertSafeRelativeStoragePath(filePath);
    folder = getSeekerFolderPath(seekerId, unit);
  } catch {
    return false;
  }
  return safePath.startsWith(`${folder}/`);
}

export function isUnitPublicSelectionImagePath(
  filePath: string,
  unit?: GitHubUnitContext,
): boolean {
  const prefix = getUnitAppDataPrefix(unit);
  if (prefix === "appData") {
    return filePath.startsWith("appData/config/");
  }
  const unitDataDir = `${prefix}/unitdata/`;
  if (!filePath.startsWith(unitDataDir)) {
    return false;
  }
  const leaf = filePath.slice(unitDataDir.length);
  return (
    leaf.startsWith("bride-selection-image.") ||
    leaf.startsWith("groom-selection-image.")
  );
}

export interface StorageFolderEntry {
  path: string;
  name: string;
  type: "file" | "dir";
  sha: string;
  size?: number;
}

export interface StorageReadFileResult {
  path: string;
  buffer: Buffer;
  contentType: string;
  sha: string;
  size: number;
}

export interface StoragePutResult {
  path: string;
  sha: string;
}

export interface GitHubConfig {
  applicationId: string;
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  ctx: CentralStorageContext;
}

/**
 * Resolve verified active central storage context (`YVSApps_Data_VastMatchesVerse`).
 * Always ensures the assigned repository is private when `verifyPrivate` is requested.
 */
export async function getGitHubConfig(options?: {
  verifyPrivate?: boolean;
  unit?: GitHubUnitContext;
  requestOrigin?: string;
  fetchImpl?: typeof fetch;
}): Promise<GitHubConfig> {
  const ctx = await resolveActiveCentralStorageContext(options?.requestOrigin, options?.unit, {
    fetchImpl: options?.fetchImpl,
  });

  if (options?.verifyPrivate) {
    const inspectRes = await invokeCentralStorageOperation<{
      repository: CentralRepoMetadata | null;
    }>({
      applicationId: ctx.applicationId,
      config: ctx.config,
      fetchImpl: options?.fetchImpl,
      payload: {
        operation: "inspect_repository",
        owner: ctx.owner,
        repository: ctx.repo,
      },
    });
    const repoInfo = inspectRes.data?.repository ?? null;
    if (!repoInfo) {
      throw new CentralStorageError({
        code: "REPOSITORY_NOT_ACCESSIBLE",
        category: "REPOSITORY_NOT_ACCESSIBLE",
        httpStatus: 503,
        message: `Assigned central storage repository "${ctx.repo}" is not accessible through Yet Vast Auth.`,
      });
    }
    if (!repoInfo.private) {
      throw new CentralStorageError({
        code: "REPOSITORY_PUBLIC",
        category: "REPOSITORY_PUBLIC",
        httpStatus: 403,
        message: `Central storage repository "${ctx.repo}" is not private. Storage operations are blocked until the repository is private.`,
      });
    }
    return {
      applicationId: ctx.applicationId,
      owner: repoInfo.ownerLogin,
      repo: ctx.repo,
      repoId: repoInfo.id,
      branch: repoInfo.defaultBranch || ctx.branch,
      ctx,
    };
  }

  return {
    applicationId: ctx.applicationId,
    owner: ctx.owner,
    repo: ctx.repo,
    branch: ctx.branch,
    ctx,
  };
}

// ============================================================================
// Core Central Server-Side Storage CRUD Operations (Yet Vast-Owned PAT Mode)
// ============================================================================

/**
 * Create a folder (or nested folders) using a `.gitkeep` placeholder file since Git does not
 * track empty directories.
 */
export async function createStorageFolder(
  folderPath: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    markerFileName?: string;
    markerContent?: string;
    message?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<StoragePutResult> {
  const safeFolder = assertSafeRelativeStoragePath(folderPath).replace(/\/+$/, "");
  const markerName = assertSafePathSegment(options?.markerFileName ?? ".gitkeep", "markerFileName");
  const fullPath = assertSafeRelativeStoragePath(`${safeFolder}/${markerName}`);
  const content = Buffer.from(
    options?.markerContent ?? `# Managed folder: ${safeFolder}\n`,
    "utf-8",
  );
  return uploadStorageFile(
    fullPath,
    content,
    options?.message ?? `chore: initialize folder ${safeFolder}`,
    {
      unit: options?.unit,
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
      verifyPrivate: true,
    },
  );
}

/**
 * Explicit alias for creating nested folders via placeholder metadata.
 */
export async function createNestedStorageFolders(
  nestedFolderPath: string,
  options?: Parameters<typeof createStorageFolder>[1],
): Promise<StoragePutResult> {
  return createStorageFolder(nestedFolderPath, options);
}

/**
 * List contents of a folder via Yet Vast Auth's central `list_tree` operation.
 */
export async function listStorageFolderContents(
  folderPath: string,
  options?: {
    recursive?: boolean;
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<StorageFolderEntry[]> {
  const safeFolder = assertSafeRelativeStoragePath(folderPath).replace(/\/+$/, "");
  const cfg = await getGitHubConfig({
    verifyPrivate: false,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const treeRes = await invokeCentralStorageOperation<{ tree: CentralTreeEntry[] }>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "list_tree",
      owner: cfg.owner,
      repository: cfg.repo,
      branch: cfg.branch,
      recursive: true,
    },
  });

  const prefix = `${safeFolder}/`;
  const recursive = options?.recursive ?? false;
  const entries: StorageFolderEntry[] = [];

  for (const item of treeRes.data?.tree ?? []) {
    if (!item?.path || !item.path.startsWith(prefix)) continue;
    const relative = item.path.slice(prefix.length);
    if (!relative) continue;
    if (!recursive && relative.includes("/")) continue;
    entries.push({
      path: item.path,
      name: relative.split("/").pop() || relative,
      type: item.type === "tree" ? "dir" : "file",
      sha: item.sha,
      ...(item.size !== undefined ? { size: item.size } : {}),
    });
  }

  return entries;
}

/**
 * Read a single file from central private storage via Yet Vast Auth.
 */
export async function readStorageFile(
  filePath: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<StorageReadFileResult | null> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  const cfg = await getGitHubConfig({
    verifyPrivate: false,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const res = await invokeCentralStorageOperation<CentralFileContentData>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "read_file",
      owner: cfg.owner,
      repository: cfg.repo,
      path: safePath,
      ref: cfg.branch,
    },
  });

  const file = res.data?.file;
  if (!file) return null;
  return {
    path: file.path,
    buffer: Buffer.from(file.contentBase64, "base64"),
    contentType: file.contentType,
    sha: file.sha,
    size: file.size,
  };
}

/**
 * Upload (create or upsert) a file in central private storage via Yet Vast Auth.
 */
export async function uploadStorageFile(
  filePath: string,
  content: Buffer,
  message: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    expectedSha?: string;
    retryOnConflict?: boolean;
    verifyPrivate?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<StoragePutResult> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  const cfg = await getGitHubConfig({
    verifyPrivate: options?.verifyPrivate ?? true,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const res = await invokeCentralStorageOperation<{ path: string; sha: string }>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "put_file",
      owner: cfg.owner,
      repository: cfg.repo,
      path: safePath,
      branch: cfg.branch,
      contentBase64: content.toString("base64"),
      message,
      ...(options?.expectedSha ? { expectedSha: options.expectedSha } : {}),
      retryOnConflict: options?.retryOnConflict ?? true,
    },
  });

  return {
    path: res.data.path,
    sha: res.data.sha,
  };
}

/**
 * Update an existing file in central private storage via Yet Vast Auth.
 */
export async function updateStorageFile(
  filePath: string,
  content: Buffer,
  message: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    expectedSha?: string;
    retryOnConflict?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<StoragePutResult> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  const cfg = await getGitHubConfig({
    verifyPrivate: true,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const res = await invokeCentralStorageOperation<{ path: string; sha: string }>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "update_file",
      owner: cfg.owner,
      repository: cfg.repo,
      path: safePath,
      branch: cfg.branch,
      contentBase64: content.toString("base64"),
      message,
      ...(options?.expectedSha ? { expectedSha: options.expectedSha } : {}),
      retryOnConflict: options?.retryOnConflict ?? true,
    },
  });

  return {
    path: res.data.path,
    sha: res.data.sha,
  };
}

/**
 * Delete a single file in central private storage via Yet Vast Auth.
 */
export async function deleteStorageFile(
  filePath: string,
  message: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    sha?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<boolean> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  const cfg = await getGitHubConfig({
    verifyPrivate: false,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const res = await invokeCentralStorageOperation<{ deleted: boolean }>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "delete_file",
      owner: cfg.owner,
      repository: cfg.repo,
      path: safePath,
      branch: cfg.branch,
      message,
      ...(options?.sha ? { sha: options.sha } : {}),
    },
  });

  return Boolean(res.data?.deleted);
}

/**
 * Delete all files within a permitted folder (never allows deleting root, `appData`,
 * or `appData/units`).
 */
export async function deleteStorageFolderContents(
  folderPath: string,
  message: string,
  options?: {
    unit?: GitHubUnitContext;
    requestOrigin?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{ deletedPaths: string[] }> {
  const safeFolder = assertSafeRelativeStoragePath(folderPath).replace(/\/+$/, "");
  const segments = safeFolder.split("/");
  if (
    segments.length < 3 ||
    safeFolder === "appData" ||
    safeFolder === "appData/units" ||
    safeFolder === "appData/config"
  ) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "STORAGE_OPERATION_ERROR",
      httpStatus: 400,
      message: "Deleting root or top-level system folders is not permitted.",
    });
  }

  const entries = await listStorageFolderContents(safeFolder, {
    recursive: true,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const deletedPaths: string[] = [];
  for (const entry of entries) {
    if (entry.type !== "file") continue;
    const deleted = await deleteStorageFile(entry.path, message, {
      unit: options?.unit,
      requestOrigin: options?.requestOrigin,
      sha: entry.sha,
      fetchImpl: options?.fetchImpl,
    });
    if (deleted) {
      deletedPaths.push(entry.path);
    }
  }

  return { deletedPaths };
}

// ============================================================================
// Domain Helpers (Units, Config Images, Seeker Documents)
// ============================================================================

/**
 * Persists a Unit's folder structure (`appData/units/${unitId}/unitdata/`,
 * `appData/units/${unitId}/biodata/`, and `appData/units/${unitId}/seekers/`),
 * `unit.json`, and optional Bride/Groom selection images via central Yet Vast Auth storage.
 */
export async function syncUnitFolderAndAssetsToGitHub(params: {
  unitId: string;
  isCreate: boolean;
  isLegacyDefaultUnit?: boolean;
  unitDataPayload: Record<string, unknown>;
  brideImage?: { base64Content: string; mimeType: string };
  groomImage?: { base64Content: string; mimeType: string };
  deletePaths?: string[];
  existingBridePath?: string;
  existingGroomPath?: string;
  requestOrigin?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  unitDataFilePath: string;
  biodataKeepPath?: string;
  brideSelectionImagePath?: string;
  groomSelectionImagePath?: string;
  uploadedPaths: string[];
}> {
  const cfg = await getGitHubConfig({
    verifyPrivate: true,
    requestOrigin: params.requestOrigin,
    fetchImpl: params.fetchImpl,
  });
  const isLegacy = Boolean(
    params.isLegacyDefaultUnit || params.unitId === DEFAULT_LEGACY_UNIT_ID,
  );
  const paths = getUnitGitHubFolderPaths(params.unitId);
  const unitDataFilePath = isLegacy ? "appData/config/unit.json" : paths.unitDataFilePath;

  let nextBridePath = params.existingBridePath;
  let nextGroomPath = params.existingGroomPath;

  const filesToUpload: Array<{
    path: string;
    contentBase64: string;
    message: string;
  }> = [];

  if (params.isCreate && !isLegacy) {
    filesToUpload.push({
      path: assertSafeRelativeStoragePath(paths.biodataKeepPath),
      contentBase64: Buffer.from(
        `# Unit biodata storage root for ${params.unitId}\n`,
        "utf-8",
      ).toString("base64"),
      message: `chore(${params.unitId}): initialize unit biodata folder`,
    });
    filesToUpload.push({
      path: assertSafeRelativeStoragePath(`${paths.seekersFolder}/.gitkeep`),
      contentBase64: Buffer.from(
        `# Unit seekers storage root for ${params.unitId}\n`,
        "utf-8",
      ).toString("base64"),
      message: `chore(${params.unitId}): initialize unit seekers folder`,
    });
  }

  if (params.brideImage) {
    const ext = getFileExtension("bride-selection-image", params.brideImage.mimeType);
    const dir = isLegacy ? "appData/config" : paths.unitDataFolder;
    nextBridePath = assertSafeRelativeStoragePath(`${dir}/bride-selection-image${ext}`);
    filesToUpload.push({
      path: nextBridePath,
      contentBase64: params.brideImage.base64Content,
      message: `chore(${params.unitId}): upload bride selection image`,
    });
  }

  if (params.groomImage) {
    const ext = getFileExtension("groom-selection-image", params.groomImage.mimeType);
    const dir = isLegacy ? "appData/config" : paths.unitDataFolder;
    nextGroomPath = assertSafeRelativeStoragePath(`${dir}/groom-selection-image${ext}`);
    filesToUpload.push({
      path: nextGroomPath,
      contentBase64: params.groomImage.base64Content,
      message: `chore(${params.unitId}): upload groom selection image`,
    });
  }

  const finalPayload = {
    ...params.unitDataPayload,
    ...(nextBridePath ? { brideSelectionImagePath: nextBridePath } : {}),
    ...(nextGroomPath ? { groomSelectionImagePath: nextGroomPath } : {}),
  };

  filesToUpload.push({
    path: assertSafeRelativeStoragePath(unitDataFilePath),
    contentBase64: Buffer.from(`${JSON.stringify(finalPayload, null, 2)}\n`, "utf-8").toString(
      "base64",
    ),
    message: params.isCreate
      ? `chore(${params.unitId}): create unit metadata`
      : `chore(${params.unitId}): update unit metadata`,
  });

  await invokeCentralStorageOperation({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: params.fetchImpl,
    payload: {
      operation: "upload_batch",
      owner: cfg.owner,
      repository: cfg.repo,
      branch: cfg.branch,
      rollbackMessage: `chore(${params.unitId}): rollback partial unit save`,
      files: filesToUpload,
    },
  });

  // Delete explicitly removed/replaced selection image paths ONLY after new batch succeeds.
  if (params.deletePaths?.length) {
    for (const delPath of params.deletePaths) {
      if (
        delPath &&
        delPath !== nextBridePath &&
        delPath !== nextGroomPath &&
        (delPath.startsWith(`${paths.unitDataFolder}/`) || delPath.startsWith("appData/config/"))
      ) {
        await invokeCentralStorageOperation({
          applicationId: cfg.applicationId,
          config: cfg.ctx.config,
          fetchImpl: params.fetchImpl,
          payload: {
            operation: "delete_file",
            owner: cfg.owner,
            repository: cfg.repo,
            path: delPath,
            branch: cfg.branch,
            message: `chore(${params.unitId}): remove superseded selection image`,
          },
        }).catch(() => {
          // Non-fatal cleanup of superseded asset
        });
      }
    }
  }

  return {
    unitDataFilePath,
    ...(params.isCreate && !isLegacy ? { biodataKeepPath: paths.biodataKeepPath } : {}),
    ...(nextBridePath ? { brideSelectionImagePath: nextBridePath } : {}),
    ...(nextGroomPath ? { groomSelectionImagePath: nextGroomPath } : {}),
    uploadedPaths: filesToUpload.map((f) => f.path),
  };
}

export async function rollbackUnitGitHubPaths(
  pathsToDelete: string[],
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<void> {
  if (!pathsToDelete.length) return;
  try {
    const cfg = await getGitHubConfig({
      verifyPrivate: false,
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    });
    for (const p of pathsToDelete) {
      await invokeCentralStorageOperation({
        applicationId: cfg.applicationId,
        config: cfg.ctx.config,
        fetchImpl: options?.fetchImpl,
        payload: {
          operation: "delete_file",
          owner: cfg.owner,
          repository: cfg.repo,
          path: p,
          branch: cfg.branch,
          message: "chore: rollback unit files after persistence failure",
        },
      }).catch(() => {
        // Best-effort cleanup
      });
    }
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Upload multiple seeker biodata files into the unit's isolated central storage directory.
 * When `seekerId` is supplied and `useSeekerFolder` is true, stores under
 * `appData/units/${unitId}/seekers/${seekerId}/${submissionId}/` (or legacy equivalent).
 * Otherwise preserves existing `appData/units/${unitId}/biodata/${submissionId}/` paths.
 */
export async function uploadSeekerDocumentsToGitHub(
  submissionId: string,
  files: Array<{
    name: string;
    mimeType: string;
    size: number;
    base64Content: string;
  }>,
  options?: {
    isTest?: boolean;
    verifyPrivateRepo?: boolean;
    unit?: GitHubUnitContext;
    seekerId?: string;
    useSeekerFolder?: boolean;
    requestOrigin?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{
  files: Array<{
    originalFileName: string;
    storedFileName: string;
    githubPath: string;
    mimeType: string;
    fileSize: number;
    fileIndex: number;
    uploadedAt: string;
  }>;
  repository: {
    owner: string;
    repo: string;
    repoId?: number;
    branch: string;
    folderPath: string;
  };
}> {
  if (!submissionId || !/^[a-zA-Z0-9_-]+$/.test(submissionId)) {
    const err = new Error("Invalid submissionId for storage upload.");
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const cfg = await getGitHubConfig({
    verifyPrivate: options?.verifyPrivateRepo ?? true,
    unit: options?.unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const basePrefix = getUnitAppDataPrefix(options?.unit);
  let folderPath: string;
  if (options?.useSeekerFolder && options?.seekerId) {
    const seekerBase = getSeekerFolderPath(options.seekerId, options.unit);
    folderPath = options.isTest
      ? `${seekerBase}/test/${submissionId}`
      : `${seekerBase}/${submissionId}`;
  } else {
    const biodataBase = basePrefix === "appData" ? "appData" : `${basePrefix}/biodata`;
    folderPath = options?.isTest
      ? `${biodataBase}/test/${submissionId}`
      : `${biodataBase}/${submissionId}`;
  }

  const prepared = files.map((file, i) => {
    const ext = getFileExtension(file.name, file.mimeType);
    const storedFileName = `${submissionId}-${i + 1}${ext}`;
    const githubPath = assertSafeRelativeStoragePath(`${folderPath}/${storedFileName}`);
    return {
      original: file,
      storedFileName,
      githubPath,
      fileIndex: i + 1,
    };
  });

  await invokeCentralStorageOperation({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "upload_batch",
      owner: cfg.owner,
      repository: cfg.repo,
      branch: cfg.branch,
      rollbackMessage: `chore: rollback partial upload for ${submissionId}`,
      files: prepared.map((item) => ({
        path: item.githubPath,
        contentBase64: item.original.base64Content,
        message: `chore: upload seeker biodata ${submissionId} file ${item.fileIndex}`,
      })),
    },
  });

  const uploadedAt = new Date().toISOString();
  return {
    files: prepared.map((item) => ({
      originalFileName: item.original.name,
      storedFileName: item.storedFileName,
      githubPath: item.githubPath,
      mimeType: item.original.mimeType,
      fileSize: item.original.size,
      fileIndex: item.fileIndex,
      uploadedAt,
    })),
    repository: {
      owner: "yetvast-central",
      repo: cfg.repo,
      repoId: cfg.repoId,
      branch: cfg.branch,
      folderPath,
    },
  };
}

/**
 * Deletes a single seeker document inside the unit's storage boundary via Yet Vast Auth.
 */
export async function deleteSeekerDocumentFromGitHub(
  filePath: string,
  unit?: GitHubUnitContext,
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<boolean> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  if (!isPathWithinUnitBoundary(safePath, unit)) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "STORAGE_OPERATION_ERROR",
      httpStatus: 403,
      message: "Cross-unit storage deletion is forbidden.",
    });
  }
  return deleteStorageFile(safePath, "chore: remove seeker document", {
    unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });
}

/**
 * Uploads one or more validated Bride/Groom profile files into the Seeker's
 * isolated central GitHub folder:
 *   `<unitPrefix>/seekers/<seekerId>/biodata/<uploadTimestamp>/<NN>_<uploadTimestamp>_<slug>.<ext>`
 *
 * Uses Yet Vast Auth's existing `upload_batch` operation with automatic rollback
 * and returns the exact GitHub path and blob SHA for each uploaded file.
 */
export async function uploadSeekerProfileFilesToGitHub(params: {
  seekerId: string;
  candidateProfileId: string;
  uploadTimestamp: string;
  files: Array<{
    storedFileName: string;
    contentBuffer: Buffer;
    fileIndex: number;
  }>;
  unit?: GitHubUnitContext;
  requestOrigin?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  uploaded: Array<{ path: string; sha: string; fileIndex: number }>;
  folderPath: string;
}> {
  const safeTimestamp = assertSafePathSegment(params.uploadTimestamp, "uploadTimestamp");
  const safeCandidateId = assertSafePathSegment(
    params.candidateProfileId,
    "candidateProfileId",
  );
  const biodataBase = getSeekerBiodataFolderPath(params.seekerId, params.unit);
  const folderPath = `${biodataBase}/${safeTimestamp}`;

  const cfg = await getGitHubConfig({
    verifyPrivate: true,
    unit: params.unit,
    requestOrigin: params.requestOrigin,
    fetchImpl: params.fetchImpl,
  });

  const prepared = params.files.map((file) => {
    const safeStoredName = assertSafePathSegment(file.storedFileName, "storedFileName");
    const githubPath = assertSafeRelativeStoragePath(`${folderPath}/${safeStoredName}`);
    if (!isPathWithinSeekerFolder(githubPath, params.seekerId, params.unit)) {
      throw new CentralStorageError({
        code: "CONFIGURATION_INVALID",
        category: "STORAGE_OPERATION_ERROR",
        httpStatus: 400,
        message: "Computed upload path violates Seeker storage boundary.",
      });
    }
    return {
      fileIndex: file.fileIndex,
      path: githubPath,
      contentBase64: file.contentBuffer.toString("base64"),
      message: `chore(${safeCandidateId}): upload seeker biodata file ${String(file.fileIndex).padStart(2, "0")}`,
    };
  });

  const batchRes = await invokeCentralStorageOperation<unknown>({
    applicationId: cfg.applicationId,
    config: cfg.ctx.config,
    fetchImpl: params.fetchImpl,
    payload: {
      operation: "upload_batch",
      owner: cfg.owner,
      repository: cfg.repo,
      branch: cfg.branch,
      rollbackMessage: `chore(${safeCandidateId}): rollback partial biodata upload`,
      files: prepared.map((item) => ({
        path: item.path,
        contentBase64: item.contentBase64,
        message: item.message,
      })),
    },
  });

  // Extract returned SHAs robustly whether wrapped in `{ uploaded: [...] }`, `{ files: [...] }`, or array.
  const rawData = batchRes.data as
    | Array<{ path?: string; sha?: string }>
    | { uploaded?: Array<{ path?: string; sha?: string }>; files?: Array<{ path?: string; sha?: string }> }
    | null;
  const returnedList = Array.isArray(rawData)
    ? rawData
    : Array.isArray(rawData?.uploaded)
      ? rawData.uploaded
      : Array.isArray(rawData?.files)
        ? rawData.files
        : [];
  const shaByPath = new Map<string, string>();
  for (const item of returnedList) {
    if (item?.path && item?.sha) {
      shaByPath.set(item.path, item.sha);
    }
  }

  const uploaded: Array<{ path: string; sha: string; fileIndex: number }> = [];
  for (const item of prepared) {
    let sha = shaByPath.get(item.path) || "";
    if (!sha) {
      const shaRes = await invokeCentralStorageOperation<{ sha: string | null }>({
        applicationId: cfg.applicationId,
        config: cfg.ctx.config,
        fetchImpl: params.fetchImpl,
        payload: {
          operation: "get_file_sha",
          owner: cfg.owner,
          repository: cfg.repo,
          path: item.path,
          ref: cfg.branch,
        },
      }).catch(() => null);
      sha = shaRes?.data?.sha || "";
    }
    uploaded.push({
      path: item.path,
      sha,
      fileIndex: item.fileIndex,
    });
  }

  return { uploaded, folderPath };
}

export async function readSeekerBiodataManifestFromGitHub(
  seekerId: string,
  unit?: GitHubUnitContext,
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<{ manifest: SeekerBiodataManifest; sha: string } | null> {
  const manifestPath = getSeekerBiodataManifestPath(seekerId, unit);
  const result = await readStorageFile(manifestPath, {
    unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });
  if (!result) return null;
  try {
    const parsed = JSON.parse(result.buffer.toString("utf-8")) as Partial<SeekerBiodataManifest>;
    if (!parsed || !Array.isArray(parsed.files)) {
      return null;
    }
    return {
      sha: result.sha,
      manifest: {
        schemaVersion: 1,
        seekerId: typeof parsed.seekerId === "string" ? parsed.seekerId : seekerId,
        unitId: typeof parsed.unitId === "string" ? parsed.unitId : unit?.unitId || DEFAULT_LEGACY_UNIT_ID,
        nextFileIndex:
          typeof parsed.nextFileIndex === "number" && Number.isFinite(parsed.nextFileIndex)
            ? parsed.nextFileIndex
            : 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        files: parsed.files,
      },
    };
  } catch {
    return null;
  }
}

export async function writeSeekerBiodataManifestToGitHub(
  seekerId: string,
  manifest: SeekerBiodataManifest,
  unit?: GitHubUnitContext,
  options?: { expectedSha?: string; requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<StoragePutResult> {
  const manifestPath = getSeekerBiodataManifestPath(seekerId, unit);
  const content = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf-8");
  return uploadStorageFile(
    manifestPath,
    content,
    `chore(${seekerId}): update biodata file manifest`,
    {
      unit,
      expectedSha: options?.expectedSha,
      retryOnConflict: true,
      verifyPrivate: true,
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    },
  );
}

export async function rollbackUploadedSeekerFilesFromGitHub(
  paths: string[],
  seekerId: string,
  unit?: GitHubUnitContext,
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<void> {
  for (const p of paths) {
    if (!isPathWithinSeekerFolder(p, seekerId, unit)) continue;
    await deleteStorageFile(p, "chore: rollback seeker biodata upload", {
      unit,
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    }).catch(() => {
      // Best-effort cleanup
    });
  }
}

/**
 * Upload a unit configuration image (bride/groom selection image) under the unit folder.
 */
export async function uploadConfigImageToGitHub(
  fileName: string,
  base64Content: string,
  unit?: GitHubUnitContext,
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<string> {
  const safeName = assertSafeRelativeStoragePath(fileName);
  if (safeName.includes("/")) {
    throw new Error("Config image filename must not contain subdirectories.");
  }
  const basePrefix = getUnitAppDataPrefix(unit);
  const subDir = basePrefix === "appData" ? "config" : "unitdata";
  const filePath = `${basePrefix}/${subDir}/${safeName}`;

  await uploadStorageFile(
    filePath,
    Buffer.from(base64Content, "base64"),
    `chore: update unit config image ${safeName}`,
    {
      unit,
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
      verifyPrivate: true,
      retryOnConflict: true,
    },
  );

  return filePath;
}

/**
 * Fetch raw binary content from the private central storage via Yet Vast Auth.
 */
export async function fetchGitHubFileContent(
  filePath: string,
  unit?: GitHubUnitContext,
  options?: { requestOrigin?: string; fetchImpl?: typeof fetch },
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const safePath = assertSafeRelativeStoragePath(filePath);
  const expectedPrefix = `${getUnitAppDataPrefix(unit)}/`;
  if (!safePath.startsWith(expectedPrefix)) {
    const err = new Error(`Storage access is restricted to ${expectedPrefix}`);
    (err as unknown as { status: number }).status = 403;
    throw err;
  }
  if (expectedPrefix === "appData/" && safePath.startsWith("appData/units/")) {
    const err = new Error("Cross-unit storage access is forbidden.");
    (err as unknown as { status: number }).status = 403;
    throw err;
  }

  const result = await readStorageFile(safePath, {
    unit,
    requestOrigin: options?.requestOrigin,
    fetchImpl: options?.fetchImpl,
  });
  if (!result) return null;
  return {
    buffer: result.buffer,
    contentType: result.contentType,
  };
}

/**
 * Get a served URL for a private stored file via VMV's authenticated RBAC content proxy.
 */
export function getGitHubContentProxyUrl(
  githubPath: string,
  unit?: GitHubUnitContext,
): string {
  const unitSlug =
    unit && "slug" in unit && unit.slug && unit.unitId !== DEFAULT_LEGACY_UNIT_ID
      ? unit.slug
      : null;
  if (unitSlug) {
    return `/api/units/${encodeURIComponent(unitSlug)}/github-content?path=${encodeURIComponent(githubPath)}`;
  }
  return `/api/github-content?path=${encodeURIComponent(githubPath)}`;
}

function getFileExtension(fileName: string, mimeType: string): string {
  const nameParts = fileName.split(".");
  if (nameParts.length > 1) {
    return `.${nameParts[nameParts.length - 1]!.toLowerCase()}`;
  }

  const mimeMap: Record<string, string> = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
  };

  return mimeMap[mimeType] || ".bin";
}
