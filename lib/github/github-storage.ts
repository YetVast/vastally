/**
 * Central VMV GitHub Storage Adapter over `@yetvast/github-storage`.
 *
 * Uses VMVAdmin's single centrally connected private repository (`YVSApps_Data_VastMatchesVerse`)
 * via Yet Vast Auth's delegated token broker while strictly isolating every Unit into:
 * - `appData/units/${unitId}/unitdata/` (unit JSON record + optional selection images)
 * - `appData/units/${unitId}/biodata/` (unit-scoped biodata submissions)
 *
 * The foundational legacy default unit (`vastalliance`) continues reading/writing `appData/config/`
 * and `appData/{submissionId}/` for 100% backward compatibility.
 */
import {
  DATA_REPO_NAME,
  resolveActiveGitHubContext,
  type GitHubUnitContext,
} from "./github-storage-auth";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import {
  assertRelativeGitHubPath,
  GitHubBatchRollbackError,
  GitHubStorageError,
  type GitHubStorageClient,
} from "@yetvast/github-storage";

export { DATA_REPO_NAME };

export function getUnitAppDataPrefix(unit?: GitHubUnitContext): string {
  if (unit && unit.unitId && unit.unitId !== DEFAULT_LEGACY_UNIT_ID && !unit.isLegacyDefaultUnit) {
    return `appData/units/${unit.unitId}`;
  }
  return "appData";
}

export interface UnitGitHubFolderPaths {
  rootFolder: string;
  unitDataFolder: string;
  unitDataFilePath: string;
  biodataFolder: string;
  biodataKeepPath: string;
}

export function getUnitGitHubFolderPaths(unitId: string): UnitGitHubFolderPaths {
  const rootFolder = `appData/units/${unitId}`;
  return {
    rootFolder,
    unitDataFolder: `${rootFolder}/unitdata`,
    unitDataFilePath: `${rootFolder}/unitdata/unit.json`,
    biodataFolder: `${rootFolder}/biodata`,
    biodataKeepPath: `${rootFolder}/biodata/.gitkeep`,
  };
}

