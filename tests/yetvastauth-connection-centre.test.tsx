import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONNECTION_CENTRE_SCHEMA_VERSION,
  PROVIDER_OWNERSHIP_LABEL,
  REPOSITORY_ACCESS_LABEL,
  type ConnectionDiagnosticsReport,
} from "@yetvast/auth";
import { resetAllStoresForTesting, setVmvControlPlaneStoreForTesting } from "@/lib/db";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { validateUnitSlug } from "@/lib/vmv/slug";
import { Navbar } from "@/components/layout/Navbar";
import YetVastAuthConnectionCentrePage from "@/app/yetvastauth/page";
import YetVastAuthLoading from "@/app/yetvastauth/loading";
import {
  GET as diagnosticsGet,
  POST as diagnosticsPost,
} from "@/app/api/yetvastauth/diagnostics/route";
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

const mockPathHolder = { pathname: "/yetvastauth" };

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  usePathname: vi.fn(() => mockPathHolder.pathname),
}));

vi.mock("next/headers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/headers")>();
  return {
    ...actual,
    headers: vi.fn(async () => new Headers({ host: "localhost:3000", "x-forwarded-proto": "http" })),
  };
});

const TEST_CLIENT_SECRET = "super-secret-do-not-leak-040";

function buildMockDiagnosticsReport(
  overrides?: Partial<ConnectionDiagnosticsReport>,
): ConnectionDiagnosticsReport {
  const now = "2026-12-19T10:00:00.000Z";
  return {
    schemaVersion: CONNECTION_CENTRE_SCHEMA_VERSION,
    checkedAt: now,
    liveCheckPerformed: true,
    overallStatus: "CONNECTED",
    visibility: "user",
    application: {
      schemaVersion: CONNECTION_CENTRE_SCHEMA_VERSION,
      checkedAt: now,
      overallStatus: "CONNECTED",
      visibility: "user",
      application: {
        applicationId: "app_vastalliance_test" as ConnectionDiagnosticsReport["application"]["application"]["applicationId"],
        name: "VastAlliance",
        primaryOrigin: "http://localhost:3000",
        primaryUrl: "http://localhost:3000",
        registrationStatus: "APPROVED",
        approvalStatus: "CONNECTED",
        domainOwnershipStatus: "VERIFIED",
        domainVerificationStatus: "CONNECTED",
        clientAuthenticationStatus: "CONNECTED",
        enabledServices: { githubStorage: true },
        lastSuccessfulCommunicationAt: now,
      },
      checks: {
        authServerReachable: {
          id: "auth_server_reachable",
          label: "Yet Vast Auth Reachable",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Yet Vast Auth is reachable.",
          suggestedAction: null,
        },
        applicationDiscovery: {
          id: "application_discovery",
          label: "Application Discovery & Registration",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Application registration verified.",
          suggestedAction: null,
        },
        approvalStatus: {
          id: "approval_status",
          label: "Registration Approval",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Application approved.",
          suggestedAction: null,
        },
        domainVerification: {
          id: "domain_verification",
          label: "Domain Ownership Verification",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Domain verified.",
          suggestedAction: null,
        },
        clientAuthentication: {
          id: "client_authentication",
          label: "Application Client Authentication",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Client authenticated.",
          suggestedAction: null,
        },
        userSession: {
          id: "user_session",
          label: "Current User Session",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "User session verified.",
          suggestedAction: null,
        },
        identityLinks: {
          id: "identity_links",
          label: "User Identity Links",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Identity links loaded.",
          suggestedAction: null,
        },
        enabledServices: {
          id: "enabled_services",
          label: "Enabled Application Services",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "GitHub storage enabled.",
          suggestedAction: null,
        },
        githubStorageService: {
          id: "github_storage_service",
          label: "Central GitHub Storage Provider",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Central provider operational.",
          suggestedAction: null,
        },
        repositoryAuthorization: {
          id: "repository_authorization",
          label: "Application Repository Authorization & Access",
          status: "CONNECTED",
          checkedAt: now,
          errorCode: null,
          message: "Repository accessible.",
          suggestedAction: null,
        },
      },
    },
    identity: {
      schemaVersion: CONNECTION_CENTRE_SCHEMA_VERSION,
      checkedAt: now,
      sessionStatus: "CONNECTED",
      authKind: "persistent",
      yvUserId: "yv_seeker_canonical_01" as NonNullable<ConnectionDiagnosticsReport["identity"]["yvUserId"]>,
      displayName: "Ordinary Seeker",
      primaryEmail: "seeker@example.com",
      primaryEmailVerified: true,
      sessionExpiresAt: null,
      sessionLastActiveAt: now,
      google: {
        provider: "google",
        connected: true,
        status: "CONNECTED",
        publicAccountId: "g_12345",
        username: null,
        displayName: "Ordinary Seeker",
        email: "seeker@example.com",
        emailVerified: true,
        linkedAt: now,
        lastAuthenticatedAt: now,
        belongsToCurrentUser: true,
      },
      github: {
        provider: "github",
        connected: true,
        status: "CONNECTED",
        publicAccountId: "gh_personal_999",
        username: "personal-octocat",
        displayName: "Personal Octocat",
        email: null,
        emailVerified: false,
        linkedAt: now,
        lastAuthenticatedAt: now,
        belongsToCurrentUser: true,
      },
      links: [],
      errorCode: null,
      message: null,
      suggestedAction: null,
    },
    storageProvider: {
      schemaVersion: CONNECTION_CENTRE_SCHEMA_VERSION,
      checkedAt: now,
      status: "CONNECTED",
      configured: true,
      operational: true,
      authMechanism: "github_app_installation",
      identityKind: "github_app_installation",
      personalUsername: null,
      accountLogin: "yetvast-central-storage",
      accountId: "central_acct_42",
      accountType: "organization",
      installationId: 777001,
      appSlug: "yvs-central-storage-app",
      grantStatus: "ACTIVE",
      ownershipLabel: PROVIDER_OWNERSHIP_LABEL,
      errorCode: null,
      message: "Central provider operational.",
      suggestedAction: null,
    },
    repository: {
      schemaVersion: CONNECTION_CENTRE_SCHEMA_VERSION,
      checkedAt: now,
      applicationId: "app_vastalliance_test" as ConnectionDiagnosticsReport["repository"]["applicationId"],
      policyEnabled: true,
      tenancyMode: "app_delegated",
      authorizationStatus: "CONNECTED",
      accessStatus: "CONNECTED",
      owner: "YetVast",
      name: "YVSApps_Data_VastMatchesVerse",
      fullName: "YetVast/YVSApps_Data_VastMatchesVerse",
      private: true,
      defaultBranch: "main",
      accessible: true,
      capabilities: { read: true, write: true, create: true },
      repositories: [
        {
          owner: "YetVast",
          name: "YVSApps_Data_VastMatchesVerse",
          fullName: "YetVast/YVSApps_Data_VastMatchesVerse",
          private: true,
          defaultBranch: "main",
          accessible: true,
        },
      ],
      accessLabel: REPOSITORY_ACCESS_LABEL,
      errorCode: null,
      message: "Repository accessible through central storage provider.",
      suggestedAction: null,
    },
    checks: [],
    ...overrides,
  };
}

