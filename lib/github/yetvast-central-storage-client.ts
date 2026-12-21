/**
 * Server-only HTTP client for Yet Vast Auth's centrally authorized Dual-Mode GitHub Storage API
 * (`storage_mode: "yetvast_owned"`).
 *
 * Security invariants:
 * - Executes strictly on the server; never imported by browser/client bundles.
 * - Uses VMV's registered server-to-server client secret (`YETVAST_AUTH_CLIENT_SECRET`).
 * - Never handles, receives, caches, or logs GitHub PATs or OAuth tokens.
 * - Never invokes `/api/services/github/token` or GitHub OAuth connect intents.
 * - Never hardcodes a GitHub owner/organization; owner is always resolved from Yet Vast Auth.
 * - Never misclassifies application authentication errors as GitHub connection errors.
 */

export type CentralStorageErrorCategory =
  | "APPLICATION_AUTH_ERROR"
  | "APPLICATION_NOT_APPROVED"
  | "ORIGIN_MISMATCH"
  | "STORAGE_POLICY_DISABLED"
  | "REPOSITORY_NOT_ASSIGNED"
  | "CAPABILITY_DENIED"
  | "CENTRAL_PAT_UNAVAILABLE"
  | "REPOSITORY_NOT_ACCESSIBLE"
  | "REPOSITORY_PUBLIC"
  | "SERVICE_UNAVAILABLE"
  | "STORAGE_OPERATION_ERROR";

export type CentralStorageErrorCode =
  | "MISSING_CLIENT_SECRET"
  | "INVALID_CLIENT_CREDENTIALS"
  | "APPLICATION_NOT_REGISTERED"
  | "APPLICATION_NOT_APPROVED"
  | "ORIGIN_MISMATCH"
  | "STORAGE_POLICY_DISABLED"
  | "REPOSITORY_NOT_ASSIGNED"
  | "CAPABILITY_DENIED"
  | "CENTRAL_PAT_UNAVAILABLE"
  | "REPOSITORY_NOT_ACCESSIBLE"
  | "REPOSITORY_PUBLIC"
  | "PERSISTENCE_CONFLICT"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "CONFIGURATION_INVALID"
  | "STORAGE_OPERATION_ERROR";

export class CentralStorageError extends Error {
  public readonly code: CentralStorageErrorCode;
  public readonly category: CentralStorageErrorCategory;
  public readonly httpStatus: number;
  public readonly rawCode: string;
  public readonly remediation?: string;

