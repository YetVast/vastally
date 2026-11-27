/**
 * VastAlliance — GitHub Storage Authorization & `YVSApps_Data_VastAlliance` Provisioning
 *
 * Follows the established Yet Vast Solutions (YVS) GitHub OAuth & dedicated data
 * repository convention used across YAI Studio and Cogmit:
 * - Separate from Yet Vast Auth user identity; requests GitHub `repo` scope.
 * - Canonical dedicated repository name: `YVSApps_Data_VastAlliance`.
 * - Administrator connects their GitHub account once; encrypted token + repository
 *   metadata (owner, repo, repoId, isPrivate, defaultBranch) are stored server-side.
 * - Never hardcodes a GitHub username or personal access token.
 * - Never exposes tokens to browser-side code.
 */
import crypto from "crypto";
import type { NextRequest } from "next/server";
import { getGitHubConnectionStore } from "@/lib/db";
import { decryptGitHubToken, encryptGitHubToken } from "@/lib/github/credential-vault";
import { resolveAppOrigin } from "@/lib/auth/oauth";
import type { GitHubConnectionRecord, GitHubConnectionStatusDto } from "@/types/seeker";

export const DATA_REPO_NAME = "YVSApps_Data_VastAlliance" as const;
export const GITHUB_OAUTH_STATE_COOKIE = "va_gh_oauth_state" as const;
const API_BASE = "https://api.github.com";

export interface GitHubUser {
  login: string;
  id: number;
  name?: string;
}

export interface GitHubRepoInfo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  html_url: string;
  owner: { login: string };
}

export function generateOAuthState(): string {
  return crypto.randomBytes(16).toString("hex");
}

function getGitHubOAuthCredentials(request?: NextRequest) {
  const clientId =
    process.env.VASTALLIANCE_GITHUB_CLIENT_ID || process.env.GITHUB_CLIENT_ID;
  const clientSecret =
    process.env.VASTALLIANCE_GITHUB_CLIENT_SECRET || process.env.GITHUB_CLIENT_SECRET;

  if (!clientId || !clientId.trim()) {
    throw new Error(
      "GITHUB_CLIENT_ID (or VASTALLIANCE_GITHUB_CLIENT_ID) is not configured."
    );
  }
  if (!clientSecret || !clientSecret.trim()) {
    throw new Error(
      "GITHUB_CLIENT_SECRET (or VASTALLIANCE_GITHUB_CLIENT_SECRET) is not configured."
    );
  }

  let baseOrigin = "http://localhost:3000";
  try {
    const reqOrigin = request ? new URL(request.url).origin : undefined;
    baseOrigin = resolveAppOrigin(reqOrigin);
  } catch {
    if (request) {
      baseOrigin = new URL(request.url).origin;
    }
  }

  const callbackUri =
    process.env.VASTALLIANCE_GITHUB_CALLBACK_URI ||
    `${baseOrigin}/api/auth/github/callback`;

  return {
    clientId: clientId.trim(),
    clientSecret: clientSecret.trim(),
    callbackUri,
  };
}

function githubHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "VastAlliance/0.1.0",
    "Content-Type": "application/json",
  };
}

/**
 * Build the GitHub OAuth authorization URL requesting `repo` scope.
 */
export function buildGitHubAuthUrl(state: string, request?: NextRequest): string {
  const { clientId, callbackUri } = getGitHubOAuthCredentials(request);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callbackUri);
  url.searchParams.set("scope", "repo");
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");
  return url.toString();
}

/**
 * Exchange an OAuth authorization code for a GitHub access token.
 */
