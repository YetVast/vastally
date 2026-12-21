/**
 * VastMatchesVerse — Central Yet Vast-Owned Storage Authorization & Status Resolution
 *
 * Yet Vast Auth (`auth.yetvast.com`) is the sole central storage authority.
 * VMV authenticates server-to-server using its registered application credentials
 * (`YETVAST_AUTH_CLIENT_SECRET`) and invokes Yet Vast Auth's central PAT storage API
 * (`storage_mode: "yetvast_owned"`).
 *
 * Invariants:
 * - VMV Admins, Unit AppAdmins, and Seekers never need GitHub accounts, OAuth grants, or PATs.
 * - Repository name is strictly `YVSApps_Data_VastMatchesVerse` and must remain PRIVATE.
 * - Repository owner is NEVER hardcoded in VMV; it is resolved dynamically from Yet Vast Auth.
 * - Never invokes `getGitHubStorageStatus()` (user_owned), `createGitHubStorageConnectIntent()`,
 *   `initiateCentralGitHubStorageConnect()`, or `/api/services/github/token`.
 */
import type { UnitDataScope } from "@/lib/db";
import type {
  GitHubConnectionRecord,
  GitHubConnectionStatusDto,
  GitHubStoragePolicySummaryDto,
} from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";
import {
  CentralStorageError,
  discoverApplicationForStorage,
  getCentralStorageStatus,
  invokeCentralStorageOperation,
  type AssignedCentralRepository,
  type CentralClientRuntimeConfig,
  type CentralRepoMetadata,
  type CentralStorageErrorCategory,
  type NormalizedRepositoryCapabilities,
} from "./yetvast-central-storage-client";

export const DATA_REPO_NAME = "YVSApps_Data_VastMatchesVerse" as const;

export type GitHubUnitContext =
  | (UnitDataScope & { slug?: string })
  | UnitRecord
  | null
  | undefined;

export function resolveUnitRepoName(_unit?: GitHubUnitContext): string {
  return DATA_REPO_NAME;
}

export interface CentralStorageContext {
  applicationId: string;
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  isPrivate?: boolean;
  allowRepositoryCreate: boolean;
  capabilities: NormalizedRepositoryCapabilities;
  config: CentralClientRuntimeConfig;
}

/**
 * Backward-compatible alias used by server-side storage helpers.
 */
export type GitHubContextMetadata = CentralStorageContext;

export type GitHubStorageErrorCategory =
  | "APPLICATION_NOT_AUTHORIZED"
  | "ADMIN_AUTHORIZATION_REQUIRED"
  | "POLICY_CAPABILITY_OR_REPO_DENIED"
  | "CONFIGURATION_ERROR"
  | "AUTHORIZATION_EXPIRED"
  | "AUTHORIZATION_REVOKED"
  | "SERVICE_ERROR";

export interface ClassifiedGitHubStorageError {
  connectionStatus: GitHubConnectionStatusDto["connectionStatus"];
  category: GitHubStorageErrorCategory;
  centralCategory?: CentralStorageErrorCategory;
  errorCode: string;
  httpStatus: number;
  message: string;
  remediation?: string;
  reauthorizationRequired: boolean;
}

export interface CentralPolicyInput {
  enabled: boolean;
  tenancyMode: "user" | "app_delegated" | "yetvast_owned";
  allowedRepoPatterns?: readonly string[] | undefined;
  requiredCapabilities: {
    repositoryRead: boolean;
    repositoryWrite: boolean;
    repositoryCreate: boolean;
    repositoryUpdate?: boolean;
    repositoryDelete?: boolean;
  };
}

export function isCentralStorageConfigured(): boolean {
  return Boolean(process.env.YETVAST_AUTH_CLIENT_SECRET?.trim());
}

export function repoMatchesAllowedPatterns(
  repoName: string,
  allowedPatterns?: readonly string[] | undefined,
): boolean {
  if (!allowedPatterns || allowedPatterns.length === 0) {
    return true;
  }
  return allowedPatterns.some((pattern) => {
    const normalized = pattern.trim();
    if (!normalized) return false;
    if (normalized.endsWith("*")) {
      return repoName.startsWith(normalized.slice(0, -1));
    }
    return repoName === normalized;
  });
}

