/**
 * Server-side GitHub API integration for VastAlliance document storage.
 * Targets strictly the dedicated private `YVSApps_Data_VastAlliance` repository
 * using the administrator's connected GitHub account (via encrypted OAuth connection
 * or optional server-side GITHUB_PAT fallback).
 * Never exposes tokens in client code.
 */
import {
  DATA_REPO_NAME,
  getVastAllianceRepository,
  resolveActiveGitHubContext,
} from "./github-storage-auth";
import { getGitHubConnectionStore } from "@/lib/db";

export { DATA_REPO_NAME };

export interface GitHubUploadResult {
  path: string;
  sha: string;
  htmlUrl: string;
}

export interface GitHubConfig {
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  token: string;
}

export class GitHubPartialUploadError extends Error {
  public readonly uploadedPaths: string[];
  public readonly cleanedUpPaths: string[];
  public readonly status: number;

  constructor(
    message: string,
    uploadedPaths: string[],
    cleanedUpPaths: string[],
    status = 502
  ) {
    super(message);
    this.name = "GitHubPartialUploadError";
    this.uploadedPaths = uploadedPaths;
    this.cleanedUpPaths = cleanedUpPaths;
    this.status = status;
  }
}

/**
 * Resolve verified active GitHub config for `YVSApps_Data_VastAlliance`.
 * Verifies repository existence and privacy before returning when `verifyPrivate` is true.
 */
export async function getGitHubConfig(options?: {
  verifyPrivate?: boolean;
}): Promise<GitHubConfig> {
  const ctx = await resolveActiveGitHubContext();

  if (options?.verifyPrivate) {
    const repoInfo = await getVastAllianceRepository(ctx.owner, ctx.token);
    if (!repoInfo) {
      const err = new Error(
        `Private repository "${DATA_REPO_NAME}" does not exist under @${ctx.owner}. Please provision it in Admin Settings.`
      );
      (err as unknown as { status: number }).status = 503;
      throw err;
    }
    if (!repoInfo.private) {
      const err = new Error(
        `Repository "${DATA_REPO_NAME}" is not private. Biodata storage is blocked until the repository is private.`
      );
      (err as unknown as { status: number }).status = 403;
      throw err;
    }
    return {
      token: ctx.token,
      owner: repoInfo.owner.login,
      repo: DATA_REPO_NAME,
      repoId: repoInfo.id,
      branch: repoInfo.default_branch || ctx.branch,
    };
  }

  return {
    token: ctx.token,
    owner: ctx.owner,
    repo: DATA_REPO_NAME,
    repoId: ctx.repoId,
    branch: ctx.branch,
  };
}

/**
 * Upload a single file to GitHub via the Contents API.
 * If the file already exists (sha provided), replaces it.
 */
export async function uploadFileToGitHub(
  config: GitHubConfig,
  filePath: string,
  base64Content: string,
  commitMessage: string,
  existingSha?: string
): Promise<GitHubUploadResult> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}`;

  const body: Record<string, unknown> = {
    message: commitMessage,
    content: base64Content,
    branch: config.branch,
  };

  if (existingSha) {
    body.sha = existingSha;
  }

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    const rateRemaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 401) {
      const store = getGitHubConnectionStore();
      const conn = await store.getConnection();
      if (conn) {
        await store.saveConnection({
          ...conn,
          status: "REVOKED",
          updatedAt: new Date().toISOString(),
        });
      }
      const err = new Error("GitHub authorization expired or revoked. Please reconnect GitHub in Admin Settings.");
      (err as unknown as { status: number }).status = 401;
      throw err;
    }
    if (response.status === 429 || (response.status === 403 && rateRemaining === "0")) {
      const err = new Error("GitHub API rate limit exceeded. Please retry later.");
      (err as unknown as { status: number }).status = 429;
      throw err;
    }
    if (response.status === 403) {
      const err = new Error("GitHub API permissions insufficient or rate limit exceeded.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }
    if (response.status === 422) {
      const err = new Error(`GitHub API error (422): ${errorBody}`);
      (err as unknown as { status: number }).status = 422;
      throw err;
    }
    throw new Error(
      `GitHub upload failed for ${filePath}: HTTP ${response.status} – ${errorBody}`
    );
  }

  const data = await response.json();
  return {
    path: data.content.path,
    sha: data.content.sha,
    htmlUrl: data.content.html_url,
  };
}

/**
 * Check whether a file already exists in GitHub and return its SHA if so.
 */
export async function getGitHubFileSha(
  config: GitHubConfig,
  filePath: string
): Promise<string | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}?ref=${encodeURIComponent(config.branch)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (response.status === 404) return null;
  if (!response.ok) return null;

  const data = await response.json();
  return data.sha ?? null;
}

/**
 * Delete a file from GitHub via the Contents API (used for partial upload rollback).
 */
export async function deleteFileFromGitHub(
  config: GitHubConfig,
  filePath: string,
  sha: string,
  commitMessage: string
): Promise<boolean> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}`;

  const response = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      message: commitMessage,
      sha,
      branch: config.branch,
    }),
  });

  return response.ok;
}