export async function exchangeGitHubCode(
  code: string,
  request?: NextRequest
): Promise<string> {
  const { clientId, clientSecret, callbackUri } = getGitHubOAuthCredentials(request);

  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: callbackUri,
    }).toString(),
  });

  if (!response.ok) {
    throw new Error(`GitHub OAuth token exchange failed: HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (data.error || !data.access_token) {
    throw new Error(
      `GitHub OAuth error: ${data.error ?? "missing_token"} — ${data.error_description ?? ""}`
    );
  }

  return data.access_token;
}

/**
 * Fetch the authenticated GitHub user for the given token.
 */
export async function getGitHubUser(token: string): Promise<GitHubUser> {
  const response = await fetch(`${API_BASE}/user`, {
    headers: githubHeaders(token),
    cache: "no-store",
  });

  if (response.status === 401) {
    const err = new Error("GitHub authorization has expired or been revoked.");
    (err as unknown as { status: number }).status = 401;
    throw err;
  }
  if (response.status === 403 || response.status === 429) {
    const err = new Error("GitHub API rate limit exceeded or insufficient permissions.");
    (err as unknown as { status: number }).status = response.status;
    throw err;
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch GitHub user: HTTP ${response.status}`);
  }

  const data = (await response.json()) as GitHubUser;
  return {
    login: data.login,
    id: data.id,
    name: data.name,
  };
}

/**
 * Fetch metadata for `owner/YVSApps_Data_VastAlliance`. Returns null if 404.
 */
export async function getVastAllianceRepository(
  owner: string,
  token: string
): Promise<GitHubRepoInfo | null> {
  const url = `${API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(DATA_REPO_NAME)}`;
  const response = await fetch(url, {
    headers: githubHeaders(token),
    cache: "no-store",
  });

  if (response.status === 404) return null;
  if (response.status === 401) {
    const err = new Error("GitHub authorization expired or revoked.");
    (err as unknown as { status: number }).status = 401;
    throw err;
  }
  if (response.status === 403 || response.status === 429) {
    const err = new Error("GitHub repository access forbidden or rate limited.");
    (err as unknown as { status: number }).status = response.status;
    throw err;
  }
  if (!response.ok) {
    throw new Error(`Failed to inspect repository ${DATA_REPO_NAME}: HTTP ${response.status}`);
  }

  return (await response.json()) as GitHubRepoInfo;
}

/**
 * Create private `YVSApps_Data_VastAlliance` repository under the authenticated GitHub user.
 */