function buildPolicySummaryFromAssignment(
  yetVastOwnedEnabled: boolean,
  assignment: AssignedCentralRepository | null,
): GitHubStoragePolicySummaryDto {
  const caps = assignment?.capabilities;
  return {
    enabled: Boolean(yetVastOwnedEnabled),
    tenancyMode: "yetvast_owned",
    repoPatternAllowed: Boolean(assignment),
    ...(assignment ? { allowedRepoPatterns: [assignment.name] } : { allowedRepoPatterns: [] }),
    requiredCapabilities: {
      repositoryRead: Boolean(caps?.read),
      repositoryWrite: Boolean(caps?.create || caps?.update),
      repositoryCreate: Boolean(caps?.repositoryCreate),
      repositoryUpdate: Boolean(caps?.update),
      repositoryDelete: Boolean(caps?.delete),
    },
  };
}

export function getAuthOrStorageErrorStatus(err: unknown, fallback = 500): number {
  const e = err as {
    httpStatus?: number;
    status?: number;
    cause?: { httpStatus?: number; status?: number };
  } | null;
  return e?.httpStatus || e?.status || e?.cause?.httpStatus || e?.cause?.status || fallback;
}

export function classifyGitHubStorageError(err: unknown): ClassifiedGitHubStorageError {
  if (err instanceof CentralStorageError) {
    if (
      err.category === "APPLICATION_AUTH_ERROR" ||
      err.category === "APPLICATION_NOT_APPROVED" ||
      err.category === "ORIGIN_MISMATCH"
    ) {
      return {
        connectionStatus: "CONFIG_ERROR",
        category: "CONFIGURATION_ERROR",
        centralCategory: err.category,
        errorCode: err.code,
        httpStatus: err.httpStatus,
        message: err.message,
        ...(err.remediation ? { remediation: err.remediation } : {}),
        reauthorizationRequired: false,
      };
    }

    if (
      err.category === "STORAGE_POLICY_DISABLED" ||
      err.category === "REPOSITORY_NOT_ASSIGNED" ||
      err.category === "CAPABILITY_DENIED"
    ) {
      return {
        connectionStatus: "APP_NOT_AUTHORIZED",
        category: "POLICY_CAPABILITY_OR_REPO_DENIED",
        centralCategory: err.category,
        errorCode: err.code,
        httpStatus: err.httpStatus,
        message: err.message,
        ...(err.remediation ? { remediation: err.remediation } : {}),
        reauthorizationRequired: false,
      };
    }

    if (err.category === "REPOSITORY_PUBLIC") {
      return {
        connectionStatus: "REPO_PUBLIC",
        category: "CONFIGURATION_ERROR",
        centralCategory: err.category,
        errorCode: err.code,
        httpStatus: err.httpStatus,
        message: err.message,
        ...(err.remediation ? { remediation: err.remediation } : {}),
        reauthorizationRequired: false,
      };
    }

    if (err.category === "REPOSITORY_NOT_ACCESSIBLE") {
      return {
        connectionStatus: "REPO_MISSING",
        category: "SERVICE_ERROR",
        centralCategory: err.category,
        errorCode: err.code,
        httpStatus: err.httpStatus,
        message: err.message,
        ...(err.remediation ? { remediation: err.remediation } : {}),
        reauthorizationRequired: false,
      };
    }

    if (err.category === "CENTRAL_PAT_UNAVAILABLE") {
      return {
        connectionStatus: "CONFIG_ERROR",
        category: "CONFIGURATION_ERROR",
        centralCategory: err.category,
        errorCode: err.code,
        httpStatus: err.httpStatus,
        message: err.message,
        ...(err.remediation ? { remediation: err.remediation } : {}),
        reauthorizationRequired: false,
      };
    }

    return {
      connectionStatus: "ERROR",
      category: "SERVICE_ERROR",
      centralCategory: err.category,
      errorCode: err.code,
      httpStatus: err.httpStatus,
      message: err.message,
      ...(err.remediation ? { remediation: err.remediation } : {}),
      reauthorizationRequired: false,
    };
  }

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
    e?.message || e?.cause?.message || "Could not verify central Yet Vast Auth storage.";

  if (
    rawCode === "MISSING_CLIENT_SECRET" ||
    rawCode === "INVALID_CLIENT_CREDENTIALS" ||
    rawCode === "CONFIGURATION_INVALID" ||
    rawCode === "APPLICATION_NOT_REGISTERED" ||
    rawCode === "APPLICATION_PENDING_APPROVAL" ||
    rawCode === "APPLICATION_REJECTED" ||
    rawCode === "APPLICATION_SUSPENDED" ||
    rawCode === "APPLICATION_DELETED" ||
    rawCode === "PROVIDER_DISABLED"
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

  if (rawCode === "SERVICE_NOT_ENABLED" || rawCode === "SERVICE_PERMISSION_INSUFFICIENT") {
    return {
      connectionStatus: "APP_NOT_AUTHORIZED",
      category: "POLICY_CAPABILITY_OR_REPO_DENIED",
      errorCode: rawCode,
      httpStatus: 403,
      message,
      reauthorizationRequired: false,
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

export function buildCentralGitHubConnectErrorPayload(
  classified: ClassifiedGitHubStorageError,
  context: {
    applicationId?: string | undefined;
    yvUserId?: string | undefined;
    repoName?: string | undefined;
  },
): {
  error: string;
  code: string;
  category: GitHubStorageErrorCategory;
  applicationId?: string;
  remediation?: string;
} {
  return {
    error: classified.message,
    code: classified.errorCode,
    category: classified.category,
    ...(context.applicationId ? { applicationId: context.applicationId } : {}),
    ...(classified.remediation ? { remediation: classified.remediation } : {}),
  };
}

function findAssignedRepository(
  assignedRepositories: AssignedCentralRepository[],
  repoName: string,
): AssignedCentralRepository | null {
  const targetLower = repoName.toLowerCase();
  const matches = assignedRepositories.filter((entry) => entry.name.toLowerCase() === targetLower);
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "REPOSITORY_NOT_ASSIGNED",
      httpStatus: 400,
      message: `Multiple repositories named "${repoName}" are assigned in Yet Vast Auth. Retain only one active central storage assignment for VMV.`,
      remediation: "Keep a single repository assignment for YVSApps_Data_VastMatchesVerse in Yet Vast Auth.",
    });
  }
  return matches[0]!;
}

/**
 * Resolves the active centrally assigned Yet Vast-Owned storage context for server-side
 * operations. Authenticates VMV to Yet Vast Auth, verifies approval, origin, central storage
 * policy, PAT availability, and repository assignment. Never exposes credentials or hardcodes owner.
 */
export async function resolveActiveCentralStorageContext(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
  options?: { fetchImpl?: typeof fetch },
): Promise<CentralStorageContext> {
  const repoName = resolveUnitRepoName(unit);
  const { application, config } = await discoverApplicationForStorage({
    requestOrigin,
    fetchImpl: options?.fetchImpl,
  });

  const status = await getCentralStorageStatus({
    applicationId: application.applicationId,
    config,
    fetchImpl: options?.fetchImpl,
  });

  const yetVastOwned = status.capabilities?.yetVastOwned;
  if (!yetVastOwned?.enabled) {
    throw new CentralStorageError({
      code: "STORAGE_POLICY_DISABLED",
      category: "STORAGE_POLICY_DISABLED",
      httpStatus: 403,
      message: `Central Yet Vast-Owned storage is disabled for application "${application.applicationId}" in Yet Vast Auth.`,
      remediation:
        "Enable Yet Vast-Owned storage for this application in Yet Vast Auth Admin.",
    });
  }

  if (!yetVastOwned.available || status.serviceAvailable === false) {
    throw new CentralStorageError({
      code: "CENTRAL_PAT_UNAVAILABLE",
      category: "CENTRAL_PAT_UNAVAILABLE",
      httpStatus: 503,
      message:
        "Central storage service credential is not configured or is currently unavailable in Yet Vast Auth.",
      remediation:
        "A Yet Vast Auth platform administrator must verify the central storage credential health.",
    });
  }

  const assignment = findAssignedRepository(yetVastOwned.assignedRepositories ?? [], repoName);
  if (!assignment) {
    throw new CentralStorageError({
      code: "REPOSITORY_NOT_ASSIGNED",
      category: "REPOSITORY_NOT_ASSIGNED",
      httpStatus: 403,
      message: `Central repository "${repoName}" is not assigned to "${application.applicationId}" in Yet Vast Auth.`,
      remediation: `Assign the private repository "${repoName}" to "${application.applicationId}" in Yet Vast Auth Admin with Read, Create, Update, and Delete permissions.`,
    });
  }

  if (!assignment.owner || !assignment.owner.trim()) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "REPOSITORY_NOT_ASSIGNED",
      httpStatus: 502,
      message: `Central storage assignment for "${repoName}" is missing its owner identifier from Yet Vast Auth.`,
    });
  }

  return {
    applicationId: application.applicationId,
    owner: assignment.owner,
    repo: assignment.name,
    branch:
      assignment.defaultBranch ||
      process.env.GITHUB_REPO_BRANCH?.trim() ||
      "main",
    ...(assignment.private !== undefined ? { isPrivate: assignment.private } : {}),
    allowRepositoryCreate: Boolean(
      yetVastOwned.allowRepositoryCreate && assignment.capabilities.repositoryCreate,
    ),
    capabilities: assignment.capabilities,
    config,
  };
}