/**
 * Upload multiple seeker biodata files into `YVSApps_Data_VastAlliance/appData/{submissionId}/`.
 * Files are named: `{submissionId}-{n}.{ext}`.
 * Test submissions go under `appData/test/{submissionId}/`.
 *
 * On partial upload failure, rolls back previously uploaded files in this batch
 * and throws GitHubPartialUploadError so the submission stays recoverable.
 */
export async function uploadSeekerDocumentsToGitHub(
  submissionId: string,
  files: Array<{
    name: string;
    mimeType: string;
    size: number;
    base64Content: string;
  }>,
  options?: { isTest?: boolean; verifyPrivateRepo?: boolean }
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
  const config = await getGitHubConfig({
    verifyPrivate: options?.verifyPrivateRepo ?? true,
  });
  const folderPath = options?.isTest
    ? `appData/test/${submissionId}`
    : `appData/${submissionId}`;

  const results: Array<{
    originalFileName: string;
    storedFileName: string;
    githubPath: string;
    mimeType: string;
    fileSize: number;
    fileIndex: number;
    uploadedAt: string;
  }> = [];

  const uploadedRecords: Array<{ path: string; sha: string }> = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = getFileExtension(file.name, file.mimeType);
    const storedFileName = `${submissionId}-${i + 1}${ext}`;
    const githubPath = `${folderPath}/${storedFileName}`;

    try {
      const existingSha = await getGitHubFileSha(config, githubPath);

      const uploaded = await uploadFileToGitHub(
        config,
        githubPath,
        file.base64Content,
        `chore: upload seeker biodata ${submissionId} file ${i + 1}`,
        existingSha ?? undefined
      );

      uploadedRecords.push({ path: uploaded.path || githubPath, sha: uploaded.sha });

      results.push({
        originalFileName: file.name,
        storedFileName,
        githubPath,
        mimeType: file.mimeType,
        fileSize: file.size,
        fileIndex: i + 1,
        uploadedAt: new Date().toISOString(),
      });
    } catch (err) {
      const cleanedUpPaths: string[] = [];
      for (const prev of uploadedRecords) {
        try {
          const deleted = await deleteFileFromGitHub(
            config,
            prev.path,
            prev.sha,
            `chore: rollback partial upload for ${submissionId}`
          );
          if (deleted) {
            cleanedUpPaths.push(prev.path);
          }
        } catch {
          // Best-effort rollback
        }
      }

      const status = (err as { status?: number }).status || 502;
      throw new GitHubPartialUploadError(
        `Upload failed at file ${i + 1} (${file.name}): ${(err as Error).message}`,
        uploadedRecords.map((r) => r.path),
        cleanedUpPaths,
        status
      );
    }
  }

  return {
    files: results,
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
 * Upload an admin configuration image (bride/groom selection image) to GitHub under `/appData/config/`.
 */
export async function uploadConfigImageToGitHub(
  fileName: string,
  base64Content: string
): Promise<string> {
  const config = await getGitHubConfig({ verifyPrivate: true });
  const filePath = `appData/config/${fileName}`;

  const existingSha = await getGitHubFileSha(config, filePath);

  await uploadFileToGitHub(
    config,
    filePath,
    base64Content,
    `chore: update VastAlliance config image ${fileName}`,
    existingSha ?? undefined
  );

  return filePath;
}

/**
 * Fetch raw binary content from the private GitHub repository using server-side credentials.
 */
export async function fetchGitHubFileContent(
  filePath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const config = await getGitHubConfig();
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}?ref=${encodeURIComponent(config.branch)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github.raw+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    if (response.status === 401) {
      const err = new Error("GitHub authorization expired or revoked.");
      (err as unknown as { status: number }).status = 401;
      throw err;
    }
    const rateRemaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 429 || (response.status === 403 && rateRemaining === "0")) {
      const err = new Error("GitHub API rate limit exceeded.");
      (err as unknown as { status: number }).status = 429;
      throw err;
    }
    const err = new Error(`GitHub API error: ${response.status}`);
    (err as unknown as { status: number }).status = 502;
    throw err;
  }

  const arrayBuffer = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: detectContentTypeFromPath(filePath),
  };
}

/**
 * Get a served URL for a private GitHub file via our authenticated proxy endpoint.
 */
export function getGitHubContentProxyUrl(githubPath: string): string {
  return `/api/github-content?path=${encodeURIComponent(githubPath)}`;
}

function getFileExtension(fileName: string, mimeType: string): string {
  const nameParts = fileName.split(".");
  if (nameParts.length > 1) {
    return `.${nameParts[nameParts.length - 1].toLowerCase()}`;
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

function detectContentTypeFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
  };
  return map[ext || ""] || "application/octet-stream";
}
