/**
 * Server-only client for Yet Vast Auth's central storage API (`storage_mode: "yetvast_owned"`).
 *
 * Every storage operation runs inside Yet Vast Auth: this app proves who it is with
 * `YETVAST_AUTH_CLIENT_SECRET` and never holds GitHub credentials. The repository owner always comes
 * from Yet Vast Auth, never from this code.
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

interface ErrorDefinition {
  category: CentralStorageErrorCategory;
  status: number;
  message: string;
  remediation?: string;
}

const ERROR_DEFINITIONS = {
  MISSING_CLIENT_SECRET: {
    category: "APPLICATION_AUTH_ERROR",
    status: 503,
    message:
      "Application credential YETVAST_AUTH_CLIENT_SECRET is not configured on the VMV server.",
    remediation:
      "Generate a Client Secret for this application in Yet Vast Auth and set YETVAST_AUTH_CLIENT_SECRET in the server environment variables.",
  },
  INVALID_CLIENT_CREDENTIALS: {
    category: "APPLICATION_AUTH_ERROR",
    status: 401,
    message:
      "Application authentication failed: YETVAST_AUTH_CLIENT_SECRET is invalid for this application registration.",
    remediation:
      "Verify or regenerate the Client Secret for this application in Yet Vast Auth and update YETVAST_AUTH_CLIENT_SECRET in the deployment environment.",
  },
  CONFIGURATION_INVALID: {
    category: "APPLICATION_AUTH_ERROR",
    status: 500,
    message: "The central storage configuration is invalid.",
  },
  APPLICATION_NOT_REGISTERED: {
    category: "APPLICATION_AUTH_ERROR",
    status: 404,
    message: "Application registration could not be found in Yet Vast Auth.",
    remediation:
      "Verify the application is registered in Yet Vast Auth and matches this deployment's origin.",
  },
  APPLICATION_NOT_APPROVED: {
    category: "APPLICATION_NOT_APPROVED",
    status: 403,
    message: "Application registration is not approved in Yet Vast Auth.",
    remediation:
      "Approve the application registration in Yet Vast Auth before enabling central storage.",
  },
  ORIGIN_MISMATCH: {
    category: "ORIGIN_MISMATCH",
    status: 400,
    message: "Application origin does not match the registered origin in Yet Vast Auth.",
    remediation:
      "Align NEXT_PUBLIC_APP_ORIGIN and the deployed URL with the primaryOrigin registered in Yet Vast Auth.",
  },
  STORAGE_POLICY_DISABLED: {
    category: "STORAGE_POLICY_DISABLED",
    status: 403,
    message:
      "Central Yet Vast-Owned storage policy is disabled for this application in Yet Vast Auth.",
    remediation: "Enable Yet Vast-Owned storage for this application in Yet Vast Auth Admin.",
  },
  REPOSITORY_NOT_ASSIGNED: {
    category: "REPOSITORY_NOT_ASSIGNED",
    status: 403,
    message:
      "The designated storage repository is not assigned to this application in Yet Vast Auth.",
    remediation:
      "Assign the application's private storage repository in Yet Vast Auth Admin with Read, Create, Update, and Delete permissions.",
  },
  CAPABILITY_DENIED: {
    category: "CAPABILITY_DENIED",
    status: 403,
    message: "The application lacks permission for the requested central storage operation.",
    remediation:
      "Review and enable the required read, create, update, and delete permissions on the repository assignment in Yet Vast Auth Admin.",
  },
  CENTRAL_PAT_UNAVAILABLE: {
    category: "CENTRAL_PAT_UNAVAILABLE",
    status: 503,
    message:
      "Central storage service credential is currently unavailable or invalid in Yet Vast Auth.",
    remediation:
      "A Yet Vast Auth platform administrator must verify the central storage credential configuration and health.",
  },
  REPOSITORY_NOT_ACCESSIBLE: {
    category: "REPOSITORY_NOT_ACCESSIBLE",
    status: 404,
    message: "Assigned central storage repository or resource was not found.",
    remediation:
      "Confirm the assigned private repository exists and is accessible to Yet Vast Auth.",
  },
  REPOSITORY_PUBLIC: {
    category: "REPOSITORY_PUBLIC",
    status: 403,
    message:
      "The assigned central storage repository is not private. Storage is blocked until it is private.",
    remediation: "Set repository visibility to private in GitHub immediately.",
  },
  PERSISTENCE_CONFLICT: {
    category: "STORAGE_OPERATION_ERROR",
    status: 409,
    message: "Storage conflict occurred; please retry the operation.",
  },
  RATE_LIMITED: {
    category: "SERVICE_UNAVAILABLE",
    status: 429,
    message: "Central storage rate limit reached. Please retry shortly.",
  },
  SERVICE_UNAVAILABLE: {
    category: "SERVICE_UNAVAILABLE",
    status: 503,
    message: "Yet Vast Auth central storage service is temporarily unavailable.",
    remediation: "Check network connectivity and verify YETVAST_AUTH_ORIGIN.",
  },
  INVALID_STORAGE_PATH: {
    category: "STORAGE_OPERATION_ERROR",
    status: 400,
    message: "Invalid storage path.",
  },
  STORAGE_OPERATION_ERROR: {
    category: "STORAGE_OPERATION_ERROR",
    status: 502,
    message: "The central storage operation failed.",
  },
} satisfies Record<string, ErrorDefinition>;

export type CentralStorageErrorCode = keyof typeof ERROR_DEFINITIONS;

/** Written for administrators: pages for members only ever show a generic message instead. */
export class CentralStorageError extends Error {
  readonly category: CentralStorageErrorCategory;
  readonly status: number;
  readonly remediation?: string;

