/**
 * VastAlliance — Central Yet Vast Auth GitHub Storage Adapter & Repository Provisioning
 *
 * All GitHub OAuth / GitHub App authorization, consent, encryption, and token custody
 * live strictly inside Yet Vast Auth (`auth.yetvast.com`). VastAlliance retains only
 * non-secret tenant binding metadata (`grantId`, `repoName`, `repoOwner`, `branch`)
 * and consumes `@yetvast/github-storage` with credentials brokered server-to-server.
 *
 * Target repository remains strictly: `YVSApps_Data_VastAlliance`.
 */
import {
  createVastAllianceAuthClient,
  resolveTrustedAppOrigin,
} from "@/lib/auth/oauth";
import { getGitHubConnectionStore } from "@/lib/db";
import type { GitHubConnectionRecord, GitHubConnectionStatusDto } from "@/types/seeker";
import {
  createYetVastCredentialProvider,
  GitHubStorageClient,
  type GitHubRepositoryInfo,
  type GitHubStorageError,
} from "@yetvast/github-storage";

export const DATA_REPO_NAME = "YVSApps_Data_VastAlliance" as const;

export interface GitHubContextMetadata {
  grantId: string;
  owner: string;
  repo: typeof DATA_REPO_NAME;
  repoId?: number;
  branch: string;
  client: GitHubStorageClient;
}

function mapAuthMechanismToDtoSource(
  authMechanism?: string,
): GitHubConnectionStatusDto["authSource"] {
  if (authMechanism === "github_app_installation") {
    return "yetvast_central_github_app";
  }
  return "yetvast_central_oauth";
}

/**
 * Creates a `@yetvast/github-storage` client backed by Yet Vast Auth's
 * server-to-server delegated token broker. No raw tokens are stored in VastAlliance.
 */
