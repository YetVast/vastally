import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asApplicationId, asProviderSubjectId, asYvUserId } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  clearApplicationDiscoveryCache,
  generateAssertionSigningKeyPair,
  GitHubStorageService,
  SessionAndApplicationService,
} from "@yetvast/auth/server";
import VmvAdminUnitsPage from "@/app/vmv-admin/page";
import { GET as callbackGet } from "@/app/api/auth/callback/route";
import { GET as signInGet } from "@/app/api/auth/signin/route";
import {
  exchangeYetVastCode,
  initiateYetVastGoogleLogin,
} from "@/lib/auth/oauth";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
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
import { initiateCentralGitHubStorageConnect } from "@/lib/github/github-storage-auth";
import {
  clearVmvAdminSessionDiscoveryCache,
  registerActiveVmvAdminSession,
} from "@/lib/auth/vmv-admin-session";
import { VastSessionUser } from "@/types/user";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  usePathname: vi.fn(() => "/vmv-admin"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

describe("VastAlliance Server Component & OAuth Dynamic Configuration Without NEXT_PUBLIC_APP_ORIGIN", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  const adminUser: VastSessionUser = {
    yvUserId: "yvnowyv",
    role: "ADMIN",
    displayName: "Admin User",
    email: "admin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-11-29T10:00:00Z",
    sessionId: "sess_dyn_admin",
  };

  function setupCentralAuthority() {
    const store = new NonProductionInMemoryAuthStore();
    const keyPair = generateAssertionSigningKeyPair({ kid: "va-dyn-key-1", alg: "EdDSA" });
    const sessions = new SessionAndApplicationService(store, {
      issuer: "https://auth.example.test",
      assertionSigningSecret: "0123456789abcdef0123456789abcdef",
      assertionSigningKey: keyPair,
      dnsResolver: async () => [["yetvast-verified"]],
    });

    const githubStorage = new GitHubStorageService(store, {
      authOrigin: "https://auth.example.test",
      serviceTokenEncryptionKey: "service-token-key-distinct-at-least-32-chars",
      oauth: {
        clientId: "gh-oauth-client",
        clientSecret: "gh-oauth-secret",
      },
      resolveApplication: (identifier, redirectUri, tx) =>
        sessions.resolveRegisteredApplication(identifier, redirectUri, tx),
    });

    const fetchMock: typeof fetch = async (input, init) => {
      const url = new URL(String(input));

      if (url.origin !== "https://auth.example.test") {
        return new Response("Unexpected host", { status: 500 });
      }

      if (url.pathname === "/api/applications/discover") {
        if (init?.method !== "POST") {
          return new Response(
            JSON.stringify({
              error: "CONFIGURATION_INVALID",
              message: "Expected authenticated POST discovery when clientSecret is configured.",
            }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          );
        }
        const body = JSON.parse(String(init.body ?? "{}")) as {
          client_secret?: string;
          app_id?: string;
          origin?: string;
        };
        try {
          const resolved = await sessions.resolveApplicationConfigurationWithDiagnostics({
            ...(body.client_secret ? { clientSecret: body.client_secret } : {}),
            ...(body.app_id ? { applicationId: body.app_id } : {}),
            ...(body.origin ? { expectedOrigin: body.origin } : {}),
          });
          return new Response(
            JSON.stringify({
              applicationId: resolved.application.applicationId,
              name: resolved.application.name,
              primaryOrigin: resolved.primaryOrigin,
              primaryUrl: resolved.application.primaryUrl,
              callbackUrl: resolved.callbackUrl,
              allowedRedirectUris: resolved.application.allowedRedirectUris,
              enabledProviders: resolved.application.enabledProviders,
              status: resolved.application.status,
              ownershipVerificationStatus: resolved.diagnostics.ownershipVerificationStatus,
              diagnostics: resolved.diagnostics,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        } catch (err) {
          const e = err as {
            code?: string;
            message?: string;
            safeMessage?: string;
            httpStatus?: number;
          };
          return new Response(
            JSON.stringify({
              error: e.code ?? "CONFIGURATION_INVALID",
              message: e.message ?? "Discovery failed",
              safeMessage: e.safeMessage ?? "Discovery failed",
            }),
            { status: e.httpStatus ?? 400, headers: { "Content-Type": "application/json" } },
          );
        }
      }

      if (url.pathname === "/api/services/github/status") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          app_id: string;
          client_secret: string;
          grant_id?: string;
        };
        const status = await githubStorage.getStatusForApplication({
          applicationId: asApplicationId(body.app_id),
          clientSecret: body.client_secret,
          ...(body.grant_id ? { grantId: body.grant_id } : {}),
        });
        return new Response(JSON.stringify(status), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/api/services/github/connect-intent") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          app_id: string;
          client_secret: string;
          initiator_yv_user_id: string;
          return_to: string;
          target_repo_name?: string;
        };
        const intent = await githubStorage.createConnectIntent({
          applicationId: asApplicationId(body.app_id),
          clientSecret: body.client_secret,
          initiatorYvUserId: asYvUserId(body.initiator_yv_user_id),
          returnTo: body.return_to,
          ...(body.target_repo_name ? { targetRepoName: body.target_repo_name } : {}),
        });
        return new Response(JSON.stringify(intent), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/api/token") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          app_id: string;
          code: string;
          redirect_uri: string;
          code_verifier?: string;
          client_secret?: string;
        };
        const exchanged = await sessions.exchangeAuthorizationCode({
          applicationId: asApplicationId(body.app_id),
          code: body.code,
          redirectUri: body.redirect_uri,
          ...(body.code_verifier ? { codeVerifier: body.code_verifier } : {}),
          ...(body.client_secret ? { clientSecret: body.client_secret } : {}),
        });
        return new Response(
          JSON.stringify({
            assertion_token: exchanged.assertionToken,
            assertion: exchanged.assertion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.pathname === "/.well-known/jwks.json") {
        return new Response(JSON.stringify(sessions.getJwks()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    };

    return { store, sessions, githubStorage, fetchMock };
  }

  beforeEach(() => {
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());

    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    delete process.env.APP_ORIGIN;
    delete process.env.YETVAST_APP_ID;
    delete process.env.YETVAST_APPLICATION_ID;
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yvnowyv";
    clearApplicationDiscoveryCache();
    clearVmvAdminSessionDiscoveryCache();
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    clearApplicationDiscoveryCache();
    clearVmvAdminSessionDiscoveryCache();
    vi.restoreAllMocks();
  });

  it("renders /vmv-admin Server Component cleanly without NEXT_PUBLIC_APP_ORIGIN using centrally resolved configuration", async () => {
    const { store, sessions } = setupCentralAuthority();
    const adminId = asYvUserId("yvnowyv");
    const appOrigin = "https://alliance-prod.example.test";
    const clientSecret = "va-prod-secret-0000000000000000001";

    await store.runInTransaction(async (tx) => {
      await tx.saveUser({
        yvUserId: adminId,
        status: "active",
        displayName: "Admin User",
        primaryEmail: "admin@yetvast.com",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      {
        applicationName: "Alliance Production",
        primaryUrl: appOrigin,
      },
      adminId,
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, adminId, "Approved");
    await sessions.registerApplication({
      ...approved,
      clientSecret,
      adminUserIds: [adminId],
    });

    process.env.YETVAST_AUTH_CLIENT_SECRET = clientSecret;
    const { createMockYetVastCentralStorage } = await import(
      "./helpers/mock-yetvast-central-storage"
    );
    const mockCentral = createMockYetVastCentralStorage({
      authOrigin: "https://auth.example.test",
      applicationId: reg.applicationId,
      applicationName: "Alliance Production",
      primaryOrigin: appOrigin,
      expectedClientSecret: clientSecret,
      yetVastOwnedEnabled: true,
      centralPatAvailable: true,
      repoExists: true,
      repoPrivate: true,
    });
    globalThis.fetch = mockCentral.fetchImpl;
    await registerActiveVmvAdminSession({
      sessionId: adminUser.sessionId!,
      yvUserId: adminUser.yvUserId,
      issuedAt: adminUser.authenticatedAt,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mockSessionHolder.user = adminUser;

    // Render VMVAdmin units list Server Component directly with NEXT_PUBLIC_APP_ORIGIN & APP_ORIGIN deleted
    const element = await VmvAdminUnitsPage();
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Units");
    expect(html).toContain("Central Storage: Connected");
    expect(html).not.toContain("Connect Central GitHub");
    expect(html).not.toContain("GitHub Connection Required");
    expect(html).not.toContain("Application origin is not configured");

    // Interactive OAuth connect intent MUST be blocked in Yet Vast-Owned central PAT mode
    await expect(
      initiateCentralGitHubStorageConnect({
        adminYvUserId: "yvnowyv",
      }),
    ).rejects.toThrow(/Yet Vast-Owned central storage/i);
  });

  it("enforces Public Client (PKCE Only) identity OAuth even when YETVAST_AUTH_CLIENT_SECRET is set and rejects untrusted origins", async () => {
    const { sessions, fetchMock } = setupCentralAuthority();
    const adminId = asYvUserId("yvnowyv");
    const trustedOrigin = "https://vmv-public.example.test";
    const untrustedOrigin = "https://unregistered-spoof.example.test";

    const reg1 = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Public PKCE", primaryUrl: trustedOrigin },
      adminId,
    );
    await sessions.verifyDomainOwnership(reg1.applicationId);
    const app1 = await sessions.approveApplication(reg1.applicationId, adminId, "Approved");

    // Simulate a stale/unrelated YETVAST_AUTH_CLIENT_SECRET in runtime env while the
    // application is registered as a Public Client (PKCE Only) with no client secret.
    process.env.YETVAST_AUTH_CLIENT_SECRET = "stale-or-service-secret-not-for-identity-oauth";

    const publicFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/applications/discover") {
        expect(init?.method).toBe("GET");
        const originParam = url.searchParams.get("origin") ?? "";
        try {
          const resolved = await sessions.resolveApplicationConfigurationWithDiagnostics({
            expectedOrigin: originParam,
          });
          return new Response(
            JSON.stringify({
              applicationId: resolved.application.applicationId,
              name: resolved.application.name,
              primaryOrigin: resolved.primaryOrigin,
              primaryUrl: resolved.application.primaryUrl,
              callbackUrl: resolved.callbackUrl,
              allowedRedirectUris: resolved.application.allowedRedirectUris,
              enabledProviders: resolved.application.enabledProviders,
              status: resolved.application.status,
              ownershipVerificationStatus: resolved.diagnostics.ownershipVerificationStatus,
              diagnostics: resolved.diagnostics,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        } catch (err) {
          const e = err as { code?: string; message?: string; safeMessage?: string; httpStatus?: number };
          return new Response(
            JSON.stringify({
              error: e.code ?? "APPLICATION_NOT_REGISTERED",
              message: e.message ?? "Not registered",
              safeMessage: e.safeMessage ?? "Application is not registered.",
            }),
            { status: e.httpStatus ?? 404, headers: { "Content-Type": "application/json" } },
          );
        }
      }
      if (url.pathname === "/api/token") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        expect(body.client_secret).toBeUndefined();
      }
      return fetchMock(input, init);
    };
    globalThis.fetch = publicFetch;

    // Unregistered / spoofed requestOrigin MUST be rejected cleanly
    await expect(
      initiateYetVastGoogleLogin({ requestOrigin: untrustedOrigin }),
    ).rejects.toMatchObject({ code: "APPLICATION_NOT_REGISTERED" });

    // Valid Public Client PKCE sign-in & callback succeed even with stale YETVAST_AUTH_CLIENT_SECRET
    const signinRes = await signInGet(new NextRequest(`${trustedOrigin}/api/auth/signin`));
    expect(signinRes.status).toBe(302);
    const authUrl = new URL(signinRes.headers.get("location")!);
    expect(authUrl.searchParams.get("app_id")).toBe(app1.applicationId);
    expect(authUrl.searchParams.get("redirect_uri")).toBe(`${trustedOrigin}/api/auth/callback`);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");

    const setCookieHeader = signinRes.headers.get("set-cookie") ?? "";
    const match = setCookieHeader.match(new RegExp(`${OAUTH_COOKIE_NAME}=([^;]+)`));
    expect(match).toBeTruthy();
    const flowCookieRaw = decodeURIComponent(match![1]!);

    const { rawCode } = await sessions.issueAuthorizationCode({
      applicationId: app1.applicationId,
      redirectUri: `${trustedOrigin}/api/auth/callback`,
      appState: authUrl.searchParams.get("state")!,
      appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_public_dyn"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-sub-seeker-public-1"),
      displayName: "Public Seeker",
      email: "seeker-public@yetvast.com",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const callbackRes = await callbackGet(
      new NextRequest(
        `${trustedOrigin}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
          authUrl.searchParams.get("state")!,
        )}`,
        {
          headers: {
            cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flowCookieRaw)}`,
          },
        },
      ),
    );
    expect(callbackRes.status).toBe(307);
    expect(callbackRes.headers.get("location")).toBe(`${trustedOrigin}/`);

    const sessionHeader = callbackRes.headers.get("set-cookie") ?? "";
    const sessionMatch = sessionHeader.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    expect(sessionMatch).toBeTruthy();
    const verified = verifySessionToken(decodeURIComponent(sessionMatch![1]!));
    expect(verified?.yvUserId).toBe("seeker_public_dyn");
    expect(verified?.role).toBe("SEEKER");

    const flowParsed = JSON.parse(flowCookieRaw) as { codeVerifier: string };
    const { rawCode: rawCode2 } = await sessions.issueAuthorizationCode({
      applicationId: app1.applicationId,
      redirectUri: `${trustedOrigin}/api/auth/callback`,
      appState: "direct-state",
      appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_dyn_1"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-sub-seeker-dyn"),
      displayName: "Seeker",
      email: "seeker@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });
    const directExchange = await exchangeYetVastCode({
      code: rawCode2,
      codeVerifier: flowParsed.codeVerifier,
      appOrigin: trustedOrigin,
    });
    expect(directExchange.applicationId).toBe(app1.applicationId);
    expect(directExchange.appOrigin).toBe(trustedOrigin);
  });
});