  constructor(
    readonly code: CentralStorageErrorCode,
    options: { message?: string; status?: number; cause?: unknown } = {}
  ) {
    const definition: ErrorDefinition = ERROR_DEFINITIONS[code];
    super(options.message || definition.message, { cause: options.cause });
    this.name = "CentralStorageError";
    this.category = definition.category;
    this.status = options.status ?? definition.status;
    this.remediation = definition.remediation;
  }
}

export interface RepositoryCapabilities {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  repositoryCreate: boolean;
}

export interface AssignedRepository {
  owner: string;
  name: string;
  defaultBranch?: string;
  capabilities: RepositoryCapabilities;
}

export interface CentralStorageStatus {
  serviceAvailable?: boolean;
  capabilities?: {
    yetVastOwned?: {
      enabled: boolean;
      available: boolean;
      allowRepositoryCreate: boolean;
      assignedRepositories?: AssignedRepository[];
    };
  };
}

export interface RepositoryInfo {
  id: number;
  name: string;
  ownerLogin: string;
  private: boolean;
  defaultBranch: string;
}

/** What each storage operation needs besides the repository, and what it returns. */
export interface StorageOperations {
  inspect_repository: { params: object; result: { repository: RepositoryInfo | null } };
  ensure_private_repository: {
    params: { private: true; autoInit: true; description: string };
    result: { alreadyExists: boolean; repository: RepositoryInfo };
  };
  read_file: {
    params: { path: string; ref: string };
    result: {
      file: {
        path: string;
        contentBase64: string;
        sha: string;
        size: number;
        contentType: string;
      } | null;
    };
  };
  get_file_sha: { params: { path: string; ref: string }; result: { sha: string | null } };
  put_file: {
    params: {
      path: string;
      branch: string;
      contentBase64: string;
      message: string;
      expectedSha?: string;
      retryOnConflict: boolean;
    };
    result: { path: string; sha: string };
  };
  delete_file: {
    params: { path: string; branch: string; message: string; sha?: string };
    result: { deleted: boolean };
  };
  upload_batch: {
    params: {
      branch: string;
      files: Array<{ path: string; contentBase64: string; message: string }>;
      rollbackMessage: string;
    };
    result: unknown;
  };
}

export interface CentralClientConfig {
  authServerOrigin: string;
  clientSecret: string;
  applicationId: string;
}

const LOOKUP_TIMEOUT_MS = 15_000;
const STORAGE_TIMEOUT_MS = 60_000;

function normalizeOrigin(raw: string, label: string): string {
  try {
    const url = new URL(raw.trim());
    if (url.protocol === "http:" || url.protocol === "https:") return url.origin.toLowerCase();
  } catch {
    // Reported below.
  }
  throw new CentralStorageError("CONFIGURATION_INVALID", {
    message: `${label} "${raw}" is not a valid http(s) URL.`,
  });
}