export function createVastAllianceGitHubClient(options?: {
  grantId?: string | undefined;
  requestOrigin?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}): GitHubStorageClient {
  const { authClient } = createVastAllianceAuthClient({
    ...(options?.requestOrigin ? { requestOrigin: options.requestOrigin } : {}),
  });

  const credentialProvider = createYetVastCredentialProvider({
    authClient,
    ...(options?.grantId ? { grantId: options.grantId } : {}),
    async resolveGrantContext() {
      if (options?.grantId) {
        return { grantId: options.grantId };
      }
      const conn = await getGitHubConnectionStore().getConnection();
      if (conn && conn.status === "CONNECTED" && conn.grantId) {
        return { grantId: conn.grantId };
      }
      return {};
    },
    async onCredentialFailure(err: GitHubStorageError) {
      const store = getGitHubConnectionStore();
      const conn = await store.getConnection();
      if (conn) {
        await store.saveConnection({
          ...conn,
          status: err.status === 401 ? "EXPIRED" : "REVOKED",
          statusReason: err.code,
          updatedAt: new Date().toISOString(),
        });
      }
    },
  });

  return new GitHubStorageClient({
    credentialProvider,
    userAgent: "VastAlliance/0.1.0",
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
}

/**
 * Initiates central Yet Vast Auth GitHub storage consent (`app_delegated` mode)
 * for an authenticated VastAlliance ADMIN user.
 */
export async function initiateCentralGitHubStorageConnect(params: {
  adminYvUserId: string;
  requestOrigin?: string | undefined;
}): Promise<{ connectUrl: string; intentId: string; expiresAt: string }> {
  const { authClient } = createVastAllianceAuthClient({
    ...(params.requestOrigin ? { requestOrigin: params.requestOrigin } : {}),
  });
  const origin = await resolveTrustedAppOrigin(params.requestOrigin);
  const returnTo = `${origin}/admin/settings`;
  const intent = await authClient.createGitHubStorageConnectIntent({
    initiatorYvUserId: params.adminYvUserId,
    returnTo,
    targetRepoName: DATA_REPO_NAME,
  });
  return {
    connectUrl: intent.connectUrl,
    intentId: intent.intentId,
    expiresAt: intent.expiresAt,
  };
}

/**
 * Verifies a newly returned `grantId` directly with Yet Vast Auth server-to-server
 * (never trusting query params without server verification) and saves non-secret
 * repository binding metadata locally.
 */
export async function syncConnectedGitHubGrant(params: {
  grantId?: string | undefined;
  adminYvUserId: string;
  requestOrigin?: string | undefined;
}): Promise<GitHubConnectionRecord> {
  const { authClient } = createVastAllianceAuthClient({
    ...(params.requestOrigin ? { requestOrigin: params.requestOrigin } : {}),
  });

  const centralStatus = await authClient.getGitHubStorageStatus({
    ...(params.grantId ? { grantId: params.grantId } : {}),
  });

  if (!centralStatus.connected || !centralStatus.grant || centralStatus.grant.status !== "ACTIVE") {
    const err = new Error(
      "Central GitHub storage grant could not be verified as active. Please reconnect GitHub.",
    );
    (err as unknown as { status: number }).status = 401;
    throw err;
  }

  const grant = centralStatus.grant;
  const store = getGitHubConnectionStore();
  const existing = await store.getConnection();
  const now = new Date().toISOString();

  let repoInfo: GitHubRepositoryInfo | null = null;
  try {
    const client = createVastAllianceGitHubClient({
      grantId: grant.grantId,
      requestOrigin: params.requestOrigin,
    });
    repoInfo = await client.getRepository(grant.githubLogin, DATA_REPO_NAME);
  } catch {
    repoInfo = null;
  }

  const record: GitHubConnectionRecord = {
    id: "github_storage",
    grantId: grant.grantId,
    githubLogin: grant.githubLogin,
    githubUserId: grant.githubAccountId,
    repoName: DATA_REPO_NAME,
    ...(repoInfo
      ? {
          repoId: repoInfo.id,
          repoFullName: repoInfo.fullName,
          isPrivate: repoInfo.private,
          defaultBranch: repoInfo.defaultBranch,
        }
      : existing?.repoId !== undefined
        ? {
            repoId: existing.repoId,
            repoFullName: existing.repoFullName,
            isPrivate: existing.isPrivate,
            defaultBranch: existing.defaultBranch,
          }
        : {}),
    connectedByYvUserId: grant.yvUserId || params.adminYvUserId,
    connectedAt: existing?.connectedAt || grant.createdAt || now,
    updatedAt: now,
    status: "CONNECTED",
  };

  await store.saveConnection(record);
  return record;
}

/**
 * Disconnects VastAlliance GitHub storage: revokes grant centrally on Yet Vast Auth
 * and clears non-secret tenant binding metadata locally.
 */
export async function disconnectAdminGitHub(requestOrigin?: string): Promise<void> {
  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();
  const { authClient } = createVastAllianceAuthClient({
    ...(requestOrigin ? { requestOrigin: requestOrigin } : {}),
  });

  let grantIdToRevoke = conn?.grantId;
  if (!grantIdToRevoke) {
    try {
      const centralStatus = await authClient.getGitHubStorageStatus();
      grantIdToRevoke = centralStatus.grant?.grantId;
    } catch {
      grantIdToRevoke = undefined;
    }
  }

  if (grantIdToRevoke) {
    await authClient.revokeGitHubStorageGrant({
      grantId: grantIdToRevoke,
      reason: "disconnected_by_vastalliance_admin",
    });
  }

  await store.deleteConnection();
}

/**
 * Resolves active delegated GitHub storage context for server-side uploads/downloads
 * (including offline seeker biodata submissions when admin is not signed in).
 */
export async function resolveActiveGitHubContext(
  requestOrigin?: string,
): Promise<GitHubContextMetadata> {
  const store = getGitHubConnectionStore();
  let conn = await store.getConnection();

  if (conn && (conn.status === "EXPIRED" || conn.status === "REVOKED")) {
    const err = new Error(
      "GitHub storage authorization has expired or been revoked. An administrator must reconnect GitHub in Admin Settings.",
    );
    (err as unknown as { status: number }).status = conn.status === "EXPIRED" ? 401 : 403;
    throw err;
  }

  if (!conn || conn.status !== "CONNECTED" || !conn.grantId) {
    try {
      const { authClient } = createVastAllianceAuthClient({
        ...(requestOrigin ? { requestOrigin: requestOrigin } : {}),
      });
      const central = await authClient.getGitHubStorageStatus();
      if (central.connected && central.grant && central.grant.status === "ACTIVE") {
        const now = new Date().toISOString();
        const synced: GitHubConnectionRecord = {
          id: "github_storage",
          grantId: central.grant.grantId,
          githubLogin: central.grant.githubLogin,
          githubUserId: central.grant.githubAccountId,
          repoName: DATA_REPO_NAME,
          connectedByYvUserId: central.grant.yvUserId,
          connectedAt: central.grant.createdAt || now,
          updatedAt: now,
          status: "CONNECTED",
        };
        await store.saveConnection(synced);
        conn = synced;
      } else if (
        central.grant &&
        (central.grant.status === "REVOKED" || central.grant.status === "EXPIRED")
      ) {
        const err = new Error(
          `Central GitHub storage grant is ${central.grant.status.toLowerCase()}. An administrator must reconnect GitHub in Admin Settings.`,
        );
        (err as unknown as { status: number }).status =
          central.grant.status === "EXPIRED" ? 401 : 403;
        throw err;
      }
    } catch (err) {
      if (
        (err as { status?: number })?.status === 401 ||
        (err as { status?: number })?.status === 403
      ) {
        throw err;
      }
    }
  }

  if (!conn || conn.status !== "CONNECTED" || !conn.grantId) {
    const err = new Error(
      "GitHub storage is not connected. An administrator must authorize GitHub storage in Admin Settings.",
    );
    (err as unknown as { status: number }).status = 503;
    throw err;
  }

  return {
    grantId: conn.grantId,
    owner: conn.githubLogin,
    repo: DATA_REPO_NAME,
    repoId: conn.repoId,
    branch: conn.defaultBranch || process.env.GITHUB_REPO_BRANCH || "main",
    client: createVastAllianceGitHubClient({ grantId: conn.grantId, requestOrigin }),
  };
}

/**
 * Inspects and verifies the current central GitHub grant and `YVSApps_Data_VastAlliance`
 * repository state without returning or locally persisting any secret credentials.
 */
export async function checkGitHubConnectionStatus(
  requestOrigin?: string,
): Promise<GitHubConnectionStatusDto> {
  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();
  const { authClient } = createVastAllianceAuthClient({
    ...(requestOrigin ? { requestOrigin: requestOrigin } : {}),
  });

  let centralStatus;
  try {
    centralStatus = await authClient.getGitHubStorageStatus({
      ...(conn?.grantId ? { grantId: conn.grantId } : {}),
    });
  } catch (err) {
    return {
      connected: false,
      repoName: DATA_REPO_NAME,
      repoExists: Boolean(conn?.repoId),
      repoPrivate: Boolean(conn?.isPrivate),
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: err instanceof Error ? err.message : "Could not verify central GitHub grant status.",
    };
  }

  if (!centralStatus.grant) {
    return {
      connected: false,
      repoName: DATA_REPO_NAME,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "NOT_CONNECTED",
    };
  }

  const grant = centralStatus.grant;
  if (grant.status === "EXPIRED" || grant.status === "REVOKED") {
    if (conn) {
      await store.saveConnection({
        ...conn,
        status: grant.status,
        statusReason: grant.statusReason,
        updatedAt: new Date().toISOString(),
      });
    }
    return {
      connected: false,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName: DATA_REPO_NAME,
      repoId: conn?.repoId,
      repoFullName: conn?.repoFullName,
      repoExists: Boolean(conn?.repoId),
      repoPrivate: Boolean(conn?.isPrivate),
      repoOwnerMatch: false,
      defaultBranch: conn?.defaultBranch,
      connectionStatus: grant.status,
      connectedAt: grant.createdAt,
      error: "GitHub storage authorization expired or was revoked. Please reconnect GitHub.",
    };
  }

  if (!centralStatus.connected || grant.status !== "ACTIVE") {
    return {
      connected: false,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName: DATA_REPO_NAME,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: grant.statusReason || "GitHub storage grant is not active.",
    };
  }

  try {
    const client = createVastAllianceGitHubClient({ grantId: grant.grantId, requestOrigin });
    const repo = await client.getRepository(grant.githubLogin, DATA_REPO_NAME);

    if (!repo) {
      await store.saveConnection({
        id: "github_storage",
        grantId: grant.grantId,
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName: DATA_REPO_NAME,
        connectedByYvUserId: grant.yvUserId,
        connectedAt: conn?.connectedAt || grant.createdAt,
        updatedAt: new Date().toISOString(),
        status: "CONNECTED",
      });
      return {
        connected: true,
        grantId: grant.grantId,
        authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName: DATA_REPO_NAME,
        repoExists: false,
        repoPrivate: false,
        repoOwnerMatch: true,
        connectionStatus: "REPO_MISSING",
        connectedAt: conn?.connectedAt || grant.createdAt,
      };
    }

    const ownerMatch = repo.ownerLogin.toLowerCase() === grant.githubLogin.toLowerCase();

    await store.saveConnection({
      id: "github_storage",
      grantId: grant.grantId,
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName: DATA_REPO_NAME,
      repoId: repo.id,
      repoFullName: repo.fullName,
      isPrivate: repo.private,
      defaultBranch: repo.defaultBranch,
      connectedByYvUserId: grant.yvUserId,
      connectedAt: conn?.connectedAt || grant.createdAt,
      updatedAt: new Date().toISOString(),
      status: "CONNECTED",
    });

    if (!repo.private) {
      return {
        connected: true,
        grantId: grant.grantId,
        authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName: DATA_REPO_NAME,
        repoId: repo.id,
        repoFullName: repo.fullName,
        repoExists: true,
        repoPrivate: false,
        repoOwnerMatch: ownerMatch,
        defaultBranch: repo.defaultBranch,
        connectionStatus: "REPO_PUBLIC",
        connectedAt: conn?.connectedAt || grant.createdAt,
        error: `Repository ${DATA_REPO_NAME} exists but is public. It must be private.`,
      };
    }

    return {
      connected: true,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName: DATA_REPO_NAME,
      repoId: repo.id,
      repoFullName: repo.fullName,
      repoExists: true,
      repoPrivate: true,
      repoOwnerMatch: ownerMatch,
      defaultBranch: repo.defaultBranch,
      connectionStatus: ownerMatch ? "READY" : "ERROR",
      connectedAt: conn?.connectedAt || grant.createdAt,
      ...(ownerMatch ? {} : { error: "Repository owner mismatch." }),
    };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403) {
      return {
        connected: false,
        grantId: grant.grantId,
        authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName: DATA_REPO_NAME,
        repoExists: Boolean(conn?.repoId),
        repoPrivate: Boolean(conn?.isPrivate),
        repoOwnerMatch: false,
        connectionStatus: status === 401 ? "EXPIRED" : "REVOKED",
        connectedAt: conn?.connectedAt || grant.createdAt,
        error: err instanceof Error ? err.message : "GitHub authorization error.",
      };
    }
    return {
      connected: true,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName: DATA_REPO_NAME,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: err instanceof Error ? err.message : "Failed to inspect GitHub repository.",
    };
  }
}

/**
 * Provision (verify existing or create private) `YVSApps_Data_VastAlliance` repository
 * using `@yetvast/github-storage` and the centrally authorized administrator grant.
 */
export async function provisionVastAllianceRepository(requestOrigin?: string): Promise<{
  alreadyExists: boolean;
  repository: GitHubRepositoryInfo;
}> {
  const ctx = await resolveActiveGitHubContext(requestOrigin);
  const result = await ctx.client.ensurePrivateRepository({
    name: DATA_REPO_NAME,
    expectedOwner: ctx.owner,
    autoInit: true,
    description: "Private biodata & configuration storage managed by VastAlliance (Yet Vast Solutions)",
  });

  const store = getGitHubConnectionStore();
  const conn = await store.getConnection();
  if (conn) {
    await store.saveConnection({
      ...conn,
      githubLogin: result.repository.ownerLogin,
      repoId: result.repository.id,
      repoFullName: result.repository.fullName,
      isPrivate: result.repository.private,
      defaultBranch: result.repository.defaultBranch,
      updatedAt: new Date().toISOString(),
      status: "CONNECTED",
    });
  }

  return result;
}