  constructor(options: {
    code: CentralStorageErrorCode;
    category: CentralStorageErrorCategory;
    message: string;
    httpStatus: number;
    rawCode?: string;
    remediation?: string;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = "CentralStorageError";
    this.code = options.code;
    this.category = options.category;
    this.httpStatus = options.httpStatus;
    this.rawCode = options.rawCode ?? options.code;
    this.remediation = options.remediation;
  }
}

export interface DiscoveredStorageApplication {
  applicationId: string;
  name: string;
  primaryOrigin: string;
  callbackUrl: string;
  allowedRedirectUris?: string[];
  status: string;
  ownershipVerificationStatus?: string;
}

export interface NormalizedRepositoryCapabilities {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  repositoryCreate: boolean;
}

export interface AssignedCentralRepository {
  owner: string;
  name: string;
  fullName: string;
  private?: boolean;
  defaultBranch?: string;
  capabilities: NormalizedRepositoryCapabilities;
}

export interface CentralStorageCapabilitiesResponse {
  applicationId: string;
  enabled: boolean;
  enabledModes: Array<"user_owned" | "yetvast_owned">;
  userOwned: {
    enabled: boolean;
    available: boolean;
    allowConnect: boolean;
    allowRepositoryDiscovery: boolean;
    allowRepositoryCreate: boolean;
    allowFileRead: boolean;
    allowFileCreate: boolean;
    allowFileUpdate: boolean;
    allowFileDelete: boolean;
    allowedRepoPatterns?: string[];
  };
  yetVastOwned: {
    enabled: boolean;
    available: boolean;
    allowRepositoryCreate: boolean;
    repositoryOwner: string | null;
    assignedRepositories: AssignedCentralRepository[];
  };
}

export interface CentralStorageStatusResponse {
  connected: boolean;
  storageMode: "user_owned" | "yetvast_owned";
  serviceAvailable?: boolean;
  authMechanism?: "github_pat" | "oauth_token" | null;
  enabledModes: Array<"user_owned" | "yetvast_owned">;
  capabilities: CentralStorageCapabilitiesResponse;
}

export type CentralStorageOperationName =
  | "list_repositories"
  | "get_repository"
  | "inspect_repository"
  | "get_default_branch"
  | "get_file"
  | "read_file"
  | "get_file_sha"
  | "put_file"
  | "create_file"
  | "update_file"
  | "delete_file"
  | "list_tree"
  | "is_repo_safe_to_init"
  | "upload_batch"
  | "create_repository"
  | "ensure_private_repository";

export interface CentralStorageOperationPayload {
  operation: CentralStorageOperationName;
  owner?: string;
  repository?: string;
  path?: string;
  ref?: string;
  branch?: string;
  contentBase64?: string;
  message?: string;
  expectedSha?: string;
  retryOnConflict?: boolean;
  sha?: string;
  recursive?: boolean;
  allowedFiles?: string[];
  files?: Array<{
    path: string;
    contentBase64: string;
    message: string;
  }>;
  rollbackMessage?: string;
  description?: string;
  autoInit?: boolean;
  private?: boolean;
}

export interface CentralStorageOperationResult<T = unknown> {
  ok: true;
  storageMode: "yetvast_owned";
  operation: CentralStorageOperationName;
  applicationId: string;
  owner?: string;
  repository?: string;
  data: T;
}

export interface CentralRepoMetadata {
  id: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  private: boolean;
  defaultBranch: string;
  description?: string | null;
  updatedAt?: string | null;
}

export interface CentralFileContentData {
  file: {
    path: string;
    contentBase64: string;
    sha: string;
    size: number;
    contentType: string;
  } | null;
}

export interface CentralTreeEntry {
  path: string;
  mode?: string;
  type: "blob" | "tree" | "commit" | string;
  sha: string;
  size?: number;
}

export interface CentralClientRuntimeConfig {
  authServerOrigin: string;
  clientSecret: string;
  origin?: string;
}

function assertServerRuntime(): void {
  if (typeof (globalThis as { window?: unknown }).window !== "undefined") {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "APPLICATION_AUTH_ERROR",
      message: "Central storage client cannot execute in a browser runtime.",
      httpStatus: 500,
    });
  }
}

function normalizeOriginUrl(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "APPLICATION_AUTH_ERROR",
      message: `${label} cannot be empty.`,
      httpStatus: 500,
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "APPLICATION_AUTH_ERROR",
      message: `${label} "${raw}" is not a valid URL.`,
      httpStatus: 500,
    });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "APPLICATION_AUTH_ERROR",
      message: `${label} must use http: or https: protocol.`,
      httpStatus: 500,
    });
  }
  return parsed.origin.toLowerCase();
}

export function resolveCentralAuthConfig(options?: {
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  clientSecret?: string | undefined;
}): CentralClientRuntimeConfig {
  assertServerRuntime();

  const rawAuthOrigin =
    options?.authServerOrigin?.trim() ||
    process.env.YETVAST_AUTH_ORIGIN?.trim() ||
    "https://auth.yetvast.com";
  const authServerOrigin = normalizeOriginUrl(rawAuthOrigin, "YETVAST_AUTH_ORIGIN");

  const clientSecret =
    options?.clientSecret !== undefined
      ? options.clientSecret.trim()
      : process.env.YETVAST_AUTH_CLIENT_SECRET?.trim() || "";

  if (!clientSecret) {
    throw new CentralStorageError({
      code: "MISSING_CLIENT_SECRET",
      category: "APPLICATION_AUTH_ERROR",
      message:
        "Application credential YETVAST_AUTH_CLIENT_SECRET is not configured on the VMV server.",
      httpStatus: 503,
      remediation:
        "Generate a Client Secret for this application in Yet Vast Auth and set YETVAST_AUTH_CLIENT_SECRET in the server environment variables.",
    });
  }

  const configuredOriginRaw =
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  const normalizedConfigured = configuredOriginRaw
    ? normalizeOriginUrl(configuredOriginRaw, "NEXT_PUBLIC_APP_ORIGIN")
    : undefined;
  const normalizedRequest = options?.requestOrigin?.trim()
    ? normalizeOriginUrl(options.requestOrigin, "Request origin")
    : undefined;

  if (normalizedConfigured && normalizedRequest && normalizedConfigured !== normalizedRequest) {
    throw new CentralStorageError({
      code: "ORIGIN_MISMATCH",
      category: "ORIGIN_MISMATCH",
      message: `Request origin "${normalizedRequest}" does not match configured application origin "${normalizedConfigured}".`,
      httpStatus: 400,
      remediation:
        "Ensure NEXT_PUBLIC_APP_ORIGIN matches the deployed domain and the application's registered primaryOrigin in Yet Vast Auth.",
    });
  }

  return {
    authServerOrigin,
    clientSecret,
    origin: normalizedConfigured ?? normalizedRequest,
  };
}

