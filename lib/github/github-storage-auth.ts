/** Opens the private central storage repository and reports whether it is ready to use. */
import {
  CentralStorageError,
  connectToCentralStorage,
  getCentralStorageStatus,
  runStorageOperation,
  type CentralStorageErrorCategory,
  type RepositoryInfo,
  type StorageOperations,
} from "./yetvast-central-storage-client";

export const DATA_REPO_NAME = "YVSApps_Data_VastMatchesVerse" as const;

export interface CentralStorage {
  owner: string;
  repo: string;
  branch: string;
  allowRepositoryCreate: boolean;
  run<Name extends keyof StorageOperations>(
    operation: Name,
    params: StorageOperations[Name]["params"]
  ): Promise<StorageOperations[Name]["result"]>;
}

export function isCentralStorageConfigured(): boolean {
  return Boolean(process.env.YETVAST_AUTH_CLIENT_SECRET?.trim());
}

/**
 * Checks the application, storage policy and repository assignment with Yet Vast Auth and returns a
 * handle for storage operations. Never exposes credentials.
 */
export async function openCentralStorage(requestOrigin?: string): Promise<CentralStorage> {
  const config = await connectToCentralStorage(requestOrigin);
  const status = await getCentralStorageStatus(config);
  const policy = status.capabilities?.yetVastOwned;
  if (!policy?.enabled) throw new CentralStorageError("STORAGE_POLICY_DISABLED");
  if (!policy.available || status.serviceAvailable === false) {
    throw new CentralStorageError("CENTRAL_PAT_UNAVAILABLE");
  }

  const assignments = (policy.assignedRepositories ?? []).filter(
    ({ name }) => name.toLowerCase() === DATA_REPO_NAME.toLowerCase()
  );
  if (assignments.length > 1) {
    throw new CentralStorageError("REPOSITORY_NOT_ASSIGNED", {
      message: `Multiple repositories named "${DATA_REPO_NAME}" are assigned in Yet Vast Auth. Keep only one.`,
    });
  }
  const [assignment] = assignments;
  if (!assignment?.owner?.trim()) throw new CentralStorageError("REPOSITORY_NOT_ASSIGNED");

  const { capabilities } = assignment;
  const missing = (["read", "create", "update", "delete"] as const)
    .filter((capability) => !capabilities[capability])
    .map((capability) => capability[0]!.toUpperCase() + capability.slice(1));
  if (missing.length > 0) {
    throw new CentralStorageError("CAPABILITY_DENIED", {
      message: `Central storage assignment for "${DATA_REPO_NAME}" is missing required permissions: ${missing.join(", ")}.`,
    });
  }

  const repository = { owner: assignment.owner, repo: assignment.name };
  return {
    ...repository,
    branch: assignment.defaultBranch || process.env.GITHUB_REPO_BRANCH?.trim() || "main",
    allowRepositoryCreate: Boolean(policy.allowRepositoryCreate && capabilities.repositoryCreate),
    run: (operation, params) => runStorageOperation(config, repository, operation, params),
  };
}

async function inspectRepository(storage: CentralStorage): Promise<RepositoryInfo | null> {
  const { repository } = await storage.run("inspect_repository", {});
  if (repository && !repository.private) throw new CentralStorageError("REPOSITORY_PUBLIC");
  return repository;
}

/** Opens storage for writing: refuses to save anything while the repository is not private. */
export async function openPrivateStorage(requestOrigin?: string): Promise<CentralStorage> {
  const storage = await openCentralStorage(requestOrigin);
  const repository = await inspectRepository(storage);
  if (!repository) throw new CentralStorageError("REPOSITORY_NOT_ACCESSIBLE");
  return { ...storage, branch: repository.defaultBranch || storage.branch };
}

/** What the VMVAdmin sees about central storage: never tokens, account names or addresses. */
export interface GitHubConnectionStatusDto {
  connected: boolean;
  connectionStatus:
    | "READY"
    | "APP_NOT_AUTHORIZED"
    | "CONFIG_ERROR"
    | "REPO_MISSING"
    | "REPO_PUBLIC"
    | "ERROR";
  centralStatusLabel: "Central Storage: Connected" | "Central Storage: Configuration Required";
  repoName: string;
  error?: string;
  errorCode?: string;
  errorCategory?: string;
  remediation?: string;
}

const CONNECTION_STATUS: Record<
  CentralStorageErrorCategory,
  GitHubConnectionStatusDto["connectionStatus"]
> = {
  APPLICATION_AUTH_ERROR: "CONFIG_ERROR",
  APPLICATION_NOT_APPROVED: "CONFIG_ERROR",
  ORIGIN_MISMATCH: "CONFIG_ERROR",
  CENTRAL_PAT_UNAVAILABLE: "CONFIG_ERROR",
  STORAGE_POLICY_DISABLED: "APP_NOT_AUTHORIZED",
  REPOSITORY_NOT_ASSIGNED: "APP_NOT_AUTHORIZED",
  CAPABILITY_DENIED: "APP_NOT_AUTHORIZED",
  REPOSITORY_PUBLIC: "REPO_PUBLIC",
  REPOSITORY_NOT_ACCESSIBLE: "REPO_MISSING",
  SERVICE_UNAVAILABLE: "ERROR",
  STORAGE_OPERATION_ERROR: "ERROR",
};

/** Storage health for the VMVAdmin page. Reports problems instead of throwing them. */
export async function checkGitHubConnectionStatus(
  requestOrigin?: string
): Promise<GitHubConnectionStatusDto> {
  try {
    await openPrivateStorage(requestOrigin);
    return {
      connected: true,
      connectionStatus: "READY",
      centralStatusLabel: "Central Storage: Connected",
      repoName: DATA_REPO_NAME,
    };
  } catch (error) {
    const known =
      error instanceof CentralStorageError
        ? error
        : new CentralStorageError("STORAGE_OPERATION_ERROR", { cause: error });
    if (known !== error) console.error("Unexpected central storage failure:", error);
    return {
      connected: false,
      connectionStatus: CONNECTION_STATUS[known.category],
      centralStatusLabel: "Central Storage: Configuration Required",
      repoName: DATA_REPO_NAME,
      error: known.message,
      errorCode: known.code,
      errorCategory: known.category,
      remediation: known.remediation,
    };
  }
}

/** Creates the private repository if it is missing and Yet Vast Auth allows that. */
export async function provisionVmvRepository(
  requestOrigin?: string
): Promise<{ alreadyExists: boolean }> {
  const storage = await openCentralStorage(requestOrigin);
  if (await inspectRepository(storage)) return { alreadyExists: true };
  if (!storage.allowRepositoryCreate) {
    throw new CentralStorageError("CAPABILITY_DENIED", {
      message: `Repository "${storage.repo}" does not exist and central repository creation is disabled in Yet Vast Auth.`,
    });
  }
  const { alreadyExists } = await storage.run("ensure_private_repository", {
    private: true,
    autoInit: true,
    description: "Private storage managed centrally by Yet Vast Solutions",
  });
  return { alreadyExists };
}
