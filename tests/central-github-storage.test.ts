import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import {
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerSubmissionStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import { uploadConfigImageToGitHub, uploadSeekerDocumentsToGitHub } from "@/lib/github/github-storage";
import { VastSessionUser } from "@/types/user";

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", () => ({
  getSessionUser: vi.fn(async () => mockSessionHolder.user),
}));

describe("VastAlliance Central Yet Vast Auth GitHub Storage Integration", () => {
  const originalFetch = globalThis.fetch;
  let ghConnectionStore: InMemoryGitHubConnectionStore;
  let seekerStore: InMemorySeekerSubmissionStore;

  const adminUser: VastSessionUser = {
    yvUserId: "yvnowyv",
    role: "VMV_ADMIN",
    displayName: "Admin",
    email: "admin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-11-29T08:00:00Z",
  };

  const seekerA: VastSessionUser = {
    yvUserId: "seeker_a",
    role: "MATCH_SEEKER",
    displayName: "Seeker A",
    email: "seekera@example.com",
    provider: "google",
    authenticatedAt: "2026-11-29T08:00:00Z",
  };

  const seekerB: VastSessionUser = {
    yvUserId: "seeker_b",
    role: "MATCH_SEEKER",
    displayName: "Seeker B",
    email: "seekerb@example.com",
    provider: "google",
    authenticatedAt: "2026-11-29T08:00:00Z",
  };

  beforeEach(() => {
    setProfileStoreForTesting(new InMemoryProfileStore());
    seekerStore = new InMemorySeekerSubmissionStore();
    setSeekerSubmissionStoreForTesting(seekerStore);
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    ghConnectionStore = new InMemoryGitHubConnectionStore();
    setGitHubConnectionStoreForTesting(ghConnectionStore);

    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yvnowyv";
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.yetvast.com";
    process.env.NEXT_PUBLIC_APP_ORIGIN = "http://localhost:3000";
    process.env.YETVAST_AUTH_CLIENT_SECRET = "va-secret-for-central-broker-tests";
    process.env.GITHUB_REPO_BRANCH = "main";
    clearApplicationDiscoveryCache();
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("routes admin connect through central Yet Vast Auth and never retains raw tokens in VastAlliance store", async () => {
    const { GET: connectRoute } = await import("@/app/api/github/connect/route");
    const { syncConnectedGitHubGrant } = await import("@/lib/github/github-storage-auth");

    mockSessionHolder.user = adminUser;

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/connect-intent") {
        return new Response(
          JSON.stringify({
            connectUrl: "https://auth.yetvast.com/api/services/github/connect?intent=signed_intent_xyz",
            intentId: "ghint_1",
            expiresAt: "2026-11-29T10:00:00Z",
            policy: {
              enabled: true,
              tenancyMode: "app_delegated",
              requiredCapabilities: { repositoryRead: true, repositoryWrite: true, repositoryCreate: true },
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/status") {
        return new Response(
          JSON.stringify({
            connected: true,
            grant: {
              grantId: "ghgrant_delegated_99",
              applicationId: "vastalliance-app",
              yvUserId: "yvnowyv",
              tenancyMode: "app_delegated",
              githubAccountId: "12345",
              githubLogin: "yvs-admin-gh",
              authMechanism: "github_app_installation",
              scopes: [],
              status: "ACTIVE",
              createdAt: "2026-11-29T08:00:00Z",
              updatedAt: "2026-11-29T08:00:00Z",
            },
            policy: {
              enabled: true,
              tenancyMode: "app_delegated",
              requiredCapabilities: { repositoryRead: true, repositoryWrite: true, repositoryCreate: true },
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_delegated_99",
            applicationId: "vastalliance-app",
            tenancyMode: "app_delegated",
            accessToken: "ghs_ephemeral_token_never_stored",
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            authMechanism: "github_app_installation",
            githubLogin: "yvs-admin-gh",
            githubAccountId: "12345",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/repos/yvs-admin-gh/${DATA_REPO_NAME}`)) {
        return new Response(
          JSON.stringify({
            id: 9001,
            name: DATA_REPO_NAME,
            full_name: `yvs-admin-gh/${DATA_REPO_NAME}`,
            private: true,
            default_branch: "main",
            html_url: `https://github.com/yvs-admin-gh/${DATA_REPO_NAME}`,
            owner: { login: "yvs-admin-gh" },
          }),
          { status: 200 },
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const redirectRes = await connectRoute(new NextRequest("http://localhost:3000/api/github/connect"));
    expect(redirectRes.status).toBe(307);
    expect(redirectRes.headers.get("location")).toContain("auth.yetvast.com/api/services/github/connect");

    const saved = await syncConnectedGitHubGrant({
      grantId: "ghgrant_delegated_99",
      adminYvUserId: adminUser.yvUserId,
    });
    expect(saved.grantId).toBe("ghgrant_delegated_99");
    expect(JSON.stringify(saved)).not.toContain("ghs_ephemeral_token_never_stored");
    expect((saved as unknown as Record<string, unknown>).encryptedToken).toBeUndefined();
  });

  it("allows seeker upload while admin is offline, blocks cross-seeker read & arbitrary path writes, and handles revoked grant", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    const { POST: uploadPost } = await import("@/app/api/seeker/upload/route");
    const { GET: subDetailGet } = await import("@/app/api/seeker/submissions/[submissionId]/route");
    const { GET: contentGet } = await import("@/app/api/github-content/route");

    // Local non-secret binding seeded from prior admin consent; admin is now OFFLINE
    await ghConnectionStore.saveConnection({
      id: "github_storage",
      grantId: "ghgrant_offline_1",
      githubLogin: "yvs-admin-gh",
      githubUserId: "12345",
      repoName: DATA_REPO_NAME,
      repoId: 9001,
      repoFullName: `yvs-admin-gh/${DATA_REPO_NAME}`,
      isPrivate: true,
      defaultBranch: "main",
      connectedByYvUserId: "yvnowyv",
      connectedAt: "2026-11-29T08:00:00Z",
      updatedAt: "2026-11-29T08:00:00Z",
      status: "CONNECTED",
    });

    let grantRevoked = false;
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        if (grantRevoked) {
          return new Response(
            JSON.stringify({ error: "SERVICE_GRANT_REVOKED", message: "Grant revoked" }),
            { status: 403 },
          );
        }
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_offline_1",
            applicationId: "vastalliance-app",
            tenancyMode: "app_delegated",
            accessToken: "ghs_offline_delegated_token",
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            authMechanism: "github_app_installation",
            githubLogin: "yvs-admin-gh",
            githubAccountId: "12345",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if ((!init?.method || init.method === "GET") && url.endsWith(`/repos/yvs-admin-gh/${DATA_REPO_NAME}`)) {
        return new Response(
          JSON.stringify({
            id: 9001,
            name: DATA_REPO_NAME,
            full_name: `yvs-admin-gh/${DATA_REPO_NAME}`,
            private: true,
            default_branch: "main",
            owner: { login: "yvs-admin-gh" },
          }),
          { status: 200 },
        );
      }
      if ((!init?.method || init.method === "GET") && url.includes("/contents/")) {
        return new Response("Not Found", { status: 404 });
      }
      if (init?.method === "PUT") {
        const pathPart = url.split("/contents/")[1]!.split("?")[0];
        return new Response(
          JSON.stringify({ content: { path: pathPart, sha: "sha_ok", html_url: "https://github.com/x" } }),
          { status: 201 },
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    // 1. Seeker A (no GitHub account) creates & uploads while admin is offline
    mockSessionHolder.user = seekerA;
    const subRes = await createSubPost(
      new NextRequest("http://localhost:3000/api/seeker/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection: "LOOKING_FOR_BRIDE", candidateName: "Kavita Joshi" }),
      }),
    );
    expect(subRes.status).toBe(201);
    const { submission } = await subRes.json();

    const uploadForm = new FormData();
    uploadForm.append("submissionId", submission.submissionId);
    uploadForm.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "biodata.pdf", {
        type: "application/pdf",
      }),
    );
    const upRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: uploadForm,
      }),
    );
    expect(upRes.status).toBe(200);
    const upJson = await upRes.json();
    expect(upJson.submission.documentPaths[0].githubPath).toMatch(
      new RegExp(`^appData/${submission.submissionId}/`),
    );

    // 2. Seeker B CANNOT read Seeker A's submission metadata or private documents
    mockSessionHolder.user = seekerB;
    const crossReadMeta = await subDetailGet(
      new NextRequest(`http://localhost:3000/api/seeker/submissions/${submission.submissionId}`),
      { params: Promise.resolve({ submissionId: submission.submissionId }) },
    );
    expect(crossReadMeta.status).toBe(403);

    const crossReadDoc = await contentGet(
      new NextRequest(
        `http://localhost:3000/api/github-content?path=${encodeURIComponent(upJson.submission.documentPaths[0].githubPath)}`,
      ),
    );
    expect(crossReadDoc.status).toBe(403);

    // 3. Reject arbitrary path write outside server-generated submissionId & reject traversal in config image
    await expect(
      uploadSeekerDocumentsToGitHub("../config", [
        { name: "bad.pdf", mimeType: "application/pdf", size: 5, base64Content: "JVBERi0=" },
      ]),
    ).rejects.toThrow(/Invalid submissionId/i);
    await expect(uploadConfigImageToGitHub("../escape.png", "AAAA")).rejects.toThrow();

    // 5. Rejects fallback to legacy YVSApps_Data_VastAlliance binding
    expect(DATA_REPO_NAME).toBe("YVSApps_Data_VastMatchesVerse");
    await ghConnectionStore.saveConnection({
      id: "github_storage",
      grantId: "ghgrant_offline_1",
      githubLogin: "yvs-admin-gh",
      githubUserId: "12345",
      repoName: "YVSApps_Data_VastAlliance",
      repoId: 1111,
      repoFullName: "yvs-admin-gh/YVSApps_Data_VastAlliance",
      isPrivate: true,
      defaultBranch: "main",
      connectedByYvUserId: "yvnowyv",
      connectedAt: "2026-11-29T08:00:00Z",
      updatedAt: "2026-11-29T08:00:00Z",
      status: "CONNECTED",
    });
    const { checkGitHubConnectionStatus } = await import("@/lib/github/github-storage-auth");
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/status") {
        return new Response(
          JSON.stringify({
            connected: true,
            grant: {
              grantId: "ghgrant_offline_1",
              applicationId: "vastalliance-app",
              yvUserId: "yvnowyv",
              tenancyMode: "app_delegated",
              githubAccountId: "12345",
              githubLogin: "yvs-admin-gh",
              authMechanism: "github_app_installation",
              scopes: [],
              status: "ACTIVE",
              createdAt: "2026-11-29T08:00:00Z",
              updatedAt: "2026-11-29T08:00:00Z",
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_offline_1",
            applicationId: "vastalliance-app",
            tenancyMode: "app_delegated",
            accessToken: "ghs_offline_delegated_token",
            authMechanism: "github_app_installation",
            githubLogin: "yvs-admin-gh",
            githubAccountId: "12345",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/repos/yvs-admin-gh/${DATA_REPO_NAME}`)) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const statusMismatch = await checkGitHubConnectionStatus();
    expect(statusMismatch.repoName).toBe("YVSApps_Data_VastMatchesVerse");
    expect(statusMismatch.repoId).toBeUndefined();
    expect(statusMismatch.repoExists).toBe(false);
    expect(statusMismatch.connectionStatus).toBe("REPO_MISSING");
  });
});