export async function createVastAllianceRepository(
  token: string
): Promise<GitHubRepoInfo> {
  const response = await fetch(`${API_BASE}/user/repos`, {
    method: "POST",
    headers: githubHeaders(token),
    body: JSON.stringify({
      name: DATA_REPO_NAME,
      private: true,
      auto_init: true,
      description:
        "Private biodata & configuration storage managed by VastAlliance (Yet Vast Solutions)",
    }),
  });

  if (response.status === 401) {
    const err = new Error("GitHub authorization expired or revoked.");
    (err as unknown as { status: number }).status = 401;
    throw err;
  }
  if (response.status === 403 || response.status === 429) {
    const err = new Error("Insufficient GitHub permissions or rate limit exceeded while creating repository.");
    (err as unknown as { status: number }).status = response.status;
    throw err;
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to create repository ${DATA_REPO_NAME}: HTTP ${response.status} — ${text}`);
  }

  return (await response.json()) as GitHubRepoInfo;
}

/**
 * Persist an administrator's connected GitHub OAuth account & token (AES-256-GCM encrypted).
 */
export async function storeAdminGitHubConnection(params: {
  yvUserId: string;
  token: string;
  githubUser: GitHubUser;
  repo?: GitHubRepoInfo | null;
}): Promise<GitHubConnectionRecord> {
  const store = getGitHubConnectionStore();
  const existing = await store.getConnection();
  const now = new Date().toISOString();

  const record: GitHubConnectionRecord = {
    id: "github_storage",
    githubLogin: params.githubUser.login,
    githubUserId: params.githubUser.id,
    ...(params.githubUser.name ? { githubName: params.githubUser.name } : {}),
    repoName: DATA_REPO_NAME,
    ...(params.repo
      ? {
          repoId: params.repo.id,
          repoFullName: params.repo.full_name,
          isPrivate: params.repo.private,
          defaultBranch: params.repo.default_branch,
        }
      : {}),
    encryptedToken: encryptGitHubToken(params.token),
    connectedByYvUserId: params.yvUserId,
    connectedAt: existing?.connectedAt || now,
    updatedAt: now,
    status: "CONNECTED",
  };

  await store.saveConnection(record);
  return record;
}

export async function disconnectAdminGitHub(): Promise<void> {
  const store = getGitHubConnectionStore();
  await store.deleteConnection();
}

/**
 * Resolve active server-side GitHub credentials + `YVSApps_Data_VastAlliance` repository context.
 * Priority:
 * 1. Persisted OAuth connection in `IGitHubConnectionStore` (decrypted server-side).
 * 2. Optional server-only `GITHUB_PAT` env fallback (resolving owner dynamically via `/user`, never hardcoded).
 */
export async function resolveActiveGitHubContext(): Promise<{
  token: string;
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  authSource: "oauth" | "env_pat";
}> {
  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();

  if (conn && conn.status === "CONNECTED") {
    const token = decryptGitHubToken(conn.encryptedToken);
    if (!token) {
      const err = new Error("Stored GitHub token could not be decrypted. Please reconnect GitHub in Admin Settings.");
      (err as unknown as { status: number }).status = 401;
      throw err;
    }
    return {
      token,
      owner: conn.githubLogin,
      repo: DATA_REPO_NAME,
      repoId: conn.repoId,
      branch: conn.defaultBranch || process.env.GITHUB_REPO_BRANCH || "main",
      authSource: "oauth",
    };
  }

  const envPat = process.env.GITHUB_PAT?.trim();
  if (envPat) {
    const ownerFromEnv = process.env.GITHUB_REPO_OWNER?.trim();
    const owner = ownerFromEnv || (await getGitHubUser(envPat)).login;
    return {
      token: envPat,
      owner,
      repo: DATA_REPO_NAME,
      branch: process.env.GITHUB_REPO_BRANCH || "main",
      authSource: "env_pat",
    };
  }

  const err = new Error(
    "GitHub storage is not connected. An administrator must connect their GitHub account and provision YVSApps_Data_VastAlliance in Admin Settings."
  );
  (err as unknown as { status: number }).status = 503;
  throw err;
}

/**
 * Inspect and verify the current GitHub connection and `YVSApps_Data_VastAlliance` repository state.
 * Never returns plaintext tokens.
 */
export async function checkGitHubConnectionStatus(): Promise<GitHubConnectionStatusDto> {
  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();

  let token: string | null = null;
  let storedLogin: string | undefined;
  let storedUserId: number | undefined;
  let authSource: "oauth" | "env_pat" | undefined;

  if (conn && conn.status !== "DISCONNECTED") {
    if (conn.status === "EXPIRED" || conn.status === "REVOKED") {
      return {
        connected: false,
        authSource: "oauth",
        githubLogin: conn.githubLogin,
        githubUserId: conn.githubUserId,
        repoName: DATA_REPO_NAME,
        repoId: conn.repoId,
        repoFullName: conn.repoFullName,
        repoExists: Boolean(conn.repoId),
        repoPrivate: Boolean(conn.isPrivate),
        repoOwnerMatch: false,
        defaultBranch: conn.defaultBranch,
        connectionStatus: conn.status,
        connectedAt: conn.connectedAt,
        error: "GitHub authorization expired or was revoked. Please reconnect GitHub.",
      };
    }
    token = decryptGitHubToken(conn.encryptedToken);
    storedLogin = conn.githubLogin;
    storedUserId = conn.githubUserId;
    authSource = "oauth";
  } else if (process.env.GITHUB_PAT?.trim()) {
    token = process.env.GITHUB_PAT.trim();
    authSource = "env_pat";
  }

  if (!token) {
    return {
      connected: false,
      repoName: DATA_REPO_NAME,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "NOT_CONNECTED",
    };
  }

  try {
    const ghUser = await getGitHubUser(token);
    const owner = storedLogin || ghUser.login;
    const repo = await getVastAllianceRepository(owner, token);

    if (!repo) {
      return {
        connected: true,
        authSource,
        githubLogin: ghUser.login,
        githubUserId: storedUserId || ghUser.id,
        repoName: DATA_REPO_NAME,
        repoExists: false,
        repoPrivate: false,
        repoOwnerMatch: true,
        connectionStatus: "REPO_MISSING",
        connectedAt: conn?.connectedAt,
      };
    }

    const ownerMatch = repo.owner.login.toLowerCase() === ghUser.login.toLowerCase();

    // Update persisted repo metadata if OAuth connected
    if (conn) {
      await store.saveConnection({
        ...conn,
        githubLogin: ghUser.login,
        githubUserId: ghUser.id,
        repoId: repo.id,
        repoFullName: repo.full_name,
        isPrivate: repo.private,
        defaultBranch: repo.default_branch,
        updatedAt: new Date().toISOString(),
        status: "CONNECTED",
      });
    }

    if (!repo.private) {
      return {
        connected: true,
        authSource,
        githubLogin: ghUser.login,
        githubUserId: ghUser.id,
        repoName: DATA_REPO_NAME,
        repoId: repo.id,
        repoFullName: repo.full_name,
        repoExists: true,
        repoPrivate: false,
        repoOwnerMatch: ownerMatch,
        defaultBranch: repo.default_branch,
        connectionStatus: "REPO_PUBLIC",
        connectedAt: conn?.connectedAt,
        error: `Repository ${DATA_REPO_NAME} exists but is public. It must be private.`,
      };
    }

    return {
      connected: true,
      authSource,
      githubLogin: ghUser.login,
      githubUserId: ghUser.id,
      repoName: DATA_REPO_NAME,
      repoId: repo.id,
      repoFullName: repo.full_name,
      repoExists: true,
      repoPrivate: true,
      repoOwnerMatch: ownerMatch,
      defaultBranch: repo.default_branch,
      connectionStatus: ownerMatch ? "READY" : "ERROR",
      connectedAt: conn?.connectedAt,
      ...(ownerMatch ? {} : { error: "Repository owner mismatch." }),
    };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401 && conn) {
      await store.saveConnection({
        ...conn,
        status: "REVOKED",
        updatedAt: new Date().toISOString(),
      });
      return {
        connected: false,
        authSource,
        githubLogin: conn.githubLogin,
        githubUserId: conn.githubUserId,
        repoName: DATA_REPO_NAME,
        repoExists: Boolean(conn.repoId),
        repoPrivate: Boolean(conn.isPrivate),
        repoOwnerMatch: false,
        connectionStatus: "REVOKED",
        connectedAt: conn.connectedAt,
        error: (err as Error).message,
      };
    }
    return {
      connected: true,
      authSource,
      githubLogin: storedLogin,
      githubUserId: storedUserId,
      repoName: DATA_REPO_NAME,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: (err as Error).message,
    };
  }
}

/**
 * Provision (verify existing or create private) `YVSApps_Data_VastAlliance` repository.
 */
export async function provisionVastAllianceRepository(): Promise<{
  alreadyExists: boolean;
  repository: GitHubRepoInfo;
}> {
  const ctx = await resolveActiveGitHubContext();
  const ghUser = await getGitHubUser(ctx.token);

  const existing = await getVastAllianceRepository(ghUser.login, ctx.token);
  if (existing) {
    if (!existing.private) {
      const err = new Error(
        `Repository ${DATA_REPO_NAME} exists under @${ghUser.login} but is NOT private. VastAlliance biodata storage requires a private repository.`
      );
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const store = getGitHubConnectionStore();
    const conn = await store.getConnection();
    if (conn) {
      await store.saveConnection({
        ...conn,
        githubLogin: ghUser.login,
        githubUserId: ghUser.id,
        repoId: existing.id,
        repoFullName: existing.full_name,
        isPrivate: existing.private,
        defaultBranch: existing.default_branch,
        updatedAt: new Date().toISOString(),
        status: "CONNECTED",
      });
    }

    return { alreadyExists: true, repository: existing };
  }

  const created = await createVastAllianceRepository(ctx.token);
  const verified = await getVastAllianceRepository(ghUser.login, ctx.token);

  if (
    !verified ||
    !verified.private ||
    verified.owner.login.toLowerCase() !== ghUser.login.toLowerCase()
  ) {
    throw new Error(
      `Repository ${DATA_REPO_NAME} creation succeeded but post-creation privacy/ownership verification failed.`
    );
  }

  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();
  if (conn) {
    await store.saveConnection({
      ...conn,
      githubLogin: ghUser.login,
      githubUserId: ghUser.id,
      repoId: verified.id,
      repoFullName: verified.full_name,
      isPrivate: verified.private,
      defaultBranch: verified.default_branch,
      updatedAt: new Date().toISOString(),
      status: "CONNECTED",
    });
  }

  return { alreadyExists: false, repository: verified };
}