export function isUnitPublicSelectionImagePath(
  filePath: string,
  unit?: GitHubUnitContext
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

export interface GitHubUploadResult {
  path: string;
  sha: string;
  htmlUrl: string;
}

export interface GitHubConfig {
  grantId: string;
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  client: GitHubStorageClient;
}

export class GitHubPartialUploadError extends GitHubBatchRollbackError {
  constructor(
    message: string,
    uploadedPaths: string[],
    cleanedUpPaths: string[],
    status = 502,
    cause?: unknown,
  ) {
    super(message, uploadedPaths, cleanedUpPaths, status, cause);
    this.name = "GitHubPartialUploadError";
  }
}

/**
 * Resolve verified active central GitHub storage context (`YVSApps_Data_VastMatchesVerse`).
 */
export async function getGitHubConfig(options?: {
  verifyPrivate?: boolean;
  unit?: GitHubUnitContext;
}): Promise<GitHubConfig> {
  const ctx = await resolveActiveGitHubContext(undefined, options?.unit);

  if (options?.verifyPrivate) {
    const repoInfo = await ctx.client.getRepository(ctx.owner, ctx.repo);
    if (!repoInfo) {
      const err = new Error(
        `Private repository "${ctx.repo}" does not exist under @${ctx.owner}. Please verify/provision it in VMVAdmin (/vmv-admin).`,
      );
      (err as unknown as { status: number }).status = 503;
      throw err;
    }
    if (!repoInfo.private) {
      const err = new Error(
        `Repository "${ctx.repo}" is not private. Storage operations are blocked until the repository is private.`,
      );
      (err as unknown as { status: number }).status = 403;
      throw err;
    }
    return {
      grantId: ctx.grantId,
      owner: repoInfo.ownerLogin,
      repo: ctx.repo,
      repoId: repoInfo.id,
      branch: repoInfo.defaultBranch || ctx.branch,
      client: ctx.client,
    };
  }

  return {
    grantId: ctx.grantId,
    owner: ctx.owner,
    repo: ctx.repo,
    repoId: ctx.repoId,
    branch: ctx.branch,
    client: ctx.client,
  };
}

/**
 * Persists a Unit's GitHub folder structure (`appData/units/${unitId}/unitdata/` and
 * `appData/units/${unitId}/biodata/`), `unit.json`, and optional Bride/Groom selection images
 * through the centrally authenticated VMVAdmin GitHub repository.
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
}): Promise<{
  unitDataFilePath: string;
  biodataKeepPath?: string;
  brideSelectionImagePath?: string;
  groomSelectionImagePath?: string;
  uploadedPaths: string[];
}> {
  const config = await getGitHubConfig({ verifyPrivate: true });
  const isLegacy = Boolean(
    params.isLegacyDefaultUnit || params.unitId === DEFAULT_LEGACY_UNIT_ID
  );
  const paths = getUnitGitHubFolderPaths(params.unitId);
  const unitDataFilePath = isLegacy ? "appData/config/unit.json" : paths.unitDataFilePath;

  let nextBridePath = params.existingBridePath;
  let nextGroomPath = params.existingGroomPath;

  const filesToUpload: Array<{
    path: string;
    content: Buffer;
    message: string;
  }> = [];

  if (params.isCreate && !isLegacy) {
    filesToUpload.push({
      path: assertRelativeGitHubPath(paths.biodataKeepPath),
      content: Buffer.from(
        `# Unit biodata storage root for ${params.unitId}\n`,
        "utf-8"
      ),
      message: `chore(${params.unitId}): initialize unit biodata folder`,
    });
  }

  if (params.brideImage) {
    const ext = getFileExtension("bride-selection-image", params.brideImage.mimeType);
    const dir = isLegacy ? "appData/config" : paths.unitDataFolder;
    nextBridePath = assertRelativeGitHubPath(`${dir}/bride-selection-image${ext}`);
    filesToUpload.push({
      path: nextBridePath,
      content: Buffer.from(params.brideImage.base64Content, "base64"),
      message: `chore(${params.unitId}): upload bride selection image`,
    });
  }

  if (params.groomImage) {
    const ext = getFileExtension("groom-selection-image", params.groomImage.mimeType);
    const dir = isLegacy ? "appData/config" : paths.unitDataFolder;
    nextGroomPath = assertRelativeGitHubPath(`${dir}/groom-selection-image${ext}`);
    filesToUpload.push({
      path: nextGroomPath,
      content: Buffer.from(params.groomImage.base64Content, "base64"),
      message: `chore(${params.unitId}): upload groom selection image`,
    });
  }

  const finalPayload = {
    ...params.unitDataPayload,
    ...(nextBridePath ? { brideSelectionImagePath: nextBridePath } : {}),
    ...(nextGroomPath ? { groomSelectionImagePath: nextGroomPath } : {}),
  };

  filesToUpload.push({
    path: assertRelativeGitHubPath(unitDataFilePath),
    content: Buffer.from(`${JSON.stringify(finalPayload, null, 2)}\n`, "utf-8"),
    message: params.isCreate
      ? `chore(${params.unitId}): create unit metadata`
      : `chore(${params.unitId}): update unit metadata`,
  });

  try {
    await config.client.uploadBatchWithRollback({
      owner: config.owner,
      repo: config.repo,
      branch: config.branch,
      rollbackMessage: `chore(${params.unitId}): rollback partial unit save`,
      files: filesToUpload,
    });
  } catch (err) {
    if (err instanceof GitHubBatchRollbackError) {
      throw new GitHubPartialUploadError(
        err.message,
        err.uploadedPaths,
        err.cleanedUpPaths,
        err.status,
        err.cause,
      );
    }
    throw err;
  }

  // Delete explicitly removed/replaced selection image paths ONLY after new batch succeeds
  if (params.deletePaths?.length) {
    for (const delPath of params.deletePaths) {
      if (
        delPath &&
        delPath !== nextBridePath &&
        delPath !== nextGroomPath &&
        (delPath.startsWith(`${paths.unitDataFolder}/`) || delPath.startsWith("appData/config/"))
      ) {
        const sha = await config.client.getFileSha(
          config.owner,
          config.repo,
          delPath,
          config.branch,
        );
        if (sha) {
          await config.client.deleteFile({
            owner: config.owner,
            repo: config.repo,
            path: delPath,
            branch: config.branch,
            sha,
            message: `chore(${params.unitId}): remove superseded selection image`,
          });
        }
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

export async function rollbackUnitGitHubPaths(pathsToDelete: string[]): Promise<void> {
  if (!pathsToDelete.length) return;
  const config = await getGitHubConfig({ verifyPrivate: false });
  for (const p of pathsToDelete) {
    try {
      const sha = await config.client.getFileSha(config.owner, config.repo, p, config.branch);
      if (sha) {
        await config.client.deleteFile({
          owner: config.owner,
          repo: config.repo,
          path: p,
          branch: config.branch,
          sha,
          message: "chore: rollback GitHub unit files after persistence failure",
        });
      }
    } catch {
      // Best-effort cleanup
    }
  }
}

/**
 * Upload multiple seeker biodata files into the unit's isolated GitHub directory:
 * - Legacy default unit: `appData/${submissionId}/`
 * - Registered VMV units: `appData/units/${unitId}/biodata/${submissionId}/`
 */
export async function uploadSeekerDocumentsToGitHub(
  submissionId: string,
  files: Array<{
    name: string;
    mimeType: string;
    size: number;
    base64Content: string;
  }>,
  options?: { isTest?: boolean; verifyPrivateRepo?: boolean; unit?: GitHubUnitContext },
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
    const err = new Error("Invalid submissionId for GitHub storage.");
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const config = await getGitHubConfig({
    verifyPrivate: options?.verifyPrivateRepo ?? true,
    unit: options?.unit,
  });
  const basePrefix = getUnitAppDataPrefix(options?.unit);
  const biodataBase = basePrefix === "appData" ? "appData" : `${basePrefix}/biodata`;
  const folderPath = options?.isTest
    ? `${biodataBase}/test/${submissionId}`
    : `${biodataBase}/${submissionId}`;

  const prepared = files.map((file, i) => {
    const ext = getFileExtension(file.name, file.mimeType);
    const storedFileName = `${submissionId}-${i + 1}${ext}`;
    const githubPath = assertRelativeGitHubPath(`${folderPath}/${storedFileName}`);
    return {
      original: file,
      storedFileName,
      githubPath,
      fileIndex: i + 1,
      buffer: Buffer.from(file.base64Content, "base64"),
    };
  });

  try {
    await config.client.uploadBatchWithRollback({
      owner: config.owner,
      repo: config.repo,
      branch: config.branch,
      rollbackMessage: `chore: rollback partial upload for ${submissionId}`,
      files: prepared.map((item) => ({
        path: item.githubPath,
        content: item.buffer,
        message: `chore: upload seeker biodata ${submissionId} file ${item.fileIndex}`,
      })),
    });
  } catch (err) {
    if (err instanceof GitHubBatchRollbackError) {
      throw new GitHubPartialUploadError(
        err.message,
        err.uploadedPaths,
        err.cleanedUpPaths,
        err.status,
        err.cause,
      );
    }
    throw err;
  }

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
      owner: config.owner,
      repo: config.repo,
      repoId: config.repoId,
      branch: config.branch,
      folderPath,
    },
  };
}