describe("Yet Vast Auth Connection Centre Integration", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  const ordinarySeeker: VastSessionUser = {
    yvUserId: "yv_seeker_canonical_01",
    role: "SEEKER",
    displayName: "Ordinary Seeker",
    email: "seeker@example.com",
    provider: "google",
    authenticatedAt: "2026-12-19T09:00:00.000Z",
    sessionId: "sess_seeker_cc_01",
  };

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "cc-test-secret-2026",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: TEST_CLIENT_SECRET,
      YETVAST_VMV_ADMIN_USER_ID: "different_admin_id",
    };
    setVmvControlPlaneStoreForTesting(new InMemoryVmvControlPlaneStore());
    mockSessionHolder.user = null;
    mockPathHolder.pathname = "/yetvastauth";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.clearAllMocks();
  });

  it("reserves yetvastauth slug so it cannot conflict with unit routes", () => {
    expect(validateUnitSlug("yetvastauth").valid).toBe(false);
  });

  it("blocks anonymous access to /yetvastauth and /api/yetvastauth/diagnostics", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    mockSessionHolder.user = null;
    await expect(YetVastAuthConnectionCentrePage()).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin?returnTo=/yetvastauth",
    );

    const getRes = await diagnosticsGet(
      new NextRequest("http://localhost:3000/api/yetvastauth/diagnostics"),
    );
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get("cache-control")).toBe("no-store");

    const postRes = await diagnosticsPost(
      new NextRequest("http://localhost:3000/api/yetvastauth/diagnostics", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    );
    expect(postRes.status).toBe(401);
    expect(postRes.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows an ordinary authenticated user to view /yetvastauth with separated identity, provider, and repository sections and no secrets", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://auth.yetvast.com/api/connection-centre/diagnostics") {
        capturedBodies.push(JSON.parse(String(init?.body || "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify(buildMockDiagnosticsReport()), { status: 200 });
      }
      return new Response("Unexpected upstream call", { status: 500 });
    }) as unknown as typeof fetch;

    mockSessionHolder.user = ordinarySeeker;
    const html = renderToStaticMarkup(await YetVastAuthConnectionCentrePage());

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0]).toMatchObject({
      yv_user_id: "yv_seeker_canonical_01",
      scope: "end_user",
      live: true,
      origin: "http://localhost:3000",
    });

    // Identity, personal GitHub, central provider GitHub, and repository authorization are separated
    expect(html).toContain("Connection Centre");
    expect(html).toContain("My Yet Vast Identity");
    expect(html).toContain("yv_seeker_canonical_01");
    expect(html).toContain("Personal GitHub identity");
    expect(html).toContain("personal-octocat");
    expect(html).toContain("Central GitHub Storage Provider");
    expect(html).toContain("yetvast-central-storage");
    expect(html).toContain("yvs-central-storage-app");
    expect(html).toContain("Application Repository");
    expect(html).toContain("YetVast/YVSApps_Data_VastMatchesVerse");
    expect(html).toContain("Recheck connection");

    // Secrets must never appear in rendered output
    expect(html).not.toContain(TEST_CLIENT_SECRET);
  });

  it("executes manual recheck via diagnostics route using canonical session ID, scope=end_user, and origin guard", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://auth.yetvast.com/api/connection-centre/diagnostics") {
        capturedBodies.push(JSON.parse(String(init?.body || "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify(buildMockDiagnosticsReport()), { status: 200 });
      }
      return new Response("Unexpected upstream call", { status: 500 });
    }) as unknown as typeof fetch;

    mockSessionHolder.user = ordinarySeeker;

    // Cross-origin POST must be rejected by SDK handler
    const crossOriginRes = await diagnosticsPost(
      new NextRequest("http://localhost:3000/api/yetvastauth/diagnostics", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
      }),
    );
    expect(crossOriginRes.status).toBe(403);
    expect(capturedBodies).toHaveLength(0);

    // Same-origin POST ignores client-supplied identity/scope and uses verified session userId + end_user
    const res = await diagnosticsPost(
      new NextRequest("http://localhost:3000/api/yetvastauth/diagnostics?yvUserId=spoofed&scope=server", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          yvUserId: "different_admin_id",
          yv_user_id: "different_admin_id",
          email: "admin@example.com",
          scope: "server",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0]).toMatchObject({
      yv_user_id: "yv_seeker_canonical_01",
      scope: "end_user",
      live: true,
    });

    const bodyText = await res.text();
    expect(bodyText).not.toContain(TEST_CLIENT_SECRET);
    const parsed = JSON.parse(bodyText) as ConnectionDiagnosticsReport;
    expect(parsed.schemaVersion).toBe(CONNECTION_CENTRE_SCHEMA_VERSION);
    expect(parsed.identity.yvUserId).toBe("yv_seeker_canonical_01");
  });

  it("renders loading, unavailable, and error states cleanly without leaking secrets", async () => {
    const loadingHtml = renderToStaticMarkup(React.createElement(YetVastAuthLoading));
    expect(loadingHtml).toContain("Loading connection status from Yet Vast Auth");

    mockSessionHolder.user = ordinarySeeker;

    // Unavailable upstream
    globalThis.fetch = vi.fn(async () => {
      throw new Error("Network down");
    }) as unknown as typeof fetch;

    const unavailableHtml = renderToStaticMarkup(await YetVastAuthConnectionCentrePage());
    expect(unavailableHtml).toContain("Yet Vast Auth is currently unavailable");
    expect(unavailableHtml).not.toContain(TEST_CLIENT_SECRET);

    // Invalid configuration error (mismatched origin)
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://vmv.yetvast.com";
    const errorHtml = renderToStaticMarkup(await YetVastAuthConnectionCentrePage());
    expect(errorHtml).toContain("Connection diagnostics unavailable");
    expect(errorHtml).not.toContain(TEST_CLIENT_SECRET);
  });

  it("includes Yet Vast Auth link in authenticated profile menu and hides it when signed out", () => {
    const signedOutHtml = renderToStaticMarkup(
      React.createElement(Navbar, { user: null, platformRole: null }),
    );
    expect(signedOutHtml).not.toContain('href="/yetvastauth"');
    expect(signedOutHtml).toContain("Sign in with YetVastAuth");

    const signedInHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: ordinarySeeker,
        platformRole: "SEEKER",
      }),
    );
    expect(signedInHtml).toContain('href="/yetvastauth"');
    expect(signedInHtml).toContain("Yet Vast Auth");
    expect(signedInHtml).toContain("Sign Out");
    expect(signedInHtml).toContain('aria-current="page"');
  });
});
