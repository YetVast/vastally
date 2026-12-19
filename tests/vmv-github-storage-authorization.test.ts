import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asApplicationId, asYvUserId, isAuthError } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  clearApplicationDiscoveryCache,
  createAuthServerAuthority,
  encryptServiceCredentialEnvelope,
  generateAssertionSigningKeyPair,
  type AuthServerAuthority,
} from "@yetvast/auth/server";
import {
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import {
  checkGitHubConnectionStatus,
  DATA_REPO_NAME,
  resolveActiveGitHubContext,
} from "@/lib/github/github-storage-auth";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import type { VastSessionUser } from "@/types/user";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

describe("VastMatchesVerse — Central Yet Vast Auth GitHub Storage Authorization", () => {
  const originalFetch = globalThis.fetch;
  const AUTH_ORIGIN = "https://auth.yetvast.com";
  const APP_ORIGIN = "http://localhost:3000";
  const APP_ID = asApplicationId("vastalliance-yetvast-com-g0in28i3");
  const CLIENT_SECRET = "vmv-integration-client-secret-32chars-01";
  const ENCRYPTION_KEY = "yetvast-service-token-encryption-key-32bytes";
  const VMV_ADMIN_ID = "yv_vmv_admin_1";

  let authStore: NonProductionInMemoryAuthStore;
  let authority: AuthServerAuthority;
  let ghConnectionStore: InMemoryGitHubConnectionStore;
  let vmvStore: InMemoryVmvControlPlaneStore;
  let repoFiles: Map<string, string>;
  let currentAccessToken: string;
  let acceptAccessToken: string;

  const vmvAdminUser: VastSessionUser = {
    yvUserId: VMV_ADMIN_ID,
    role: "VMV_ADMIN",
    displayName: "VMV Admin",
    email: "vmvadmin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-16T10:00:00Z",
  };

  const unitAdminUser: VastSessionUser = {
    yvUserId: "yv_unit_admin_1",
    role: "UNIT_ADMIN",
    displayName: "Unit Admin",
    email: "unitadmin@example.com",
    provider: "google",
    authenticatedAt: "2026-12-16T10:00:00Z",
  };

  async function seedActiveVmvAdminUser(yvUserId = VMV_ADMIN_ID) {
    const nowIso = new Date().toISOString();
    await authStore.runInTransaction(async (tx) => {
      await tx.saveUser({
        yvUserId: asYvUserId(yvUserId),
        primaryEmail: "vmvadmin@yetvast.com",
        primaryEmailVerified: true,
        displayName: "VMV Admin",
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
  }

  async function authorizeVastMatchesVerseStorage(overrides?: {
    adminUserIds?: string[];
    allowedRepoPatterns?: string[];
    tenancyMode?: "app_delegated" | "user";
    requiredCapabilities?: {
      repositoryRead: boolean;
      repositoryWrite: boolean;
      repositoryCreate: boolean;
    };
    enabled?: boolean;
  }) {
    await authority.sessions.registerApplication({
      applicationId: APP_ID,
      name: "VastAlliance",
      primaryUrl: APP_ORIGIN,
      primaryOrigin: APP_ORIGIN,
      allowedRedirectUris: [`${APP_ORIGIN}/api/auth/callback`],
      clientSecret: CLIENT_SECRET,
      enabledProviders: ["google"],
      allowEphemeralGithub: false,
      requirePersistentIdentity: true,
      adminUserIds: (overrides?.adminUserIds ?? [VMV_ADMIN_ID]).map((id) => asYvUserId(id)),
      githubStoragePolicy: {
        enabled: overrides?.enabled ?? true,
        tenancyMode: overrides?.tenancyMode ?? "app_delegated",
        allowedRepoPatterns: overrides?.allowedRepoPatterns ?? [DATA_REPO_NAME],
        requiredCapabilities: overrides?.requiredCapabilities ?? {
          repositoryRead: true,
          repositoryWrite: true,
          repositoryCreate: true,
        },
      },
      status: "APPROVED",
    });
  }

  async function seedCentralGitHubStorageGrant(options?: {
    grantId?: string;
    status?: "ACTIVE" | "EXPIRED" | "REVOKED";
    tokenExpiresAt?: string;
    accessToken?: string;
    yvUserId?: string;
  }) {
    const grantId = options?.grantId ?? "ghgrant_vmv_central_1";
    const yvUserId = asYvUserId(options?.yvUserId ?? VMV_ADMIN_ID);
    const nowIso = new Date().toISOString();
    const token = options?.accessToken ?? currentAccessToken;
    const envelope = encryptServiceCredentialEnvelope(
      {
        accessToken: token,
        tokenType: "bearer",
        scopes: ["repo"],
      },
      {
        encryptionKey: ENCRYPTION_KEY,
        keyVersion: "v1",
        aadContext: {
          applicationId: APP_ID,
          grantId,
          yvUserId,
        },
      },
    );

    await authStore.runInTransaction(async (tx) => {
      await tx.saveGitHubStorageGrant({
        grantId,
        applicationId: APP_ID,
        yvUserId,
        tenancyMode: "app_delegated",
        githubAccountId: "998877",
        githubLogin: "yvs-central-admin",
        authMechanism: "oauth_token",
        repositorySelection: "all",
        permittedRepos: [DATA_REPO_NAME],
        scopes: ["repo"],
        encryptedCredentialEnvelope: options?.status === "REVOKED" ? "" : envelope,
        keyVersion: "v1",
        ...(options?.tokenExpiresAt ? { tokenExpiresAt: options.tokenExpiresAt } : {}),
        status: options?.status ?? "ACTIVE",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });

    return grantId;
  }

  function installInProcessYetVastAuthFetch() {
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = (init?.method ?? "GET").toUpperCase();
      const rawBody = typeof init?.body === "string" ? init.body : undefined;
      const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};

      // Real Yet Vast Auth endpoints backed by @yetvast/auth/server's authority
      if (url.origin === AUTH_ORIGIN) {
        try {
          if (url.pathname === "/api/applications/discover") {
            const resolved = await authority.sessions.resolveApplicationConfigurationWithDiagnostics(
              method === "POST"
                ? {
                    clientSecret: String(body.client_secret ?? ""),
                    ...(body.app_id ? { applicationId: String(body.app_id) } : {}),
                    ...(body.origin ? { expectedOrigin: String(body.origin) } : {}),
                  }
                : { expectedOrigin: url.searchParams.get("origin") ?? "" },
            );
            return new Response(
              JSON.stringify({
                applicationId: resolved.application.applicationId,
                name: resolved.application.name,
                primaryOrigin: resolved.primaryOrigin,
                callbackUrl: resolved.callbackUrl,
                allowedRedirectUris: resolved.application.allowedRedirectUris,
                status: resolved.application.status,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }

          if (url.pathname === "/api/services/github/connect-intent" && method === "POST") {
            const result = await authority.githubStorage.createConnectIntent({
              applicationId: asApplicationId(String(body.app_id)),
              clientSecret: String(body.client_secret),
              initiatorYvUserId: asYvUserId(String(body.initiator_yv_user_id)),
              returnTo: String(body.return_to),
              ...(body.target_repo_name
                ? { targetRepoName: String(body.target_repo_name) }
                : {}),
            });
            return new Response(
              JSON.stringify({
                connectUrl: result.connectUrl,
                intentId: result.intentId,
                expiresAt: result.expiresAt,
                policy: result.policy,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }

          if (url.pathname === "/api/services/github/status" && method === "POST") {
            const status = await authority.githubStorage.getStatusForApplication({
              applicationId: asApplicationId(String(body.app_id)),
              clientSecret: String(body.client_secret),
              ...(body.grant_id ? { grantId: String(body.grant_id) } : {}),
              ...(body.yv_user_id ? { yvUserId: asYvUserId(String(body.yv_user_id)) } : {}),
            });
            return new Response(JSON.stringify(status), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          if (url.pathname === "/api/services/github/token" && method === "POST") {
            const cred = await authority.githubStorage.brokerStorageCredential({
              applicationId: asApplicationId(String(body.app_id)),
              clientSecret: String(body.client_secret),
              ...(body.grant_id ? { grantId: String(body.grant_id) } : {}),
              ...(body.yv_user_id ? { yvUserId: asYvUserId(String(body.yv_user_id)) } : {}),
              ...(body.repository_name ? { repositoryName: String(body.repository_name) } : {}),
            });
            return new Response(JSON.stringify(cred), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
        } catch (err) {
          if (isAuthError(err)) {
            return new Response(
              JSON.stringify({ error: err.code, message: err.safeMessage }),
              { status: err.httpStatus, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({ error: "INTERNAL_ERROR", message: (err as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }
      }

      // GitHub REST API mock (strictly scoped to YVSApps_Data_VastMatchesVerse)
      if (url.origin === "https://api.github.com") {
        const headers = init?.headers as Record<string, string> | undefined;
        const authHeader = headers?.Authorization || headers?.authorization || "";
        if (authHeader !== `Bearer ${acceptAccessToken}`) {
          return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 });
        }

        if (url.pathname === `/repos/yvs-central-admin/${DATA_REPO_NAME}` && method === "GET") {
          return new Response(
            JSON.stringify({
              id: 77001,
              name: DATA_REPO_NAME,
              full_name: `yvs-central-admin/${DATA_REPO_NAME}`,
              private: true,
              default_branch: "main",
              html_url: `https://github.com/yvs-central-admin/${DATA_REPO_NAME}`,
              owner: { login: "yvs-central-admin" },
            }),
            { status: 200 },
          );
        }

        if (url.pathname.startsWith(`/repos/yvs-central-admin/${DATA_REPO_NAME}/contents/`)) {
          const repoPath = decodeURIComponent(
            url.pathname.slice(`/repos/yvs-central-admin/${DATA_REPO_NAME}/contents/`.length),
          );
          if (method === "GET") {
            const existing = repoFiles.get(repoPath);
            if (!existing) return new Response("Not Found", { status: 404 });
            return new Response(
              JSON.stringify({
                type: "file",
                path: repoPath,
                sha: "sha_1",
                content: existing,
                encoding: "base64",
              }),
              { status: 200 },
            );
          }
          if (method === "PUT") {
            repoFiles.set(repoPath, String(body.content ?? ""));
            return new Response(
              JSON.stringify({
                content: { path: repoPath, sha: "sha_put_1", html_url: `https://github.com/${repoPath}` },
              }),
              { status: 201 },
            );
          }
          if (method === "DELETE") {
            repoFiles.delete(repoPath);
            return new Response(JSON.stringify({ commit: { sha: "sha_del" } }), { status: 200 });
          }
        }

        return new Response("Not Found", { status: 404 });
      }

      return new Response("Unexpected external URL", { status: 500 });
    }) as typeof fetch;
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    ghConnectionStore = new InMemoryGitHubConnectionStore();
    setGitHubConnectionStoreForTesting(ghConnectionStore);
    vmvStore = new InMemoryVmvControlPlaneStore();
    setVmvControlPlaneStoreForTesting(vmvStore);

    process.env.YETVAST_VMV_ADMIN_USER_ID = VMV_ADMIN_ID;
    process.env.YETVAST_AUTH_ORIGIN = AUTH_ORIGIN;
    process.env.NEXT_PUBLIC_APP_ORIGIN = APP_ORIGIN;
    process.env.YETVAST_AUTH_CLIENT_SECRET = CLIENT_SECRET;
    process.env.GITHUB_REPO_BRANCH = "main";
    clearApplicationDiscoveryCache();
    mockSessionHolder.user = null;

    repoFiles = new Map();
    currentAccessToken = "gho_central_valid_token_secret_never_exposed";
    acceptAccessToken = currentAccessToken;

    const signingPair = generateAssertionSigningKeyPair({ alg: "EdDSA", kid: "test-k1" });
    authStore = new NonProductionInMemoryAuthStore();
    authority = createAuthServerAuthority({
      config: {
        application: { id: "auth-server", name: "Yet Vast Auth" },
        identity: {
          providers: {
            google: { enabled: true, allowSignIn: true, allowLinking: true },
            github: { enabled: true, allowSignIn: false, allowLinking: true },
            firebase: { enabled: false },
          },
        },
      },
      secrets: {
        assertionSigningKey: {
          privateKeyPem: signingPair.privateKeyPem,
          kid: signingPair.kid,
          alg: "EdDSA",
        },
        serviceTokenEncryptionKey: ENCRYPTION_KEY,
        serviceTokenKeyVersion: "v1",
        serviceProviders: {
          githubStorageOAuth: {
            clientId: "central-gh-oauth-client",
            clientSecret: "central-gh-oauth-secret",
          },
        },
      },
      store: authStore,
      allowNonProductionStore: true,
      issuer: AUTH_ORIGIN,
    });

    await seedActiveVmvAdminUser();
    await authority.sessions.registerApplication({
      applicationId: APP_ID,
      name: "VastAlliance",
      primaryUrl: APP_ORIGIN,
      primaryOrigin: APP_ORIGIN,
      allowedRedirectUris: [`${APP_ORIGIN}/api/auth/callback`],
      clientSecret: CLIENT_SECRET,
      enabledProviders: ["google"],
      allowEphemeralGithub: false,
      requirePersistentIdentity: true,
      adminUserIds: [asYvUserId(VMV_ADMIN_ID)],
      status: "APPROVED",
    });

    installInProcessYetVastAuthFetch();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("Scenario 2: returns clear application authorization error when VastMatchesVerse lacks GitHub storage policy", async () => {
    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    const statusDto = await checkGitHubConnectionStatus();
    expect(statusDto.connected).toBe(false);
    expect(statusDto.connectionStatus).toBe("APP_NOT_AUTHORIZED");
    expect(statusDto.errorCode).toBe("SERVICE_NOT_ENABLED");
    expect(statusDto.error).toBe("This application is not authorized for GitHub storage access.");
    expect(statusDto.applicationId).toBe(APP_ID);

    const html = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: statusDto,
      }),
    );
    expect(html).toContain("Application Policy Not Authorized");
    expect(html).toContain("Application Policy Configuration Error:");
    expect(html).toContain(APP_ID);
    expect(html).not.toContain("Connect Central GitHub");

    const res = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toBe("This application is not authorized for GitHub storage access.");
    expect(json.code).toBe("SERVICE_NOT_ENABLED");
    expect(json.category).toBe("APPLICATION_NOT_AUTHORIZED");
  });

  it("Scenario 1b: rejects FORBIDDEN with ADMIN_AUTHORIZATION_REQUIRED when VMVAdmin is not in Yet Vast Auth adminUserIds", async () => {
    await authorizeVastMatchesVerseStorage({ adminUserIds: ["different-yetvast-admin"] });

    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    const res = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toBe("Only authorized application administrators may connect delegated storage.");
    expect(json.code).toBe("FORBIDDEN");
    expect(json.category).toBe("ADMIN_AUTHORIZATION_REQUIRED");
    expect(json.applicationId).toBe(APP_ID);
    expect(json.authenticatedYvUserId).toBe(VMV_ADMIN_ID);
    expect(json.details).toContain("adminUserIds");
    expect(json.details).not.toContain("githubStoragePolicy.enabled = true");
  });

  it("Scenario 4 & 5b: rejects disallowed repository patterns and missing repository capabilities in central policy", async () => {
    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    // Disallowed repository pattern
    await authorizeVastMatchesVerseStorage({ allowedRepoPatterns: ["YVSApps_Data_Other"] });
    const badPatternStatus = await checkGitHubConnectionStatus(undefined, undefined, VMV_ADMIN_ID);
    expect(badPatternStatus.connectionStatus).toBe("APP_NOT_AUTHORIZED");
    expect(badPatternStatus.errorCode).toBe("SERVICE_PERMISSION_INSUFFICIENT");
    expect(badPatternStatus.policy?.repoPatternAllowed).toBe(false);

    const badPatternConnect = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(badPatternConnect.status).toBe(403);
    const badPatternJson = await badPatternConnect.json();
    expect(badPatternJson.code).toBe("SERVICE_PERMISSION_INSUFFICIENT");
    expect(badPatternJson.category).toBe("POLICY_CAPABILITY_OR_REPO_DENIED");

    // Missing repositoryCreate capability
    await authorizeVastMatchesVerseStorage({
      requiredCapabilities: {
        repositoryRead: true,
        repositoryWrite: true,
        repositoryCreate: false,
      },
    });
    const missingCapStatus = await checkGitHubConnectionStatus(undefined, undefined, VMV_ADMIN_ID);
    expect(missingCapStatus.connectionStatus).toBe("APP_NOT_AUTHORIZED");
    expect(missingCapStatus.errorCode).toBe("SERVICE_PERMISSION_INSUFFICIENT");
    expect(missingCapStatus.error).toContain("repositoryCreate");

    const missingCapConnect = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(missingCapConnect.status).toBe(403);
    const missingCapJson = await missingCapConnect.json();
    expect(missingCapJson.code).toBe("SERVICE_PERMISSION_INSUFFICIENT");
    expect(missingCapJson.category).toBe("POLICY_CAPABILITY_OR_REPO_DENIED");
  });

  it("Scenario 3: directs VMVAdmin to central Yet Vast Auth linking flow when app is authorized and no grant exists, without conflating policy enabled with connected status", async () => {
    await authorizeVastMatchesVerseStorage();

    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    const statusDto = await checkGitHubConnectionStatus(undefined, undefined, VMV_ADMIN_ID);
    expect(statusDto.connected).toBe(false);
    expect(statusDto.connectionStatus).toBe("NOT_CONNECTED");
    expect(statusDto.policy?.enabled).toBe(true);
    expect(statusDto.policy?.tenancyMode).toBe("app_delegated");

    const html = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: statusDto,
      }),
    );
    expect(html).toContain("Policy Enabled (app_delegated)");
    expect(html).toContain("GitHub Connection Required");
    expect(html).toContain("<strong>Storage Connection:</strong> Not Connected");
    expect(html).toContain("Connect Central GitHub");

    const jsonPreflight = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect?format=json`),
    );
    expect(jsonPreflight.status).toBe(200);
    const preflightBody = await jsonPreflight.json();
    expect(preflightBody.ok).toBe(true);
    expect(preflightBody.redirectUrl).toContain(`${AUTH_ORIGIN}/api/services/github/connect?intent=`);

    const res = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(res.status).toBe(307);
    const location = res.headers.get("location")!;
    expect(location).toContain(`${AUTH_ORIGIN}/api/services/github/connect?intent=`);
  });

  it("Scenario 1 & 7: reuses existing central Yet Vast Auth GitHub connection without exposing tokens", async () => {
    await authorizeVastMatchesVerseStorage();
    const grantId = await seedCentralGitHubStorageGrant();

    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");
    const { GET: ghConnStatusGet } = await import("@/app/api/github/connection/route");

    const statusDto = await checkGitHubConnectionStatus();
    expect(statusDto.connected).toBe(true);
    expect(statusDto.connectionStatus).toBe("READY");
    expect(statusDto.grantId).toBe(grantId);
    expect(statusDto.githubLogin).toBe("yvs-central-admin");
    expect(statusDto.repoName).toBe(DATA_REPO_NAME);

    // Clicking connect when already active reuses central grant instead of starting duplicate OAuth
    const connectRes = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(connectRes.status).toBe(307);
    expect(connectRes.headers.get("location")).toBe(
      `${APP_ORIGIN}/vmv-admin?github=connected&grant_id=${grantId}`,
    );

    const apiStatusRes = await ghConnStatusGet();
    expect(apiStatusRes.status).toBe(200);
    const apiStatusJson = await apiStatusRes.json();
    expect(apiStatusJson.connectionStatus).toBe("READY");
    expect(JSON.stringify(apiStatusJson)).not.toContain(currentAccessToken);
    expect(JSON.stringify(await ghConnectionStore.getConnection())).not.toContain(
      currentAccessToken,
    );

    const html = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: statusDto,
      }),
    );
    expect(html).toContain("Connected (yvs-central-admin)");
    expect(html).not.toContain(currentAccessToken);
  });

  it("Scenario 4, 5, 6, 7: denies UnitAdmin from GitHub connect while UnitAdmin biodata uploads use central VMVAdmin repo with unit folder isolation", async () => {
    await authorizeVastMatchesVerseStorage();
    await seedCentralGitHubStorageGrant();

    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");
    const { POST: unitSeekerSubPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/submissions/route"
    );
    const { POST: unitSeekerUploadPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/upload/route"
    );

    // VMVAdmin creates an isolated unit
    mockSessionHolder.user = vmvAdminUser;
    const createUnitRes = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Sri Rama Matrimony",
          slug: "sri-rama",
          unitAdminEmails: ["unitadmin@example.com"],
        }),
      }),
    );
    expect(createUnitRes.status).toBe(201);
    const { unit } = await createUnitRes.json();

    // UnitAdmin & ordinary Seeker (no GitHub account!) are denied on /api/vmv-admin/github/connect
    mockSessionHolder.user = {
      yvUserId: "yv_plain_seeker",
      role: "MATCH_SEEKER",
      displayName: "Plain Seeker",
      email: "seeker@example.com",
      provider: "google",
      authenticatedAt: "2026-12-16T10:00:00Z",
    };
    const deniedSeekerConnect = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(deniedSeekerConnect.status).toBe(403);

    mockSessionHolder.user = unitAdminUser;
    const deniedConnect = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect`),
    );
    expect(deniedConnect.status).toBe(403);

    // UnitAdmin creates submission & uploads biodata while VMVAdmin is offline -> uses central VMVAdmin grant & writes to unit folder
    const subRes = await unitSeekerSubPost(
      new NextRequest(`${APP_ORIGIN}/api/units/sri-rama/seeker/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selection: "LOOKING_FOR_BRIDE",
          candidateName: "Ananya Rao",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "sri-rama" }) },
    );
    expect(subRes.status).toBe(201);
    const { submission } = await subRes.json();

    const form = new FormData();
    form.append("submissionId", submission.submissionId);
    form.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "ananya-biodata.pdf", {
        type: "application/pdf",
      }),
    );
    const upRes = await unitSeekerUploadPost(
      new NextRequest(`${APP_ORIGIN}/api/units/sri-rama/seeker/upload`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ unitSlug: "sri-rama" }) },
    );
    expect(upRes.status).toBe(200);
    const upJson = await upRes.json();
    const uploadedPath = upJson.submission.documentPaths[0].githubPath as string;
    expect(uploadedPath).toMatch(
      new RegExp(`^appData/units/${unit.unitId}/biodata/${submission.submissionId}/`),
    );
    expect(repoFiles.has(uploadedPath)).toBe(true);
    expect(JSON.stringify(upJson)).not.toContain(currentAccessToken);
  });

  it("Scenario 8: handles expired credentials via Yet Vast Auth and automatically recovers when renewed centrally", async () => {
    await authorizeVastMatchesVerseStorage();
    await seedCentralGitHubStorageGrant({
      grantId: "ghgrant_expired_1",
      tokenExpiresAt: "2020-01-01T00:00:00.000Z",
    });

    mockSessionHolder.user = vmvAdminUser;
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    // 1. Token brokerage detects expired OAuth grant and marks EXPIRED
    await expect(resolveActiveGitHubContext()).resolves.toBeDefined();
    await expect(
      (await resolveActiveGitHubContext()).client.getRepository("yvs-central-admin", DATA_REPO_NAME),
    ).rejects.toThrow(/expired/i);

    const expiredStatus = await checkGitHubConnectionStatus();
    expect(expiredStatus.connected).toBe(false);
    expect(expiredStatus.connectionStatus).toBe("EXPIRED");
    expect(expiredStatus.reauthorizationRequired).toBe(true);

    const html = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: expiredStatus,
      }),
    );
    expect(html).toContain("Authorization Expired");
    expect(html).toContain("Reauthorize via Yet Vast Auth");

    // Clicking reauthorize routes through Yet Vast Auth connect-intent
    const reauthRes = await vmvGhConnectGet(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/github/connect?reconnect=1`),
    );
    expect(reauthRes.status).toBe(307);
    expect(reauthRes.headers.get("location")).toContain(
      `${AUTH_ORIGIN}/api/services/github/connect?intent=`,
    );

    // 2. Once renewed centrally in Yet Vast Auth (new active grant), stale local EXPIRED cache recovers automatically
    currentAccessToken = "gho_renewed_central_token_secret";
    acceptAccessToken = currentAccessToken;
    const renewedGrantId = await seedCentralGitHubStorageGrant({
      grantId: "ghgrant_renewed_2",
      status: "ACTIVE",
      accessToken: currentAccessToken,
    });

    const recoveredCtx = await resolveActiveGitHubContext();
    expect(recoveredCtx.grantId).toBe(renewedGrantId);
    const recoveredStatus = await checkGitHubConnectionStatus();
    expect(recoveredStatus.connected).toBe(true);
    expect(recoveredStatus.connectionStatus).toBe("READY");
    expect(recoveredStatus.grantId).toBe(renewedGrantId);
  });

  it("diagnoses stale deleted-app YETVAST_AUTH_CLIENT_SECRET against vmv-yetvast-com and ignores deleted-app grantIds after secret update", async () => {
    const newAppId = asApplicationId("vmv-yetvast-com");
    const newOrigin = "https://vmv.yetvast.com";
    const newSecret = "yva_live_new_vmv_yetvast_com_secret_0001";
    const oldDeletedAppSecret = "yva_live_deleted_vastalliance_secret_0001";

    // Register recreated vmv-yetvast-com in Yet Vast Auth with designated admin `yetvast`
    // and verified domain ownership.
    const registeredVmv = await authority.sessions.registerApplication({
      applicationId: newAppId,
      name: "vmv.yetvast.com",
      primaryUrl: newOrigin,
      primaryOrigin: newOrigin,
      allowedRedirectUris: [`${newOrigin}/api/auth/callback`],
      clientSecret: newSecret,
      enabledProviders: ["google"],
      allowEphemeralGithub: false,
      requirePersistentIdentity: true,
      adminUserIds: [asYvUserId("yetvast")],
      githubStoragePolicy: {
        enabled: true,
        tenancyMode: "app_delegated",
        allowedRepoPatterns: [DATA_REPO_NAME],
        requiredCapabilities: {
          repositoryRead: true,
          repositoryWrite: true,
          repositoryCreate: true,
        },
      },
      status: "APPROVED",
    });
    await authStore.runInTransaction(async (tx) => {
      await tx.upsertApplicationRegistration({
        ...registeredVmv,
        domainVerification: {
          status: "VERIFIED",
          ownershipVerificationStatus: "VERIFIED",
          recordName: "_yetvast-auth-challenge.vmv.yetvast.com",
          recordType: "TXT",
          recordValue: "verified-vmv-token",
          token: "verified-vmv-token",
          createdAt: "2026-12-18T00:00:00Z",
          expiresAt: "2027-12-18T00:00:00Z",
          verifiedAt: "2026-12-18T00:01:00Z",
        },
      });
    });

    // Seed an active grant belonging to the OLD deleted application registration
    const oldGrantId = await seedCentralGitHubStorageGrant({
      grantId: "ghgrant_old_deleted_app",
      status: "ACTIVE",
    });
    await ghConnectionStore.saveConnection({
      id: "github_storage",
      grantId: oldGrantId,
      applicationId: APP_ID,
      githubLogin: "yvs-central-admin",
      githubUserId: "998877",
      repoName: DATA_REPO_NAME,
      connectedByYvUserId: VMV_ADMIN_ID,
      connectedAt: "2026-12-16T10:00:00Z",
      updatedAt: "2026-12-16T10:00:00Z",
      status: "CONNECTED",
    });

    // 1. With stale YETVAST_AUTH_CLIENT_SECRET from the deleted app, /vmv-admin reports
    //    INVALID_CLIENT_CREDENTIALS ("Invalid application client credentials.") and identifies vmv-yetvast-com.
    process.env.NEXT_PUBLIC_APP_ORIGIN = newOrigin;
    process.env.YETVAST_AUTH_CLIENT_SECRET = oldDeletedAppSecret;
    clearApplicationDiscoveryCache();

    const staleStatus = await checkGitHubConnectionStatus(newOrigin, undefined, "yetvast");
    expect(staleStatus.connected).toBe(false);
    expect(staleStatus.connectionStatus).toBe("CONFIG_ERROR");
    expect(staleStatus.errorCode).toBe("INVALID_CLIENT_CREDENTIALS");
    expect(staleStatus.error).toBe("Invalid application client credentials.");
    expect(staleStatus.applicationId).toBe("vmv-yetvast-com");

    const staleHtml = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: staleStatus,
        githubOauthSuccess: false,
        githubOauthError: "",
      }),
    );
    expect(staleHtml).toContain("Yet Vast Auth Error:");
    expect(staleHtml).toContain("Invalid application client credentials.");
    expect(staleHtml).toContain("vmv-yetvast-com");
    expect(staleHtml).toContain("YETVAST_AUTH_CLIENT_SECRET");

    // 2. Once YETVAST_AUTH_CLIENT_SECRET is updated to match vmv-yetvast-com, the stale grantId
    //    from the deleted app is ignored and central GitHub storage policy for vmv-yetvast-com loads cleanly.
    process.env.YETVAST_AUTH_CLIENT_SECRET = newSecret;
    clearApplicationDiscoveryCache();

    const updatedStatus = await checkGitHubConnectionStatus(newOrigin, undefined, "yetvast");
    expect(updatedStatus.connected).toBe(false);
    expect(updatedStatus.connectionStatus).toBe("NOT_CONNECTED");
    expect(updatedStatus.applicationId).toBe("vmv-yetvast-com");
    expect(updatedStatus.policy).toEqual({
      enabled: true,
      tenancyMode: "app_delegated",
      repoPatternAllowed: true,
      allowedRepoPatterns: [DATA_REPO_NAME],
      requiredCapabilities: {
        repositoryRead: true,
        repositoryWrite: true,
        repositoryCreate: true,
      },
    });
  });
});