/**
 * Upload an admin configuration image (bride/groom selection image) to GitHub under the unit folder.
 */
export async function uploadConfigImageToGitHub(
  fileName: string,
  base64Content: string,
  unit?: GitHubUnitContext,
): Promise<string> {
  const safeName = assertRelativeGitHubPath(fileName);
  if (safeName.includes("/")) {
    throw new Error("Config image filename must not contain subdirectories.");
  }
  const config = await getGitHubConfig({ verifyPrivate: true, unit });
  const basePrefix = getUnitAppDataPrefix(unit);
  const subDir = basePrefix === "appData" ? "config" : "unitdata";
  const filePath = `${basePrefix}/${subDir}/${safeName}`;
  const existingSha = await config.client.getFileSha(
    config.owner,
    config.repo,
    filePath,
    config.branch,
  );

  await config.client.putFile({
    owner: config.owner,
    repo: config.repo,
    path: filePath,
    branch: config.branch,
    content: Buffer.from(base64Content, "base64"),
    message: `chore: update unit config image ${safeName}`,
    expectedSha: existingSha ?? undefined,
    retryOnConflict: true,
  });

  return filePath;
}

/**
 * Fetch raw binary content from the private repository using server-side centrally brokered credentials.
 */
export async function fetchGitHubFileContent(
  filePath: string,
  unit?: GitHubUnitContext,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const safePath = assertRelativeGitHubPath(filePath);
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
  const config = await getGitHubConfig({ unit });
  try {
    const result = await config.client.getFile({
      owner: config.owner,
      repo: config.repo,
      path: safePath,
      ref: config.branch,
    });
    if (!result) return null;
    return {
      buffer: result.buffer,
      contentType: result.contentType,
    };
  } catch (err) {
    if (err instanceof GitHubStorageError) {
      const mapped = new Error(err.message);
      (mapped as unknown as { status: number }).status = err.status;
      throw mapped;
    }
    throw err;
  }
}

/**
 * Get a served URL for a private GitHub file via our authenticated RBAC content proxy.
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
