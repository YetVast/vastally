/**
 * Thin VastAlliance-specific domain adapter over `@yetvast/github-storage`.
 *
 * Preserves the dedicated repository `YVSApps_Data_VastAlliance`, the established
 * directory layout (`appData/config/*` and `appData/{submissionId}/*`), multi-file
 * upload rollback semantics, and authenticated content proxy URL conventions while
 * delegating all GitHub HTTP/SHA/retry/batch logic to `@yetvast/github-storage`
 * and all credential custody/brokerage to Yet Vast Auth.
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
 * Resolve verified active GitHub storage context for `YVSApps_Data_VastAlliance`.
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
        `Private repository "${ctx.repo}" does not exist under @${ctx.owner}. Please provision it in Unit Settings.`,
      );
      (err as unknown as { status: number }).status = 503;
      throw err;
    }
    if (!repoInfo.private) {
      const err = new Error(
        `Repository "${ctx.repo}" is not private. Biodata storage is blocked until the repository is private.`,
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
 * Upload multiple seeker biodata files into the unit's isolated appData directory.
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
  const folderPath = options?.isTest
    ? `${basePrefix}/test/${submissionId}`
    : `${basePrefix}/${submissionId}`;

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
 * Upload an admin configuration image (bride/groom selection image) to GitHub under `appData/config/`.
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
  const filePath = `${basePrefix}/config/${safeName}`;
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