/**
 * Alias retained for backward compatibility with existing internal imports.
 */
export async function resolveActiveGitHubContext(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
): Promise<CentralStorageContext> {
  return resolveActiveCentralStorageContext(requestOrigin, unit);
}

/**
 * Resolves VMV's central storage status from:
 * 1. Application authentication (`YETVAST_AUTH_CLIENT_SECRET`)
 * 2. Application approval
 * 3. Origin match
 * 4. Yet Vast-Owned storage policy
 * 5. Central PAT health / availability
 * 6. Central repository assignment
 * 7. Actual private repository accessibility via Yet Vast Auth
 *
 * Does NOT require any individual GitHub OAuth grant or user GitHub account.
 * Returns neutral status labels and never exposes GitHub logins, tokens, or URLs.
 */
export async function checkGitHubConnectionStatus(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
  adminYvUserId?: string,
  options?: { fetchImpl?: typeof fetch },
): Promise<GitHubConnectionStatusDto> {
  const repoName = resolveUnitRepoName(unit);
  let applicationId: string | undefined;

  const configRequired = (params: {
    connectionStatus: GitHubConnectionStatusDto["connectionStatus"];
    error: string;
    errorCode: string;
    errorCategory: string;
    remediation?: string;
    policy?: GitHubStoragePolicySummaryDto;
    repoExists?: boolean;
    repoPrivate?: boolean;
  }): GitHubConnectionStatusDto => ({
    connected: false,
    storageMode: "yetvast_owned",
    centralStatusLabel: "Central Storage: Configuration Required",
    authSource: "yetvast_central_pat",
    repoName,
    repoExists: params.repoExists ?? false,
    repoPrivate: params.repoPrivate ?? false,
    repoOwnerMatch: false,
    connectionStatus: params.connectionStatus,
    error: params.error,
    errorCode: params.errorCode,
    errorCategory: params.errorCategory,
    ...(params.remediation ? { remediation: params.remediation } : {}),
    ...(applicationId ? { applicationId } : {}),
    ...(adminYvUserId ? { authenticatedYvUserId: adminYvUserId } : {}),
    ...(params.policy ? { policy: params.policy } : {}),
    reauthorizationRequired: false,
  });

  let ctx: CentralStorageContext;
  let policySummary: GitHubStoragePolicySummaryDto | undefined;

  try {
    const { application, config } = await discoverApplicationForStorage({
      requestOrigin,
      fetchImpl: options?.fetchImpl,
    });
    applicationId = application.applicationId;

    const status = await getCentralStorageStatus({
      applicationId: application.applicationId,
      config,
      fetchImpl: options?.fetchImpl,
    });

    const yetVastOwned = status.capabilities?.yetVastOwned;
    const assignment = yetVastOwned
      ? findAssignedRepository(yetVastOwned.assignedRepositories ?? [], repoName)
      : null;

    policySummary = buildPolicySummaryFromAssignment(Boolean(yetVastOwned?.enabled), assignment);

    if (!yetVastOwned?.enabled) {
      return configRequired({
        connectionStatus: "APP_NOT_AUTHORIZED",
        errorCode: "STORAGE_POLICY_DISABLED",
        errorCategory: "STORAGE_POLICY_DISABLED",
        error: `Central Yet Vast-Owned storage policy is disabled for "${application.applicationId}" in Yet Vast Auth.`,
        remediation: `Enable Yet Vast-Owned storage for "${application.applicationId}" in Yet Vast Auth Admin.`,
        policy: policySummary,
      });
    }

    if (!yetVastOwned.available || status.serviceAvailable === false) {
      return configRequired({
        connectionStatus: "CONFIG_ERROR",
        errorCode: "CENTRAL_PAT_UNAVAILABLE",
        errorCategory: "CENTRAL_PAT_UNAVAILABLE",
        error: "Central storage credential is currently unavailable in Yet Vast Auth.",
        remediation:
          "A Yet Vast Auth platform administrator must verify the central storage credential configuration and health.",
        policy: policySummary,
      });
    }

    if (!assignment) {
      return configRequired({
        connectionStatus: "APP_NOT_AUTHORIZED",
        errorCode: "REPOSITORY_NOT_ASSIGNED",
        errorCategory: "REPOSITORY_NOT_ASSIGNED",
        error: `Central storage repository "${repoName}" is not assigned to "${application.applicationId}".`,
        remediation: `Assign "${repoName}" to "${application.applicationId}" in Yet Vast Auth Admin with Read, Create, Update, and Delete capabilities.`,
        policy: policySummary,
      });
    }

    const missingCaps: string[] = [];
    if (!assignment.capabilities.read) missingCaps.push("Read");
    if (!assignment.capabilities.create) missingCaps.push("Create");
    if (!assignment.capabilities.update) missingCaps.push("Update");
    if (!assignment.capabilities.delete) missingCaps.push("Delete");

    if (missingCaps.length > 0) {
      return configRequired({
        connectionStatus: "APP_NOT_AUTHORIZED",
        errorCode: "CAPABILITY_DENIED",
        errorCategory: "CAPABILITY_DENIED",
        error: `Central storage assignment for "${repoName}" is missing required permissions: ${missingCaps.join(", ")}.`,
        remediation: `Enable ${missingCaps.join(", ")} on the "${repoName}" assignment in Yet Vast Auth Admin.`,
        policy: policySummary,
      });
    }

    ctx = {
      applicationId: application.applicationId,
      owner: assignment.owner,
      repo: assignment.name,
      branch:
        assignment.defaultBranch ||
        process.env.GITHUB_REPO_BRANCH?.trim() ||
        "main",
      ...(assignment.private !== undefined ? { isPrivate: assignment.private } : {}),
      allowRepositoryCreate: Boolean(
        yetVastOwned.allowRepositoryCreate && assignment.capabilities.repositoryCreate,
      ),
      capabilities: assignment.capabilities,
      config,
    };
  } catch (err) {
    const classified = classifyGitHubStorageError(err);
    return configRequired({
      connectionStatus: classified.connectionStatus,
      errorCode: classified.errorCode,
      errorCategory: classified.centralCategory ?? classified.category,
      error: classified.message,
      remediation: classified.remediation,
      policy: policySummary,
    });
  }

  // Verify actual repository accessibility and private visibility through Yet Vast Auth.
  try {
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

    const repo = inspectRes.data?.repository ?? null;
    if (!repo) {
      return configRequired({
        connectionStatus: "REPO_MISSING",
        errorCode: "REPOSITORY_NOT_ACCESSIBLE",
        errorCategory: "REPOSITORY_NOT_ACCESSIBLE",
        error: `Assigned central storage repository "${repoName}" was not found or is not accessible through Yet Vast Auth.`,
        remediation:
          "Verify the assigned private repository exists and is accessible to Yet Vast Auth's central storage credential.",
        policy: policySummary,
        repoExists: false,
        repoPrivate: false,
      });
    }

    if (!repo.private) {
      return configRequired({
        connectionStatus: "REPO_PUBLIC",
        errorCode: "REPOSITORY_PUBLIC",
        errorCategory: "REPOSITORY_PUBLIC",
        error: `Central storage repository "${repoName}" is not private. Storage operations are blocked until visibility is set to private.`,
        remediation: "Set repository visibility to private in GitHub immediately.",
        policy: policySummary,
        repoExists: true,
        repoPrivate: false,
      });
    }

    return {
      connected: true,
      storageMode: "yetvast_owned",
      centralStatusLabel: "Central Storage: Connected",
      authSource: "yetvast_central_pat",
      repoName: ctx.repo,
      repoId: repo.id,
      repoExists: true,
      repoPrivate: true,
      repoOwnerMatch: true,
      defaultBranch: repo.defaultBranch || ctx.branch,
      connectionStatus: "READY",
      applicationId: ctx.applicationId,
      ...(adminYvUserId ? { authenticatedYvUserId: adminYvUserId } : {}),
      adminAuthorized: true,
      policy: policySummary,
      reauthorizationRequired: false,
    };
  } catch (err) {
    const classified = classifyGitHubStorageError(err);
    return configRequired({
      connectionStatus: classified.connectionStatus,
      errorCode: classified.errorCode,
      errorCategory: classified.centralCategory ?? classified.category,
      error: classified.message,
      remediation: classified.remediation,
      policy: policySummary,
    });
  }
}

