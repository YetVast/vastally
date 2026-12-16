/**
 * VastMatchesVerse — Central Yet Vast Auth GitHub Storage Adapter & Repository Provisioning
 *
 * All GitHub OAuth / GitHub App authorization, consent, encryption, and token custody
 * live strictly inside Yet Vast Auth (`auth.yetvast.com`). VastMatchesVerse retains only
 * non-secret tenant binding metadata (`grantId`, `repoName`, `repoOwner`, `branch`)
 * and consumes `@yetvast/github-storage` with credentials brokered server-to-server.
 *
 * Target repository remains strictly: `YVSApps_Data_VastMatchesVerse`.
 */
import {
  createVastAllianceAuthClient,
  resolveTrustedAppOrigin,
} from "@/lib/auth/oauth";
import { getGitHubConnectionStore, type UnitDataScope } from "@/lib/db";
import type { GitHubConnectionRecord, GitHubConnectionStatusDto } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";
import {
  createYetVastCredentialProvider,
  GitHubStorageClient,
  type GitHubRepositoryInfo,
  type GitHubStorageError,
} from "@yetvast/github-storage";

export const DATA_REPO_NAME = "YVSApps_Data_VastMatchesVerse" as const;

export type GitHubUnitContext =
  | (UnitDataScope & { slug?: string })
  | UnitRecord
  | null
  | undefined;

export function resolveUnitRepoName(_unit?: GitHubUnitContext): string {
  return DATA_REPO_NAME;
}

export interface GitHubContextMetadata {
  grantId: string;
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  client: GitHubStorageClient;
}

export type GitHubStorageErrorCategory =
  | "APPLICATION_NOT_AUTHORIZED"
  | "CONFIGURATION_ERROR"
  | "AUTHORIZATION_EXPIRED"
  | "AUTHORIZATION_REVOKED"
  | "SERVICE_ERROR";

export interface ClassifiedGitHubStorageError {
  connectionStatus: GitHubConnectionStatusDto["connectionStatus"];
  category: GitHubStorageErrorCategory;
  errorCode: string;
  httpStatus: number;
  message: string;
  reauthorizationRequired: boolean;
}

export function getAuthOrStorageErrorStatus(err: unknown, fallback = 500): number {
  const e = err as { httpStatus?: number; status?: number; cause?: { httpStatus?: number; status?: number } } | null;
  return e?.httpStatus || e?.status || e?.cause?.httpStatus || e?.cause?.status || fallback;
}

export function classifyGitHubStorageError(err: unknown): ClassifiedGitHubStorageError {
  const e = err as {
    code?: string;
    message?: string;
    httpStatus?: number;
    status?: number;
    cause?: { code?: string; message?: string; httpStatus?: number; status?: number };
  } | null;

  const rawCode = e?.cause?.code || e?.code || "UNKNOWN_ERROR";
  const httpStatus = getAuthOrStorageErrorStatus(err, 502);
  const message =
    e?.message || e?.cause?.message || "Could not verify central Yet Vast Auth GitHub storage.";

  if (
    rawCode === "SERVICE_NOT_ENABLED" ||
    rawCode === "SERVICE_PERMISSION_INSUFFICIENT" ||
    rawCode === "FORBIDDEN"
  ) {
    return {
      connectionStatus: "APP_NOT_AUTHORIZED",
      category: "APPLICATION_NOT_AUTHORIZED",
      errorCode: rawCode,
      httpStatus: 403,
      message,
      reauthorizationRequired: false,
    };
  }

  if (
    rawCode === "PROVIDER_DISABLED" ||
    rawCode === "CONFIGURATION_INVALID" ||
    rawCode === "INVALID_CLIENT_CREDENTIALS" ||
    rawCode === "APPLICATION_NOT_REGISTERED" ||
    rawCode === "APPLICATION_PENDING_APPROVAL" ||
    rawCode === "APPLICATION_REJECTED" ||
    rawCode === "APPLICATION_SUSPENDED" ||
    rawCode === "APPLICATION_DELETED" ||
    rawCode === "APPLICATION_DELETION_REQUESTED" ||
    rawCode === "INVALID_REDIRECT_URI"
  ) {
    return {
      connectionStatus: "CONFIG_ERROR",
      category: "CONFIGURATION_ERROR",
      errorCode: rawCode,
      httpStatus,
      message,
      reauthorizationRequired: false,
    };
  }

  if (rawCode === "SERVICE_GRANT_EXPIRED" || rawCode === "UNAUTHORIZED" || httpStatus === 401) {
    return {
      connectionStatus: "EXPIRED",
      category: "AUTHORIZATION_EXPIRED",
      errorCode: rawCode,
      httpStatus: 401,
      message,
      reauthorizationRequired: true,
    };
  }

  if (
    rawCode === "SERVICE_GRANT_REVOKED" ||
    rawCode === "FORBIDDEN_OR_SCOPE_MISSING" ||
    httpStatus === 403
  ) {
    return {
      connectionStatus: "REVOKED",
      category: "AUTHORIZATION_REVOKED",
      errorCode: rawCode,
      httpStatus: 403,
      message,
      reauthorizationRequired: true,
    };
  }

  return {
    connectionStatus: "ERROR",
    category: "SERVICE_ERROR",
    errorCode: rawCode,
    httpStatus,
    message,
    reauthorizationRequired: false,
  };
}