/** Removes GitHub addresses and token-like text from messages that came from upstream. */
function sanitizeUpstreamMessage(message: string): string {
  return message
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g, "[REDACTED]")
    .replace(/https?:\/\/(?:api\.)?github\.com[^\s"')]*/gi, "[central-storage]");
}

function toCentralStorageError(
  endpoint: string,
  status: number,
  payload: Record<string, unknown>
): CentralStorageError {
  const text = (...keys: string[]) =>
    keys.map((key) => payload[key]).find((value) => typeof value === "string") as
      | string
      | undefined;
  const upstreamCode = text("error", "code") ?? "UNKNOWN_ERROR";
  const message = sanitizeUpstreamMessage(
    text("safeMessage", "message") ??
      `Yet Vast Auth request to ${endpoint} failed (HTTP ${status}).`
  );
  const lower = message.toLowerCase();
  const isDiscovery = endpoint === DISCOVER_PATH;

  if (upstreamCode === "INVALID_CLIENT_CREDENTIALS" || (isDiscovery && status === 401)) {
    return new CentralStorageError("INVALID_CLIENT_CREDENTIALS");
  }
  if (
    /^APPLICATION_(PENDING_APPROVAL|REJECTED|SUSPENDED|DELETED|DELETION_REQUESTED)$/.test(
      upstreamCode
    ) ||
    lower.includes("must be approved") ||
    lower.includes("only approved applications")
  ) {
    return new CentralStorageError("APPLICATION_NOT_APPROVED", { message });
  }
  if (upstreamCode === "APPLICATION_NOT_REGISTERED") {
    return new CentralStorageError("APPLICATION_NOT_REGISTERED");
  }
  if (
    upstreamCode === "ORIGIN_MISMATCH" ||
    upstreamCode === "INVALID_REDIRECT_URI" ||
    (isDiscovery && /origin|mismatch/.test(lower))
  ) {
    return new CentralStorageError("ORIGIN_MISMATCH", { message });
  }
  if (
    upstreamCode === "SERVICE_NOT_ENABLED" ||
    (lower.includes("yet vast-owned") && lower.includes("not authorized"))
  ) {
    return new CentralStorageError("STORAGE_POLICY_DISABLED");
  }
  if (
    upstreamCode === "PROVIDER_DISABLED" ||
    upstreamCode === "SERVICE_GRANT_EXPIRED" ||
    lower.includes("central github pat") ||
    lower.includes("pat storage is not configured") ||
    (lower.includes("credential") && endpoint === STORAGE_PATH)
  ) {
    return new CentralStorageError("CENTRAL_PAT_UNAVAILABLE");
  }
  if (upstreamCode === "SERVICE_PERMISSION_INSUFFICIENT") {
    return /not assigned|not authorized to access the requested repository/.test(lower)
      ? new CentralStorageError("REPOSITORY_NOT_ASSIGNED")
      : new CentralStorageError("CAPABILITY_DENIED", { message });
  }
  if (upstreamCode === "SERVICE_GRANT_NOT_FOUND" || status === 404) {
    return new CentralStorageError("REPOSITORY_NOT_ACCESSIBLE", { message });
  }
  if (upstreamCode === "PERSISTENCE_CONFLICT" || status === 409) {
    return new CentralStorageError("PERSISTENCE_CONFLICT", { message });
  }
  if (upstreamCode === "RATE_LIMITED" || status === 429) {
    return new CentralStorageError("RATE_LIMITED");
  }
  if (upstreamCode === "CONFIGURATION_INVALID") {
    return lower.includes("private")
      ? new CentralStorageError("REPOSITORY_PUBLIC")
      : new CentralStorageError("CONFIGURATION_INVALID", { message, status });
  }
  if (upstreamCode === "PROVIDER_UNAVAILABLE" || [502, 503, 504].includes(status)) {
    return new CentralStorageError("SERVICE_UNAVAILABLE", { message, status });
  }
  return new CentralStorageError("STORAGE_OPERATION_ERROR", { message, status });
}

const DISCOVER_PATH = "/api/applications/discover";
const STATUS_PATH = "/api/services/github/status";
const STORAGE_PATH = "/api/services/github/storage";

async function postJson<T>(
  authServerOrigin: string,
  path: string,
  body: Record<string, unknown>,
  timeoutMs: number
): Promise<T> {
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${authServerOrigin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    payload = await response.json().catch(() => ({}));
  } catch (cause) {
    throw new CentralStorageError("SERVICE_UNAVAILABLE", {
      message: `Unable to reach Yet Vast Auth at ${authServerOrigin}.`,
      cause,
    });
  }
  if (!response.ok) {
    throw toCentralStorageError(path, response.status, (payload ?? {}) as Record<string, unknown>);
  }
  return payload as T;
}

/** Signs this app in to Yet Vast Auth and checks that its registration is usable. */
export async function connectToCentralStorage(
  requestOrigin?: string
): Promise<CentralClientConfig> {
  const clientSecret = process.env.YETVAST_AUTH_CLIENT_SECRET?.trim();
  if (!clientSecret) throw new CentralStorageError("MISSING_CLIENT_SECRET");
  const authServerOrigin = normalizeOrigin(
    process.env.YETVAST_AUTH_ORIGIN?.trim() || "https://auth.yetvast.com",
    "YETVAST_AUTH_ORIGIN"
  );

  const configured = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  const configuredOrigin = configured && normalizeOrigin(configured, "NEXT_PUBLIC_APP_ORIGIN");
  const currentOrigin = requestOrigin && normalizeOrigin(requestOrigin, "Request origin");
  if (configuredOrigin && currentOrigin && configuredOrigin !== currentOrigin) {
    throw new CentralStorageError("ORIGIN_MISMATCH", {
      message: `Request origin "${currentOrigin}" does not match configured application origin "${configuredOrigin}".`,
    });
  }
  const origin = configuredOrigin || currentOrigin;

  const application = await postJson<{
    applicationId?: string;
    primaryOrigin?: string;
    allowedRedirectUris?: string[];
    status?: string;
  }>(
    authServerOrigin,
    DISCOVER_PATH,
    { client_secret: clientSecret, ...(origin ? { origin } : {}) },
    LOOKUP_TIMEOUT_MS
  );

  const { applicationId, primaryOrigin, status } = application;
  if (!applicationId || typeof applicationId !== "string") {
    throw new CentralStorageError("APPLICATION_NOT_REGISTERED", {
      message: "Yet Vast Auth returned an invalid application registration response.",
      status: 502,
    });
  }
  if (status && status !== "APPROVED" && status !== "active") {
    throw new CentralStorageError("APPLICATION_NOT_APPROVED", {
      message: `Application "${applicationId}" is not approved (status=${status}).`,
    });
  }
  const registeredOrigins = [primaryOrigin, ...(application.allowedRedirectUris ?? [])].flatMap(
    (url) => (url && URL.canParse(url) ? [new URL(url).origin.toLowerCase()] : [])
  );
  if (origin && primaryOrigin && !registeredOrigins.includes(origin)) {
    throw new CentralStorageError("ORIGIN_MISMATCH", {
      message: `Application origin "${origin}" does not match registered origin "${primaryOrigin}" for "${applicationId}".`,
    });
  }
  return { authServerOrigin, clientSecret, applicationId };
}

export function getCentralStorageStatus(
  config: CentralClientConfig
): Promise<CentralStorageStatus> {
  return postJson(
    config.authServerOrigin,
    STATUS_PATH,
    {
      app_id: config.applicationId,
      client_secret: config.clientSecret,
      storage_mode: "yetvast_owned",
    },
    LOOKUP_TIMEOUT_MS
  );
}

export async function runStorageOperation<Name extends keyof StorageOperations>(
  config: CentralClientConfig,
  repository: { owner: string; repo: string },
  operation: Name,
  params: StorageOperations[Name]["params"]
): Promise<StorageOperations[Name]["result"]> {
  const response = await postJson<{ data: StorageOperations[Name]["result"] }>(
    config.authServerOrigin,
    STORAGE_PATH,
    {
      app_id: config.applicationId,
      client_secret: config.clientSecret,
      storage_mode: "yetvast_owned",
      operation,
      owner: repository.owner,
      repository: repository.repo,
      ...params,
    },
    STORAGE_TIMEOUT_MS
  );
  return response.data;
}
