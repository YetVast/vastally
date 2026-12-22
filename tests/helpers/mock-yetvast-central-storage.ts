/**
 * Shared in-process mock of Yet Vast Auth's live dual-mode central PAT storage API
 * (`storage_mode: "yetvast_owned"`).
 *
 * Mirrors the exact production contract at `https://auth.yetvast.com`:
 * - POST /api/applications/discover
 * - POST /api/services/github/capabilities
 * - POST /api/services/github/status (with storage_mode: "yetvast_owned")
 * - POST /api/services/github/storage (with storage_mode: "yetvast_owned")
 * - POST /api/services/github/token -> ALWAYS 403 FORBIDDEN (never exposes raw tokens)
 * - No GitHub API calls from consumer code (all operations happen inside Yet Vast Auth).
 */
import crypto from "crypto";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";

export interface MockCentralStorageOptions {
  authOrigin?: string;
  applicationId?: string;
  applicationName?: string;
  primaryOrigin?: string;
  expectedClientSecret?: string;
  applicationStatus?: "APPROVED" | "PENDING" | "SUSPENDED" | "REJECTED";
  yetVastOwnedEnabled?: boolean;
  centralPatAvailable?: boolean;
  assignedOwner?: string;
  assignedRepo?: string;
  repoExists?: boolean;
  repoPrivate?: boolean;
  defaultBranch?: string;
  allowRepositoryCreate?: boolean;
  capabilities?: {
    read: boolean;
    create: boolean;
    update: boolean;
    delete: boolean;
    repositoryCreate: boolean;
  };
  failOnPathSubstring?: string;
  failStatus?: number;
  failErrorCode?: string;
  failMessage?: string;
}

export interface MockCentralStorageController {
  fetchImpl: typeof fetch;
  repoFiles: Map<string, { sha: string; contentBase64: string }>;
  deletedPaths: string[];
  calls: Array<{ endpoint: string; body: Record<string, unknown> }>;
  setState: (patch: Partial<MockCentralStorageOptions>) => void;
}

function detectMime(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    json: "application/json; charset=utf-8",
    md: "text/markdown; charset=utf-8",
    txt: "text/plain; charset=utf-8",
  };
  return map[ext ?? ""] ?? "application/octet-stream";
}

function makeSha(contentBase64: string): string {
  return crypto.createHash("sha1").update(contentBase64).digest("hex");
}