/**
 * Verifies the centrally assigned private repository via Yet Vast Auth, and initializes it
 * only if missing and `allowRepositoryCreate` + `repositoryCreate` are enabled centrally.
 */
export async function provisionVmvRepository(
  requestOrigin?: string,
  unit?: GitHubUnitContext,
  options?: { fetchImpl?: typeof fetch },
): Promise<{
  alreadyExists: boolean;
  repository: {
    id: number;
    name: string;
    private: boolean;
    defaultBranch: string;
  };
}> {
  const ctx = await resolveActiveCentralStorageContext(requestOrigin, unit, options);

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

  if (inspectRes.data?.repository) {
    const existing = inspectRes.data.repository;
    if (!existing.private) {
      throw new CentralStorageError({
        code: "REPOSITORY_PUBLIC",
        category: "REPOSITORY_PUBLIC",
        httpStatus: 403,
        message: `Assigned central storage repository "${ctx.repo}" is not private. Private visibility is required.`,
      });
    }
    return {
      alreadyExists: true,
      repository: {
        id: existing.id,
        name: existing.name,
        private: existing.private,
        defaultBranch: existing.defaultBranch,
      },
    };
  }

  if (!ctx.allowRepositoryCreate) {
    throw new CentralStorageError({
      code: "CAPABILITY_DENIED",
      category: "CAPABILITY_DENIED",
      httpStatus: 403,
      message: `Repository "${ctx.repo}" does not exist and central repository creation is disabled in Yet Vast Auth.`,
      remediation:
        "Create the private repository centrally or enable repository creation in Yet Vast Auth Admin.",
    });
  }

  const ensured = await invokeCentralStorageOperation<{
    alreadyExists: boolean;
    repository: CentralRepoMetadata;
  }>({
    applicationId: ctx.applicationId,
    config: ctx.config,
    fetchImpl: options?.fetchImpl,
    payload: {
      operation: "ensure_private_repository",
      owner: ctx.owner,
      repository: ctx.repo,
      private: true,
      autoInit: true,
      description: "Private storage managed centrally by Yet Vast Solutions",
    },
  });

  return {
    alreadyExists: ensured.data.alreadyExists,
    repository: {
      id: ensured.data.repository.id,
      name: ensured.data.repository.name,
      private: ensured.data.repository.private,
      defaultBranch: ensured.data.repository.defaultBranch,
    },
  };
}