async function fetchActiveOrLatestCentralStatus(
  authClient: ReturnType<typeof createVastAllianceAuthClient>["authClient"],
  conn: GitHubConnectionRecord | null,
) {
  if (conn?.status === "CONNECTED" && conn.grantId) {
    const pinned = await authClient.getGitHubStorageStatus({ grantId: conn.grantId });
    if (pinned.connected && pinned.grant?.status === "ACTIVE") {
      return pinned;
    }
    const latest = await authClient.getGitHubStorageStatus();
    if (latest.connected && latest.grant?.status === "ACTIVE") {
      return latest;
    }
    return latest.grant ? latest : pinned;
  }

  return authClient.getGitHubStorageStatus();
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
 * server-to-server delegated token broker. No raw tokens are stored locally.
 */
export function createVastAllianceGitHubClient(options?: {
  grantId?: string | undefined;
  requestOrigin?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  unit?: GitHubUnitContext;
}): GitHubStorageClient {
  const { authClient } = createVastAllianceAuthClient({
    ...(options?.requestOrigin ? { requestOrigin: options.requestOrigin } : {}),
  });

  const connStore = getGitHubConnectionStore();

  const credentialProvider = createYetVastCredentialProvider({
    authClient,
    ...(options?.grantId ? { grantId: options.grantId } : {}),
    async resolveGrantContext() {
      if (options?.grantId) {
        return { grantId: options.grantId };
      }
      const conn = await connStore.getConnection();
      if (conn && conn.status === "CONNECTED" && conn.grantId) {
        return { grantId: conn.grantId };
      }
      return {};
    },
    async onCredentialFailure(err: GitHubStorageError) {
      const conn = await connStore.getConnection();
      if (conn) {
        await connStore.saveConnection({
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

export type CentralGitHubConnectResult =
  | {
      alreadyConnected: false;
      connectUrl: string;
      intentId: string;
      expiresAt: string;
    }
  | {
      alreadyConnected: true;
      grantId: string;
      returnTo: string;
    };

/**
 * Initiates central Yet Vast Auth GitHub storage consent (`app_delegated` mode)
 * for the authenticated VMVAdmin user, or reuses an already-active central grant
 * when `reuseExistingIfActive` is enabled.
 */
export async function initiateCentralGitHubStorageConnect(params: {
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  returnPath?: string | undefined;
  unit?: GitHubUnitContext;
  reuseExistingIfActive?: false | undefined;
}): Promise<{ alreadyConnected: false; connectUrl: string; intentId: string; expiresAt: string }>;
export async function initiateCentralGitHubStorageConnect(params: {
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  returnPath?: string | undefined;
  unit?: GitHubUnitContext;
  reuseExistingIfActive?: boolean | undefined;
}): Promise<CentralGitHubConnectResult>;
export async function initiateCentralGitHubStorageConnect(params: {
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  returnPath?: string | undefined;
  unit?: GitHubUnitContext;
  reuseExistingIfActive?: boolean | undefined;
}): Promise<CentralGitHubConnectResult> {
  const { authClient } = createVastAllianceAuthClient({
    ...(params.requestOrigin ? { requestOrigin: params.requestOrigin } : {}),
  });
  const origin = await resolveTrustedAppOrigin(params.requestOrigin);
  const safePath = params.returnPath?.startsWith("/") ? params.returnPath : "/vmv-admin";
  const returnTo = `${origin}${safePath}`;
  const targetRepoName = resolveUnitRepoName(params.unit);

  if (params.reuseExistingIfActive) {
    const centralStatus = await authClient.getGitHubStorageStatus({
      yvUserId: params.adminYvUserId,
    });
    if (centralStatus.connected && centralStatus.grant?.status === "ACTIVE") {
      await syncConnectedGitHubGrant({
        grantId: centralStatus.grant.grantId,
        adminYvUserId: params.adminYvUserId,
        requestOrigin: params.requestOrigin,
        unit: params.unit,
      });
      const returnUrl = new URL(returnTo);
      returnUrl.searchParams.set("github", "connected");
      returnUrl.searchParams.set("grant_id", centralStatus.grant.grantId);
      return {
        alreadyConnected: true,
        grantId: centralStatus.grant.grantId,
        returnTo: returnUrl.toString(),
      };
    }
  }

  const intent = await authClient.createGitHubStorageConnectIntent({
    initiatorYvUserId: params.adminYvUserId,
    returnTo,
    targetRepoName,
  });
  return {
    alreadyConnected: false,
    connectUrl: intent.connectUrl,
    intentId: intent.intentId,
    expiresAt: intent.expiresAt,
  };
}

/**
 * Verifies a newly returned `grantId` directly with Yet Vast Auth server-to-server
 * and saves non-secret repository binding metadata inside the unit's data plane.
 */
export async function syncConnectedGitHubGrant(params: {
  grantId?: string | undefined;
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  unit?: GitHubUnitContext;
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
  const repoName = resolveUnitRepoName(params.unit);
  const now = new Date().toISOString();

  let repoInfo: GitHubRepositoryInfo | null = null;
  try {
    const client = createVastAllianceGitHubClient({
      grantId: grant.grantId,
      requestOrigin: params.requestOrigin,
      unit: params.unit,
    });
    repoInfo = await client.getRepository(grant.githubLogin, repoName);
  } catch {
    repoInfo = null;
  }

  const hasMatchingRepoBinding = existing?.repoName === repoName;
  const record: GitHubConnectionRecord = {
    id: "github_storage",
    grantId: grant.grantId,
    githubLogin: grant.githubLogin,
    githubUserId: grant.githubAccountId,
    repoName,
    ...(repoInfo
      ? {
          repoId: repoInfo.id,
          repoFullName: repoInfo.fullName,
          isPrivate: repoInfo.private,
          defaultBranch: repoInfo.defaultBranch,
        }
      : hasMatchingRepoBinding && existing?.repoId !== undefined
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
 * Disconnects unit GitHub storage: revokes grant centrally on Yet Vast Auth
 * and clears non-secret binding metadata locally.
 */
export async function disconnectAdminGitHub(
  requestOrigin?: string,
  _unit?: GitHubUnitContext
): Promise<void> {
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
      reason: "disconnected_by_vmv_admin",
    });
  }

  await store.deleteConnection();
}

/**
 * Resolves active delegated GitHub storage context for server-side uploads/downloads.
 */
export async function resolveActiveGitHubContext(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
): Promise<GitHubContextMetadata> {
  const store = getGitHubConnectionStore();
  const repoName = resolveUnitRepoName(unit);
  let conn = await store.getConnection();

  if (!conn || conn.status !== "CONNECTED" || !conn.grantId) {
    try {
      const { authClient } = createVastAllianceAuthClient({
        ...(requestOrigin ? { requestOrigin: requestOrigin } : {}),
      });
      const central = await fetchActiveOrLatestCentralStatus(authClient, conn);
      if (central.connected && central.grant && central.grant.status === "ACTIVE") {
        const now = new Date().toISOString();
        const synced: GitHubConnectionRecord = {
          id: "github_storage",
          grantId: central.grant.grantId,
          githubLogin: central.grant.githubLogin,
          githubUserId: central.grant.githubAccountId,
          repoName,
          ...(conn?.repoName === repoName && conn.repoId !== undefined
            ? {
                repoId: conn.repoId,
                repoFullName: conn.repoFullName,
                isPrivate: conn.isPrivate,
                defaultBranch: conn.defaultBranch,
              }
            : {}),
          connectedByYvUserId: central.grant.yvUserId,
          connectedAt: conn?.connectedAt || central.grant.createdAt || now,
          updatedAt: now,
          status: "CONNECTED",
        };
        await store.saveConnection(synced);
        conn = synced;
      } else if (
        central.grant &&
        (central.grant.status === "REVOKED" ||
          central.grant.status === "EXPIRED" ||
          central.grant.status === "INSUFFICIENT_SCOPE")
      ) {
        if (conn) {
          await store.saveConnection({
            ...conn,
            status: central.grant.status === "EXPIRED" ? "EXPIRED" : "REVOKED",
            statusReason: central.grant.statusReason,
            updatedAt: new Date().toISOString(),
          });
        }
        const err = new Error(
          `Central GitHub storage grant is ${central.grant.status.toLowerCase()}. A VMVAdmin must reauthorize GitHub via /vmv-admin.`,
        );
        (err as unknown as { status: number }).status =
          central.grant.status === "EXPIRED" ? 401 : 403;
        throw err;
      }
    } catch (err) {
      const status = getAuthOrStorageErrorStatus(err, 0);
      if (status === 401 || status === 403) {
        throw err;
      }
    }
  }

  if (!conn || conn.status !== "CONNECTED" || !conn.grantId) {
    const err = new Error(
      "Central GitHub storage is not connected. A VMVAdmin must authorize GitHub storage via Yet Vast Auth.",
    );
    (err as unknown as { status: number }).status = 503;
    throw err;
  }

  const matchingBinding = conn.repoName === repoName;
  return {
    grantId: conn.grantId,
    owner: conn.githubLogin,
    repo: repoName,
    repoId: matchingBinding ? conn.repoId : undefined,
    branch:
      (matchingBinding ? conn.defaultBranch : undefined) ||
      process.env.GITHUB_REPO_BRANCH ||
      "main",
    client: createVastAllianceGitHubClient({ grantId: conn.grantId, requestOrigin, unit }),
  };
}

/**
 * Inspects and verifies the current central GitHub grant and unit repository state.
 */
export async function checkGitHubConnectionStatus(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
): Promise<GitHubConnectionStatusDto> {
  const store = getGitHubConnectionStore();
  const repoName = resolveUnitRepoName(unit);
  const conn = await store.getConnection();
  const { authClient } = createVastAllianceAuthClient({
    ...(requestOrigin ? { requestOrigin: requestOrigin } : {}),
  });

  const matchingConn = conn?.repoName === repoName ? conn : null;
  let centralStatus;
  try {
    centralStatus = await fetchActiveOrLatestCentralStatus(authClient, conn);
  } catch (err) {
    const classified = classifyGitHubStorageError(err);
    const identity = await authClient.discoverIdentity().catch(() => null);
    return {
      connected: false,
      repoName,
      repoExists: Boolean(matchingConn?.repoId),
      repoPrivate: Boolean(matchingConn?.isPrivate),
      repoOwnerMatch: false,
      connectionStatus: classified.connectionStatus,
      error: classified.message,
      errorCode: classified.errorCode,
      ...(identity?.applicationId ? { applicationId: identity.applicationId } : {}),
      reauthorizationRequired: classified.reauthorizationRequired,
    };
  }

  if (!centralStatus.grant) {
    return {
      connected: false,
      repoName,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "NOT_CONNECTED",
    };
  }

  const grant = centralStatus.grant;
  if (
    grant.status === "EXPIRED" ||
    grant.status === "REVOKED" ||
    grant.status === "INSUFFICIENT_SCOPE"
  ) {
    const mappedStatus = grant.status === "EXPIRED" ? "EXPIRED" : "REVOKED";
    if (conn) {
      await store.saveConnection({
        ...conn,
        status: mappedStatus,
        statusReason: grant.statusReason || grant.status,
        updatedAt: new Date().toISOString(),
      });
    }
    return {
      connected: false,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName,
      repoId: matchingConn?.repoId,
      repoFullName: matchingConn?.repoFullName,
      repoExists: Boolean(matchingConn?.repoId),
      repoPrivate: Boolean(matchingConn?.isPrivate),
      repoOwnerMatch: false,
      defaultBranch: matchingConn?.defaultBranch,
      connectionStatus: grant.status === "INSUFFICIENT_SCOPE" ? "APP_NOT_AUTHORIZED" : grant.status,
      connectedAt: grant.createdAt,
      reauthorizationRequired: true,
      errorCode: grant.status === "EXPIRED" ? "SERVICE_GRANT_EXPIRED" : grant.status,
      error:
        grant.status === "INSUFFICIENT_SCOPE"
          ? "GitHub storage authorization lacks required repository permissions. Reauthorize via Yet Vast Auth."
          : "GitHub storage authorization expired or was revoked. Please reauthorize via Yet Vast Auth.",
    };
  }

  if (!centralStatus.connected || grant.status !== "ACTIVE") {
    return {
      connected: false,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: grant.statusReason || "GitHub storage grant is not active.",
    };
  }

  try {
    const client = createVastAllianceGitHubClient({ grantId: grant.grantId, requestOrigin, unit });
    const repo = await client.getRepository(grant.githubLogin, repoName);

    if (!repo) {
      await store.saveConnection({
        id: "github_storage",
        grantId: grant.grantId,
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName,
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
        repoName,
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
      repoName,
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
        repoName,
        repoId: repo.id,
        repoFullName: repo.fullName,
        repoExists: true,
        repoPrivate: false,
        repoOwnerMatch: ownerMatch,
        defaultBranch: repo.defaultBranch,
        connectionStatus: "REPO_PUBLIC",
        connectedAt: conn?.connectedAt || grant.createdAt,
        error: `Repository ${repoName} exists but is public. It must be private.`,
      };
    }

    return {
      connected: true,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName,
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
    const classified = classifyGitHubStorageError(err);
    const matchingConn = conn?.repoName === repoName ? conn : null;
    if (
      classified.connectionStatus === "EXPIRED" ||
      classified.connectionStatus === "REVOKED" ||
      classified.connectionStatus === "APP_NOT_AUTHORIZED" ||
      classified.connectionStatus === "CONFIG_ERROR"
    ) {
      if (
        conn &&
        (classified.connectionStatus === "EXPIRED" || classified.connectionStatus === "REVOKED")
      ) {
        await store.saveConnection({
          ...conn,
          status: classified.connectionStatus,
          statusReason: classified.errorCode,
          updatedAt: new Date().toISOString(),
        });
      }
      return {
        connected: false,
        grantId: grant.grantId,
        authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
        githubLogin: grant.githubLogin,
        githubUserId: grant.githubAccountId,
        repoName,
        repoExists: Boolean(matchingConn?.repoId),
        repoPrivate: Boolean(matchingConn?.isPrivate),
        repoOwnerMatch: false,
        connectionStatus: classified.connectionStatus,
        connectedAt: conn?.connectedAt || grant.createdAt,
        error: classified.message,
        errorCode: classified.errorCode,
        reauthorizationRequired: classified.reauthorizationRequired,
      };
    }
    return {
      connected: true,
      grantId: grant.grantId,
      authSource: mapAuthMechanismToDtoSource(grant.authMechanism),
      githubLogin: grant.githubLogin,
      githubUserId: grant.githubAccountId,
      repoName,
      repoExists: false,
      repoPrivate: false,
      repoOwnerMatch: false,
      connectionStatus: "ERROR",
      error: err instanceof Error ? err.message : "Failed to inspect GitHub repository.",
      errorCode: classified.errorCode,
    };
  }
}

/**
 * Provision (verify existing or create private) data repository for the unit.
 */
export async function provisionVastAllianceRepository(
  requestOrigin?: string,
  unit?: GitHubUnitContext
): Promise<{
  alreadyExists: boolean;
  repository: GitHubRepositoryInfo;
}> {
  const repoName = resolveUnitRepoName(unit);
  const ctx = await resolveActiveGitHubContext(requestOrigin, unit);
  const result = await ctx.client.ensurePrivateRepository({
    name: repoName,
    expectedOwner: ctx.owner,
    autoInit: true,
    description: "Private biodata & configuration storage managed by VastMatchesVerse (Yet Vast Solutions)",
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