export function createMockYetVastCentralStorage(
  initial: MockCentralStorageOptions = {},
): MockCentralStorageController {
  const state: Required<
    Omit<
      MockCentralStorageOptions,
      "failOnPathSubstring" | "failStatus" | "failErrorCode" | "failMessage"
    >
  > &
    Pick<
      MockCentralStorageOptions,
      "failOnPathSubstring" | "failStatus" | "failErrorCode" | "failMessage"
    > = {
    authOrigin: initial.authOrigin ?? "https://auth.yetvast.com",
    applicationId: initial.applicationId ?? "vmv-yetvast-com",
    applicationName: initial.applicationName ?? "vmv.yetvast.com",
    primaryOrigin: initial.primaryOrigin ?? "http://localhost:3000",
    expectedClientSecret: initial.expectedClientSecret ?? "",
    applicationStatus: initial.applicationStatus ?? "APPROVED",
    yetVastOwnedEnabled: initial.yetVastOwnedEnabled ?? true,
    centralPatAvailable: initial.centralPatAvailable ?? true,
    assignedOwner: initial.assignedOwner ?? "dynamic-yvs-owner",
    assignedRepo: initial.assignedRepo ?? DATA_REPO_NAME,
    repoExists: initial.repoExists ?? true,
    repoPrivate: initial.repoPrivate ?? true,
    defaultBranch: initial.defaultBranch ?? "main",
    allowRepositoryCreate: initial.allowRepositoryCreate ?? true,
    capabilities: initial.capabilities ?? {
      read: true,
      create: true,
      update: true,
      delete: true,
      repositoryCreate: true,
    },
    failOnPathSubstring: initial.failOnPathSubstring,
    failStatus: initial.failStatus,
    failErrorCode: initial.failErrorCode,
    failMessage: initial.failMessage,
  };

  const repoFiles = new Map<string, { sha: string; contentBase64: string }>();
  const deletedPaths: string[] = [];
  const calls: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
  const exclusiveSessions = new Map<
    string,
    { yvUserId: string; activeSessionIdHash: string; issuedAt: string; expiresAt: string }
  >();

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const buildCapabilities = () => ({
    applicationId: state.applicationId,
    enabled: state.yetVastOwnedEnabled,
    enabledModes: state.yetVastOwnedEnabled ? ["yetvast_owned"] : [],
    userOwned: {
      enabled: false,
      available: false,
      allowConnect: false,
      allowRepositoryDiscovery: false,
      allowRepositoryCreate: false,
      allowFileRead: false,
      allowFileCreate: false,
      allowFileUpdate: false,
      allowFileDelete: false,
    },
    yetVastOwned: {
      enabled: state.yetVastOwnedEnabled,
      available: state.yetVastOwnedEnabled && state.centralPatAvailable,
      allowRepositoryCreate: state.allowRepositoryCreate,
      repositoryOwner: state.assignedOwner,
      assignedRepositories: state.assignedRepo
        ? [
            {
              owner: state.assignedOwner,
              name: state.assignedRepo,
              fullName: `${state.assignedOwner}/${state.assignedRepo}`,
              private: state.repoPrivate,
              defaultBranch: state.defaultBranch,
              capabilities: state.capabilities,
            },
          ]
        : [],
    },
  });

  const validateClientSecret = (body: Record<string, unknown>): Response | null => {
    const provided = typeof body.client_secret === "string" ? body.client_secret.trim() : "";
    if (state.expectedClientSecret && provided !== state.expectedClientSecret) {
      return json(
        {
          error: "INVALID_CLIENT_CREDENTIALS",
          message: "Invalid application client credentials.",
          safeMessage: "Invalid application client credentials.",
        },
        401,
      );
    }
    if (!provided) {
      return json(
        {
          error: "INVALID_CLIENT_CREDENTIALS",
          message: "Client secret is required.",
          safeMessage: "Invalid application client credentials.",
        },
        401,
      );
    }
    return null;
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    if (url.origin !== new URL(state.authOrigin).origin) {
      return json(
        { error: "UNEXPECTED_EXTERNAL_CALL", message: `Blocked unexpected call to ${url.toString()}` },
        500,
      );
    }

    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ endpoint: url.pathname, body });

    // Token endpoint is permanently disabled in Yet Vast Auth
    if (url.pathname === "/api/services/github/token") {
      return json(
        {
          error: "FORBIDDEN",
          message:
            "GitHub credentials are never exposed to applications. Use POST /api/services/github/storage instead.",
        },
        403,
      );
    }

    // Connect intent must never be used for Yet Vast-Owned central PAT storage
    if (url.pathname === "/api/services/github/connect-intent") {
      return json(
        {
          error: "SERVICE_NOT_ENABLED",
          message: "User-owned GitHub OAuth connect intents are disabled for Yet Vast-Owned storage.",
        },
        403,
      );
    }

    if (url.pathname === "/api/applications/discover") {
      if ((init?.method ?? "GET").toUpperCase() === "POST") {
        const authErr = validateClientSecret(body);
        if (authErr) return authErr;
      }
      if (state.applicationStatus !== "APPROVED") {
        return json(
          {
            error:
              state.applicationStatus === "PENDING"
                ? "APPLICATION_PENDING_APPROVAL"
                : `APPLICATION_${state.applicationStatus}`,
            message: `Application "${state.applicationId}" is not approved (status=${state.applicationStatus}).`,
            safeMessage: `Application "${state.applicationId}" is not approved.`,
          },
          403,
        );
      }
      if (typeof body.origin === "string" && body.origin && body.origin !== state.primaryOrigin) {
        return json(
          {
            error: "CONFIGURATION_INVALID",
            message: `Origin "${body.origin}" does not match registered origin "${state.primaryOrigin}".`,
            safeMessage: "Origin mismatch.",
          },
          400,
        );
      }
      return json({
        applicationId: state.applicationId,
        name: state.applicationName,
        primaryOrigin: state.primaryOrigin,
        callbackUrl: `${state.primaryOrigin}/api/auth/callback`,
        allowedRedirectUris: [`${state.primaryOrigin}/api/auth/callback`],
        status: state.applicationStatus,
      });
    }

    if (url.pathname === "/api/sessions/exclusive") {
      const authErr = validateClientSecret(body);
      if (authErr) return authErr;
      const appId = String(body.app_id ?? state.applicationId);
      const slotKey = String(body.slot_key ?? "").trim().toLowerCase();
      const sessionIdHash = String(body.session_id_hash ?? "").trim().toLowerCase();
      const key = `${appId}::${slotKey}`;
      const action = String(body.action ?? "");
      if (action === "register") {
        const yvUserId = String(body.yv_user_id ?? "");
        const issuedAt = String(body.issued_at ?? new Date().toISOString());
        const expiresAt = String(body.expires_at ?? "");
        const existing = exclusiveSessions.get(key);
        const replacedPrevious = Boolean(
          existing && existing.activeSessionIdHash && existing.activeSessionIdHash !== sessionIdHash,
        );
        exclusiveSessions.set(key, {
          yvUserId,
          activeSessionIdHash: sessionIdHash,
          issuedAt,
          expiresAt,
        });
        return json({
          ok: true,
          applicationId: appId,
          slotKey,
          yvUserId,
          issuedAt,
          expiresAt,
          replacedPrevious,
        });
      }
      if (action === "validate") {
        const yvUserId = String(body.yv_user_id ?? "");
        const active = exclusiveSessions.get(key);
        if (!active || !active.activeSessionIdHash) {
          return json({ valid: false, reason: "session_revoked" });
        }
        const expMs = Date.parse(active.expiresAt);
        if (Number.isNaN(expMs) || expMs <= Date.now()) {
          return json({ valid: false, reason: "session_expired" });
        }
        if (active.yvUserId.toLowerCase() !== yvUserId.toLowerCase()) {
          return json({ valid: false, reason: "session_replaced" });
        }
        if (active.activeSessionIdHash !== sessionIdHash) {
          return json({ valid: false, reason: "session_replaced" });
        }
        return json({ valid: true, expiresAt: active.expiresAt });
      }
      if (action === "clear") {
        const active = exclusiveSessions.get(key);
        if (!active || active.activeSessionIdHash !== sessionIdHash) {
          return json({ ok: true, cleared: false });
        }
        exclusiveSessions.delete(key);
        return json({ ok: true, cleared: true });
      }
      return json({ error: "CONFIGURATION_INVALID", message: `Unsupported action: ${action}` }, 400);
    }

    if (url.pathname === "/api/services/github/capabilities") {
      const authErr = validateClientSecret(body);
      if (authErr) return authErr;
      return json(buildCapabilities());
    }

    if (url.pathname === "/api/services/github/status") {
      const authErr = validateClientSecret(body);
      if (authErr) return authErr;
      if (body.storage_mode !== "yetvast_owned") {
        return json({
          connected: false,
          storageMode: "user_owned",
          grant: null,
          connection: null,
          serviceAvailable: false,
          enabledModes: state.yetVastOwnedEnabled ? ["yetvast_owned"] : [],
          capabilities: buildCapabilities(),
        });
      }
      return json({
        connected: state.yetVastOwnedEnabled && state.centralPatAvailable,
        storageMode: "yetvast_owned",
        grant: null,
        connection: null,
        serviceAvailable: state.centralPatAvailable,
        authMechanism: state.centralPatAvailable ? "github_pat" : null,
        enabledModes: state.yetVastOwnedEnabled ? ["yetvast_owned"] : [],
        capabilities: buildCapabilities(),
      });
    }

    if (url.pathname === "/api/services/github/storage") {
      const authErr = validateClientSecret(body);
      if (authErr) return authErr;

      if (body.storage_mode !== "yetvast_owned") {
        return json(
          { error: "CONFIGURATION_INVALID", message: "storage_mode must be yetvast_owned" },
          400,
        );
      }
      if (state.applicationStatus !== "APPROVED") {
        return json(
          { error: "FORBIDDEN", message: "Only approved applications may access GitHub storage." },
          403,
        );
      }
      if (!state.yetVastOwnedEnabled) {
        return json(
          {
            error: "SERVICE_NOT_ENABLED",
            message: "This application is not authorized for Yet Vast-owned GitHub storage.",
          },
          403,
        );
      }
      if (!state.centralPatAvailable) {
        return json(
          {
            error: "PROVIDER_DISABLED",
            message: "Central GitHub PAT storage is not configured on Yet Vast Auth.",
          },
          503,
        );
      }

      const op = String(body.operation ?? "");
      const reqRepo = String(body.repository ?? "");
      const reqOwner = String(body.owner ?? "");

      if (
        !state.assignedRepo ||
        reqRepo.toLowerCase() !== state.assignedRepo.toLowerCase() ||
        (reqOwner && reqOwner.toLowerCase() !== state.assignedOwner.toLowerCase())
      ) {
        return json(
          {
            error: "SERVICE_PERMISSION_INSUFFICIENT",
            message: `Repository "${reqOwner}/${reqRepo}" is not assigned to application "${state.applicationId}".`,
          },
          403,
        );
      }

      const wrap = (data: unknown) =>
        json({
          ok: true,
          storageMode: "yetvast_owned",
          operation: op,
          applicationId: state.applicationId,
          owner: state.assignedOwner,
          repository: state.assignedRepo,
          data,
        });

      const makeRepoPayload = () => ({
        id: 777001,
        name: state.assignedRepo,
        fullName: `${state.assignedOwner}/${state.assignedRepo}`,
        ownerLogin: state.assignedOwner,
        private: state.repoPrivate,
        defaultBranch: state.defaultBranch,
      });

      if (op === "inspect_repository" || op === "get_repository") {
        if (!state.capabilities.read) {
          return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing read permission." }, 403);
        }
        return wrap({ repository: state.repoExists ? makeRepoPayload() : null });
      }

      if (op === "ensure_private_repository") {
        if (state.repoExists) {
          if (!state.repoPrivate) {
            return json({ error: "CONFIGURATION_INVALID", message: "Repository must be private." }, 400);
          }
          return wrap({ alreadyExists: true, repository: makeRepoPayload() });
        }
        if (!state.allowRepositoryCreate || !state.capabilities.repositoryCreate) {
          return json(
            { error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Repository creation disabled." },
            403,
          );
        }
        state.repoExists = true;
        state.repoPrivate = true;
        return wrap({ alreadyExists: false, repository: makeRepoPayload() });
      }

      if (op === "list_tree") {
        if (!state.capabilities.read) {
          return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing read permission." }, 403);
        }
        const tree = Array.from(repoFiles.entries()).map(([p, f]) => ({
          path: p,
          type: "blob",
          sha: f.sha,
          size: Buffer.byteLength(f.contentBase64, "base64"),
        }));
        return wrap({ tree });
      }

      if (op === "read_file" || op === "get_file") {
        if (!state.capabilities.read) {
          return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing read permission." }, 403);
        }
        const filePath = String(body.path ?? "");
        const existing = repoFiles.get(filePath);
        if (!existing) return wrap({ file: null });
        return wrap({
          file: {
            path: filePath,
            contentBase64: existing.contentBase64,
            sha: existing.sha,
            size: Buffer.byteLength(existing.contentBase64, "base64"),
            contentType: detectMime(filePath),
          },
        });
      }

      if (op === "get_file_sha") {
        const filePath = String(body.path ?? "");
        return wrap({ sha: repoFiles.get(filePath)?.sha ?? null });
      }

      if (op === "put_file" || op === "create_file" || op === "update_file") {
        const filePath = String(body.path ?? "");
        const contentBase64 = String(body.contentBase64 ?? "");
        const exists = repoFiles.has(filePath);
        if (op === "create_file" && exists) {
          return json({ error: "PERSISTENCE_CONFLICT", message: "File already exists." }, 409);
        }
        if (op === "update_file" && !exists) {
          return json({ error: "SERVICE_GRANT_NOT_FOUND", message: "File not found." }, 404);
        }
        if (exists ? !state.capabilities.update : !state.capabilities.create) {
          return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing write permission." }, 403);
        }
        if (state.failOnPathSubstring && filePath.includes(state.failOnPathSubstring)) {
          return json(
            {
              error: state.failErrorCode ?? "PROVIDER_PROTOCOL_ERROR",
              message: state.failMessage ?? "Simulated central storage upload failure",
            },
            state.failStatus ?? 502,
          );
        }
        const sha = makeSha(contentBase64);
        repoFiles.set(filePath, { sha, contentBase64 });
        return wrap({ path: filePath, sha, htmlUrl: "" });
      }

      if (op === "upload_batch") {
        const files = (body.files as Array<{ path: string; contentBase64: string; message: string }>) ?? [];
        const uploaded: Array<{ path: string; sha: string }> = [];
        for (const f of files) {
          const exists = repoFiles.has(f.path);
          if (exists ? !state.capabilities.update : !state.capabilities.create) {
            return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing write permission." }, 403);
          }
          if (state.failOnPathSubstring && f.path.includes(state.failOnPathSubstring)) {
            for (const prev of uploaded) {
              repoFiles.delete(prev.path);
              deletedPaths.push(prev.path);
            }
            return json(
              {
                error: state.failErrorCode ?? "PROVIDER_PROTOCOL_ERROR",
                message: state.failMessage ?? `Batch upload failed at ${f.path}.`,
              },
              state.failStatus ?? 502,
            );
          }
          const sha = makeSha(f.contentBase64);
          repoFiles.set(f.path, { sha, contentBase64: f.contentBase64 });
          uploaded.push({ path: f.path, sha });
        }
        return wrap({ uploaded });
      }

      if (op === "delete_file") {
        if (!state.capabilities.delete) {
          return json({ error: "SERVICE_PERMISSION_INSUFFICIENT", message: "Missing delete permission." }, 403);
        }
        const filePath = String(body.path ?? "");
        const existed = repoFiles.delete(filePath);
        if (existed) deletedPaths.push(filePath);
        return wrap({ deleted: existed });
      }

      return json({ error: "CONFIGURATION_INVALID", message: `Unsupported operation: ${op}` }, 400);
    }

    return json({ error: "NOT_FOUND", message: `Unknown path ${url.pathname}` }, 404);
  };

  return {
    fetchImpl,
    repoFiles,
    deletedPaths,
    calls,
    setState(patch) {
      Object.assign(state, patch);
    },
  };
}