/**
 * Interactive GitHub OAuth connect intents are NOT used for Yet Vast-Owned central PAT storage.
 * Retained strictly as an explicit guard so accidental calls fail fast with an actionable message.
 */
export async function initiateCentralGitHubStorageConnect(_params: {
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  returnPath?: string | undefined;
  unit?: GitHubUnitContext;
  reuseExistingIfActive?: boolean | undefined;
}): Promise<never> {
  throw new CentralStorageError({
    code: "CONFIGURATION_INVALID",
    category: "APPLICATION_AUTH_ERROR",
    httpStatus: 409,
    message:
      "VMV uses Yet Vast-Owned central storage managed by Yet Vast Auth. Individual GitHub account connections are not required or permitted.",
    remediation:
      "Configure YETVAST_AUTH_CLIENT_SECRET in VMV and assign YVSApps_Data_VastMatchesVerse in Yet Vast Auth Admin.",
  });
}

/**
 * Retained strictly as a guard: central PAT storage does not synchronize per-user OAuth grants.
 */
export async function syncConnectedGitHubGrant(_params: {
  grantId?: string | undefined;
  adminYvUserId: string;
  requestOrigin?: string | undefined;
  unit?: GitHubUnitContext;
}): Promise<GitHubConnectionRecord> {
  throw new CentralStorageError({
    code: "CONFIGURATION_INVALID",
    category: "APPLICATION_AUTH_ERROR",
    httpStatus: 409,
    message:
      "VMV uses Yet Vast-Owned central storage managed by Yet Vast Auth. OAuth storage grants are not used.",
  });
}

/**
 * Retained strictly as a guard: central PAT storage cannot be disconnected by VMV Admin OAuth revoke.
 */
export async function disconnectAdminGitHub(
  _requestOrigin?: string,
  _unit?: GitHubUnitContext,
): Promise<void> {
  throw new CentralStorageError({
    code: "CONFIGURATION_INVALID",
    category: "APPLICATION_AUTH_ERROR",
    httpStatus: 409,
    message:
      "Central storage is managed by Yet Vast Auth and cannot be disconnected from VMV.",
    remediation:
      "Modify or revoke VMV's central repository assignment inside Yet Vast Auth Admin.",
  });
}