/**
 * Strips any GitHub URLs or token-like strings from upstream error text before
 * returning errors to callers or UI layers.
 */
export function sanitizeUpstreamErrorMessage(message: string): string {
  return message
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}\b|\bgithub_pat_[A-Za-z0-9_]{10,}\b/g, "[REDACTED]")
    .replace(/https?:\/\/(?:api\.)?github\.com[^\s"')]*?/gi, "[central-storage]");
}

function mapAuthorityError(
  endpoint: string,
  status: number,
  payload: Record<string, unknown>,
): CentralStorageError {
  const rawCode =
    typeof payload.error === "string"
      ? payload.error
      : typeof payload.code === "string"
        ? payload.code
        : "UNKNOWN_ERROR";
  const rawMessage = sanitizeUpstreamErrorMessage(
    typeof payload.safeMessage === "string"
      ? payload.safeMessage
      : typeof payload.message === "string"
        ? payload.message
        : `Yet Vast Auth request to ${endpoint} failed (HTTP ${status}).`,
  );
  const lower = rawMessage.toLowerCase();

  // Application authentication & registration errors (never classify as GitHub errors)
  if (rawCode === "INVALID_CLIENT_CREDENTIALS" || (endpoint === "/api/applications/discover" && status === 401)) {
    return new CentralStorageError({
      code: "INVALID_CLIENT_CREDENTIALS",
      category: "APPLICATION_AUTH_ERROR",
      rawCode,
      httpStatus: 401,
      message:
        "Application authentication failed: YETVAST_AUTH_CLIENT_SECRET is invalid for this application registration.",
      remediation:
        "Verify or regenerate the Client Secret for this application in Yet Vast Auth and update YETVAST_AUTH_CLIENT_SECRET in the deployment environment.",
    });
  }

  if (
    rawCode === "APPLICATION_PENDING_APPROVAL" ||
    rawCode === "APPLICATION_REJECTED" ||
    rawCode === "APPLICATION_SUSPENDED" ||
    rawCode === "APPLICATION_DELETED" ||
    rawCode === "APPLICATION_DELETION_REQUESTED" ||
    lower.includes("must be approved") ||
    lower.includes("only approved applications")
  ) {
    return new CentralStorageError({
      code: "APPLICATION_NOT_APPROVED",
      category: "APPLICATION_NOT_APPROVED",
      rawCode,
      httpStatus: 403,
      message: rawMessage || "Application registration is not approved in Yet Vast Auth.",
      remediation:
        "Approve the application registration in Yet Vast Auth before enabling central storage.",
    });
  }

  if (rawCode === "APPLICATION_NOT_REGISTERED") {
    return new CentralStorageError({
      code: "APPLICATION_NOT_REGISTERED",
      category: "APPLICATION_AUTH_ERROR",
      rawCode,
      httpStatus: status || 404,
      message: "Application registration could not be found in Yet Vast Auth.",
      remediation:
        "Verify the application is registered in Yet Vast Auth and matches this deployment's origin.",
    });
  }

  if (
    rawCode === "ORIGIN_MISMATCH" ||
    rawCode === "INVALID_REDIRECT_URI" ||
    (endpoint === "/api/applications/discover" &&
      (lower.includes("origin") || lower.includes("mismatch")))
  ) {
    return new CentralStorageError({
      code: "ORIGIN_MISMATCH",
      category: "ORIGIN_MISMATCH",
      rawCode,
      httpStatus: 400,
      message: rawMessage || "Application origin does not match the registered origin in Yet Vast Auth.",
      remediation:
        "Align NEXT_PUBLIC_APP_ORIGIN and the deployed URL with the primaryOrigin registered in Yet Vast Auth.",
    });
  }

  if (rawCode === "SERVICE_NOT_ENABLED" || lower.includes("yet vast-owned") && lower.includes("not authorized")) {
    return new CentralStorageError({
      code: "STORAGE_POLICY_DISABLED",
      category: "STORAGE_POLICY_DISABLED",
      rawCode,
      httpStatus: 403,
      message:
        "Central Yet Vast-Owned storage policy is disabled for this application in Yet Vast Auth.",
      remediation:
        "Enable Yet Vast-Owned storage for this application in Yet Vast Auth Admin.",
    });
  }

  if (
    rawCode === "PROVIDER_DISABLED" ||
    rawCode === "SERVICE_GRANT_EXPIRED" ||
    lower.includes("central github pat") ||
    lower.includes("pat storage is not configured") ||
    lower.includes("credential") && endpoint === "/api/services/github/storage"
  ) {
    return new CentralStorageError({
      code: "CENTRAL_PAT_UNAVAILABLE",
      category: "CENTRAL_PAT_UNAVAILABLE",
      rawCode,
      httpStatus: status === 401 ? 503 : status || 503,
      message:
        "Central storage service credential is currently unavailable or invalid in Yet Vast Auth.",
      remediation:
        "A Yet Vast Auth platform administrator must verify the central storage credential configuration and health.",
    });
  }

  if (rawCode === "SERVICE_PERMISSION_INSUFFICIENT") {
    if (lower.includes("not assigned") || lower.includes("not authorized to access the requested repository")) {
      return new CentralStorageError({
        code: "REPOSITORY_NOT_ASSIGNED",
        category: "REPOSITORY_NOT_ASSIGNED",
        rawCode,
        httpStatus: 403,
        message: "The designated storage repository is not assigned to this application in Yet Vast Auth.",
        remediation:
          "Assign the application's private storage repository in Yet Vast Auth Admin with required capabilities.",
      });
    }
    return new CentralStorageError({
      code: "CAPABILITY_DENIED",
      category: "CAPABILITY_DENIED",
      rawCode,
      httpStatus: 403,
      message: rawMessage || "The application lacks permission for the requested central storage operation.",
      remediation:
        "Review and enable the required read, create, update, and delete permissions on the repository assignment in Yet Vast Auth Admin.",
    });
  }

  if (rawCode === "SERVICE_GRANT_NOT_FOUND" || status === 404) {
    return new CentralStorageError({
      code: "REPOSITORY_NOT_ACCESSIBLE",
      category: "REPOSITORY_NOT_ACCESSIBLE",
      rawCode,
      httpStatus: 404,
      message: rawMessage || "Assigned central storage repository or resource was not found.",
      remediation:
        "Confirm the assigned private repository exists and is accessible to Yet Vast Auth.",
    });
  }

  if (rawCode === "PERSISTENCE_CONFLICT" || status === 409) {
    return new CentralStorageError({
      code: "PERSISTENCE_CONFLICT",
      category: "STORAGE_OPERATION_ERROR",
      rawCode,
      httpStatus: 409,
      message: rawMessage || "Storage conflict occurred; please retry the operation.",
    });
  }

  if (rawCode === "RATE_LIMITED" || status === 429) {
    return new CentralStorageError({
      code: "RATE_LIMITED",
      category: "SERVICE_UNAVAILABLE",
      rawCode,
      httpStatus: 429,
      message: "Central storage rate limit reached. Please retry shortly.",
    });
  }

  if (rawCode === "CONFIGURATION_INVALID") {
    if (lower.includes("private")) {
      return new CentralStorageError({
        code: "REPOSITORY_PUBLIC",
        category: "REPOSITORY_PUBLIC",
        rawCode,
        httpStatus: 400,
        message: "Assigned central storage repository must be private.",
        remediation: "Change repository visibility to private immediately.",
      });
    }
    return new CentralStorageError({
      code: "CONFIGURATION_INVALID",
      category: "APPLICATION_AUTH_ERROR",
      rawCode,
      httpStatus: status || 400,
      message: rawMessage,
    });
  }

  if (rawCode === "PROVIDER_UNAVAILABLE" || status === 502 || status === 503 || status === 504) {
    return new CentralStorageError({
      code: "SERVICE_UNAVAILABLE",
      category: "SERVICE_UNAVAILABLE",
      rawCode,
      httpStatus: status || 503,
      message: rawMessage || "Yet Vast Auth central storage service is temporarily unavailable.",
    });
  }

  return new CentralStorageError({
    code: "STORAGE_OPERATION_ERROR",
    category: "STORAGE_OPERATION_ERROR",
    rawCode,
    httpStatus: status || 502,
    message: rawMessage,
  });
}

async function postJson<T>(
  config: CentralClientRuntimeConfig,
  endpointPath: string,
  body: Record<string, unknown>,
  fetchImpl?: typeof fetch,
): Promise<T> {
  const fetchFn = fetchImpl ?? fetch;
  const url = `${config.authServerOrigin}${endpointPath}`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch (err) {
    throw new CentralStorageError({
      code: "SERVICE_UNAVAILABLE",
      category: "SERVICE_UNAVAILABLE",
      message: `Unable to reach Yet Vast Auth at ${config.authServerOrigin}.`,
      httpStatus: 503,
      remediation: "Check network connectivity and verify YETVAST_AUTH_ORIGIN.",
      cause: err,
    });
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw mapAuthorityError(endpointPath, response.status, payload);
  }
  return payload as unknown as T;
}

/**
 * Authenticates VMV against Yet Vast Auth using `YETVAST_AUTH_CLIENT_SECRET` (and optional
 * registered origin) via `POST /api/applications/discover`.
 */
export async function discoverApplicationForStorage(options?: {
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  clientSecret?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}): Promise<{
  application: DiscoveredStorageApplication;
  config: CentralClientRuntimeConfig;
}> {
  const config = resolveCentralAuthConfig(options);
  const payload = await postJson<DiscoveredStorageApplication>(
    config,
    "/api/applications/discover",
    {
      client_secret: config.clientSecret,
      ...(config.origin ? { origin: config.origin } : {}),
    },
    options?.fetchImpl,
  );

  if (!payload.applicationId || typeof payload.applicationId !== "string") {
    throw new CentralStorageError({
      code: "APPLICATION_NOT_REGISTERED",
      category: "APPLICATION_AUTH_ERROR",
      message: "Yet Vast Auth returned an invalid application registration response.",
      httpStatus: 502,
    });
  }

  if (payload.status && payload.status !== "APPROVED" && payload.status !== "active") {
    throw new CentralStorageError({
      code: "APPLICATION_NOT_APPROVED",
      category: "APPLICATION_NOT_APPROVED",
      message: `Application "${payload.applicationId}" is not approved (status=${payload.status}).`,
      httpStatus: 403,
      remediation: "Approve the application registration in Yet Vast Auth.",
    });
  }

  if (config.origin && payload.primaryOrigin) {
    const discoveredOrigin = normalizeOriginUrl(payload.primaryOrigin, "Discovered primaryOrigin");
    const allowedMatch =
      discoveredOrigin === config.origin ||
      (payload.allowedRedirectUris ?? []).some((uri) => {
        try {
          return normalizeOriginUrl(uri, "Allowed redirect URI") === config.origin;
        } catch {
          return false;
        }
      });
    if (!allowedMatch) {
      throw new CentralStorageError({
        code: "ORIGIN_MISMATCH",
        category: "ORIGIN_MISMATCH",
        message: `Application origin "${config.origin}" does not match registered origin "${discoveredOrigin}" for "${payload.applicationId}".`,
        httpStatus: 400,
        remediation:
          "Ensure NEXT_PUBLIC_APP_ORIGIN and request host match the primaryOrigin registered in Yet Vast Auth.",
      });
    }
  }

  return { application: payload, config };
}

export async function getCentralStorageCapabilities(params: {
  applicationId: string;
  config: CentralClientRuntimeConfig;
  fetchImpl?: typeof fetch | undefined;
}): Promise<CentralStorageCapabilitiesResponse> {
  return postJson<CentralStorageCapabilitiesResponse>(
    params.config,
    "/api/services/github/capabilities",
    {
      app_id: params.applicationId,
      client_secret: params.config.clientSecret,
    },
    params.fetchImpl,
  );
}

export async function getCentralStorageStatus(params: {
  applicationId: string;
  config: CentralClientRuntimeConfig;
  fetchImpl?: typeof fetch | undefined;
}): Promise<CentralStorageStatusResponse> {
  return postJson<CentralStorageStatusResponse>(
    params.config,
    "/api/services/github/status",
    {
      app_id: params.applicationId,
      client_secret: params.config.clientSecret,
      storage_mode: "yetvast_owned",
    },
    params.fetchImpl,
  );
}

export async function invokeCentralStorageOperation<T = unknown>(params: {
  applicationId: string;
  config: CentralClientRuntimeConfig;
  payload: CentralStorageOperationPayload;
  fetchImpl?: typeof fetch | undefined;
}): Promise<CentralStorageOperationResult<T>> {
  return postJson<CentralStorageOperationResult<T>>(
    params.config,
    "/api/services/github/storage",
    {
      app_id: params.applicationId,
      client_secret: params.config.clientSecret,
      storage_mode: "yetvast_owned",
      ...params.payload,
    },
    params.fetchImpl,
  );
}
