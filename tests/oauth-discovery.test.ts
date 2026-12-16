import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { asApplicationId, asProviderSubjectId, asYvUserId } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  generateAssertionSigningKeyPair,
  SessionAndApplicationService,
} from "@yetvast/auth/server";
import {
  clearApplicationDiscoveryCache,
  discoverVastAllianceIdentity,
  exchangeYetVastCode,
  initiateYetVastGoogleLogin,
  resolveAppOrigin,
} from "@/lib/auth/oauth";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";
import { GET as signInGet } from "@/app/api/auth/signin/route";
import { GET as callbackGet } from "@/app/api/auth/callback/route";
import { GET as signOutGet, POST as signOutPost } from "@/app/api/auth/signout/route";
import { profileService } from "@/services/profile.service";

function makeRealTimeAuthorityHarness() {
  const keyPair = generateAssertionSigningKeyPair({ kid: "vastally-test-key-1", alg: "EdDSA" });
  const store = new NonProductionInMemoryAuthStore();
  const service = new SessionAndApplicationService(store, {
    issuer: "https://auth.example.test",
    assertionSigningSecret: "0123456789abcdef0123456789abcdef",
    assertionSigningKey: keyPair,
    dnsResolver: async () => [["yetvast-verified"]],
  });

  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));

    if (url.origin !== "https://auth.example.test") {
      return new Response("Unexpected host", { status: 500 });
    }

    if (url.pathname === "/api/applications/discover") {
      const originParam = url.searchParams.get("origin") ?? "";
      try {
        const app = await service.discoverApplicationByOrigin(originParam);
        return new Response(
          JSON.stringify({
            applicationId: app.applicationId,
            name: app.name,
            primaryOrigin: app.primaryOrigin,
            callbackUrl: `${app.primaryOrigin}/api/auth/callback`,
            status: app.status,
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
          {
            status: e.httpStatus ?? 404,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
    }

    if (url.pathname === "/api/token") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        grant_type?: string;
        app_id?: string;
        code?: string;
        redirect_uri?: string;
        code_verifier?: string;
      };
      try {
        const exchanged = await service.exchangeAuthorizationCode({
          applicationId: asApplicationId(String(body.app_id ?? "")),
          code: String(body.code ?? ""),
          redirectUri: String(body.redirect_uri ?? ""),
          ...(body.code_verifier ? { codeVerifier: body.code_verifier } : {}),
        });
        return new Response(
          JSON.stringify({
            assertion_token: exchanged.assertionToken,
            assertion: exchanged.assertion,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      } catch (err) {
        const e = err as { code?: string; message?: string; httpStatus?: number };
        return new Response(
          JSON.stringify({
            error: e.code ?? "AUTHORIZATION_CODE_INVALID",
            error_description: e.message ?? "Token exchange rejected",
          }),
          {
            status: e.httpStatus ?? 400,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
    }

    if (url.pathname === "/.well-known/jwks.json") {
      return new Response(JSON.stringify(service.getJwks()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("Not found", { status: 404 });
  };

  return { service, mockFetch };
}

async function registerApprovedApp(
  service: SessionAndApplicationService,
  name: string,
  primaryUrl: string,
) {
  const devUser = asYvUserId("dev-registrant");
  const authAdmin = asYvUserId("central-auth-admin");
  const registered = await service.requestApplicationRegistration(
    {
      applicationName: name,
      primaryUrl,
      enabledProviders: ["google"],
      allowEphemeralGithub: false,
      requirePersistentIdentity: true,
    },
    devUser,
  );
  await service.verifyDomainOwnership(registered.applicationId, devUser);
  return service.approveApplication(registered.applicationId, authAdmin, "Approved for test");
}

function getCookieHeaderValue(response: Response, cookieName: string): string | undefined {
  const anyHeaders = response.headers as unknown as {
    getSetCookie?: () => string[];
  };
  const setCookies =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""].filter(Boolean);

  for (const header of setCookies) {
    if (header.startsWith(`${cookieName}=`)) {
      const semiIndex = header.indexOf(";");
      const rawValue =
        semiIndex === -1
          ? header.slice(cookieName.length + 1)
          : header.slice(cookieName.length + 1, semiIndex);
      return decodeURIComponent(rawValue);
    }
  }
  return undefined;
}

describe("VastAlliance Dynamic Yet Vast Auth Identity Discovery & Full OAuth Lifecycle", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    clearApplicationDiscoveryCache();
    delete process.env.YETVAST_APP_ID;
    delete process.env.YETVAST_APPLICATION_ID;
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    delete process.env.APP_ORIGIN;
    delete process.env.YETVAST_AUTH_ORIGIN;
    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_ID;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    clearApplicationDiscoveryCache();
    vi.restoreAllMocks();
  });

  it("ignores legacy YETVAST_APP_ID overrides and never falls back to a hardcoded consumer slug", async () => {
    const { service, mockFetch } = makeRealTimeAuthorityHarness();
    const consumerOrigin = "https://consumer-one.example.test";
    const approved = await registerApprovedApp(service, "Synthetic Alliance Portal", consumerOrigin);

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    // Even if a stale environment variable exists at runtime, VastAlliance must ignore it.
    process.env.YETVAST_APP_ID = "legacy-guessed-slug";

    const login = await initiateYetVastGoogleLogin({
      appOrigin: consumerOrigin,
      fetchImpl: mockFetch,
    });

    const authorizeUrl = new URL(login.authorizeUrl);
    expect(authorizeUrl.origin).toBe("https://auth.example.test");
    expect(authorizeUrl.pathname).toBe("/authorize");
    expect(authorizeUrl.searchParams.get("app_id")).toBe(approved.applicationId);
    expect(authorizeUrl.searchParams.get("app_id")).not.toBe("vastalliance");
    expect(authorizeUrl.searchParams.get("app_id")).not.toBe("legacy-guessed-slug");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(`${consumerOrigin}/api/auth/callback`);
    expect(authorizeUrl.searchParams.get("provider")).toBe("google");
    expect(authorizeUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(login.applicationId).toBe(approved.applicationId);
  });

  it("completes end-to-end discovery, signin, Google callback, session creation, profile persistence, signout, and re-login", async () => {
    const { service, mockFetch } = makeRealTimeAuthorityHarness();
    const consumerOrigin = "https://alliance-prod.example.test";
    const approved = await registerApprovedApp(service, "Alliance Portal", consumerOrigin);

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    process.env.NEXT_PUBLIC_APP_ORIGIN = consumerOrigin;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "admin_canonical";
    globalThis.fetch = mockFetch;

    // 1. Login initiation via GET /api/auth/signin
    const signinReq = new NextRequest(`${consumerOrigin}/api/auth/signin`);
    const signinRes = await signInGet(signinReq);
    expect(signinRes.status).toBe(302);

    const locationHeader = signinRes.headers.get("location");
    expect(locationHeader).toBeTruthy();
    const authorizeUrl = new URL(locationHeader!);
    expect(authorizeUrl.searchParams.get("app_id")).toBe(approved.applicationId);
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(`${consumerOrigin}/api/auth/callback`);
    expect(authorizeUrl.searchParams.get("provider")).toBe("google");

    const flowCookieRaw = getCookieHeaderValue(signinRes, OAUTH_COOKIE_NAME);
    expect(flowCookieRaw).toBeTruthy();
    const flowData = JSON.parse(flowCookieRaw!) as {
      state: string;
      codeVerifier: string;
      applicationId: string;
      appOrigin: string;
    };
    expect(flowData.applicationId).toBe(approved.applicationId);
    expect(flowData.appOrigin).toBe(consumerOrigin);

    // 2. Simulate central Google authentication & authorization code issuance
    const codeChallenge = authorizeUrl.searchParams.get("code_challenge")!;
    const returnedState = authorizeUrl.searchParams.get("state")!;
    const { rawCode: authCode1 } = await service.issueAuthorizationCode({
      applicationId: approved.applicationId,
      redirectUri: `${consumerOrigin}/api/auth/callback`,
      appState: returnedState,
      appCodeChallenge: codeChallenge,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_existing_01"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-oauth-sub-101"),
      displayName: "Aarav Patel",
      email: "aarav@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    // 3. Callback handling, /api/token code exchange, JWKS verification, host-bound session creation
    const callbackReq = new NextRequest(
      `${consumerOrigin}/api/auth/callback?code=${encodeURIComponent(authCode1)}&state=${encodeURIComponent(returnedState)}`,
      {
        headers: {
          cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flowCookieRaw!)}`,
        },
      },
    );
    const callbackRes = await callbackGet(callbackReq);
    expect(callbackRes.status).toBe(307);
    expect(callbackRes.headers.get("location")).toBe(`${consumerOrigin}/`);

    const sessionCookie = getCookieHeaderValue(callbackRes, SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeTruthy();
    const verifiedSession = verifySessionToken(sessionCookie!);
    expect(verifiedSession).not.toBeNull();
    expect(verifiedSession?.yvUserId).toBe("seeker_existing_01");
    expect(verifiedSession?.role).toBe("SEEKER");
    expect(verifiedSession?.provider).toBe("google");

    // Ensure session cookie is strictly host-bound (no Domain= attribute)
    const rawSetCookieHeader = callbackRes.headers.get("set-cookie") ?? "";
    expect(rawSetCookieHeader.toLowerCase()).not.toContain("domain=");

    // 4. Persist user profile tied to canonical yvUserId
    const createdProfile = await profileService.createProfile(
      {
        yvUserId: verifiedSession!.yvUserId,
        role: verifiedSession!.role,
        displayName: verifiedSession!.displayName,
        email: verifiedSession!.email,
        provider: verifiedSession!.provider,
        authenticatedAt: verifiedSession!.authenticatedAt,
      },
      {
        name: "Aarav Patel",
        details: [{ label: "City", value: "Ahmedabad" }],
      },
    );
    expect(createdProfile.createdByUserId).toBe("seeker_existing_01");

    // 5. Logout clears host-bound session and OAuth cookies
    const signoutRes = await signOutGet(new NextRequest(`${consumerOrigin}/api/auth/signout`));
    expect(signoutRes.status).toBe(307);
    expect(signoutRes.headers.get("location")).toBe(`${consumerOrigin}/`);
    const postSignoutRes = await signOutPost(
      new NextRequest(`${consumerOrigin}/api/auth/signout`, { method: "POST" }),
    );
    expect(postSignoutRes.status).toBe(307);

    // 6. Subsequent login retains existing identity and profile ownership
    const signinRes2 = await signInGet(new NextRequest(`${consumerOrigin}/api/auth/signin`));
    expect(signinRes2.status).toBe(302);
    const authorizeUrl2 = new URL(signinRes2.headers.get("location")!);
    expect(authorizeUrl2.searchParams.get("app_id")).toBe(approved.applicationId);

    const flowCookieRaw2 = getCookieHeaderValue(signinRes2, OAUTH_COOKIE_NAME)!;
    const { rawCode: authCode2 } = await service.issueAuthorizationCode({
      applicationId: approved.applicationId,
      redirectUri: `${consumerOrigin}/api/auth/callback`,
      appState: authorizeUrl2.searchParams.get("state")!,
      appCodeChallenge: authorizeUrl2.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_existing_01"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-oauth-sub-101"),
      displayName: "Aarav Patel",
      email: "aarav@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const callbackRes2 = await callbackGet(
      new NextRequest(
        `${consumerOrigin}/api/auth/callback?code=${encodeURIComponent(authCode2)}&state=${encodeURIComponent(
          authorizeUrl2.searchParams.get("state")!,
        )}`,
        {
          headers: {
            cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flowCookieRaw2)}`,
          },
        },
      ),
    );
    expect(callbackRes2.status).toBe(307);
    const session2 = verifySessionToken(getCookieHeaderValue(callbackRes2, SESSION_COOKIE_NAME)!);
    expect(session2?.yvUserId).toBe("seeker_existing_01");

    const retainedProfile = await profileService.getOwnProfile({
      yvUserId: session2!.yvUserId,
      role: session2!.role,
      displayName: session2!.displayName,
      email: session2!.email,
      provider: session2!.provider,
      authenticatedAt: session2!.authenticatedAt,
    });
    expect(retainedProfile?.profileId).toBe(createdProfile.profileId);

    // 7. VMVAdmin canonical user routes to /vmv-admin after callback
    const adminSigninRes = await signInGet(new NextRequest(`${consumerOrigin}/api/auth/signin`));
    const adminAuthUrl = new URL(adminSigninRes.headers.get("location")!);
    const adminFlowCookie = getCookieHeaderValue(adminSigninRes, OAUTH_COOKIE_NAME)!;
    const { rawCode: adminCode } = await service.issueAuthorizationCode({
      applicationId: approved.applicationId,
      redirectUri: `${consumerOrigin}/api/auth/callback`,
      appState: adminAuthUrl.searchParams.get("state")!,
      appCodeChallenge: adminAuthUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId("admin_canonical"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-admin-sub"),
      displayName: "Central Operator",
      email: "operator@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });
    const adminCallbackRes = await callbackGet(
      new NextRequest(
        `${consumerOrigin}/api/auth/callback?code=${encodeURIComponent(adminCode)}&state=${encodeURIComponent(
          adminAuthUrl.searchParams.get("state")!,
        )}`,
        {
          headers: {
            cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(adminFlowCookie)}`,
          },
        },
      ),
    );
    expect(adminCallbackRes.status).toBe(307);
    expect(adminCallbackRes.headers.get("location")).toBe(`${consumerOrigin}/vmv-admin`);
    const adminSession = verifySessionToken(
      getCookieHeaderValue(adminCallbackRes, SESSION_COOKIE_NAME)!,
    );
    expect(adminSession?.role).toBe("VMV_ADMIN");
  });

  it("rejects wrong request origins against NEXT_PUBLIC_APP_ORIGIN with explicit diagnostics", async () => {
    const { service, mockFetch } = makeRealTimeAuthorityHarness();
    const consumerOrigin = "https://configured-origin.example.test";
    await registerApprovedApp(service, "Configured App", consumerOrigin);

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    process.env.NEXT_PUBLIC_APP_ORIGIN = consumerOrigin;
    globalThis.fetch = mockFetch;

    expect(() => resolveAppOrigin("https://wrong-origin.example.test")).toThrow(
      /does not match configured application origin/,
    );

    const res = await signInGet(new NextRequest("https://wrong-origin.example.test/api/auth/signin"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      code: string;
      details: string;
      diagnostics: { requestOrigin: string };
    };
    expect(body.code).toBe("CONFIGURATION_INVALID");
    expect(body.details).toContain("wrong-origin.example.test");
    expect(body.diagnostics.requestOrigin).toBe("https://wrong-origin.example.test");
  });

  it("fails closed with explicit diagnostics for unknown applications instead of falling back", async () => {
    const { mockFetch } = makeRealTimeAuthorityHarness();

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://unregistered-consumer.example.test";
    globalThis.fetch = mockFetch;

    const res = await signInGet(
      new NextRequest("https://unregistered-consumer.example.test/api/auth/signin"),
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as {
      code: string;
      diagnostics: { appOrigin?: string; requestOrigin: string; callbackPath: string };
    };
    expect(body.code).toBe("APPLICATION_NOT_REGISTERED");
    expect(body.diagnostics.requestOrigin).toBe("https://unregistered-consumer.example.test");
    expect(body.diagnostics.callbackPath).toBe("/api/auth/callback");
  });

  it("validates discovered primaryOrigin, canonical callbackUrl path, and approval status", async () => {
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";

    await expect(
      discoverVastAllianceIdentity({
        appOrigin: "https://consumer-a.example.test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              applicationId: "consumer-a-12345678",
              name: "Tampered Origin",
              primaryOrigin: "https://evil.example.test",
              callbackUrl: "https://consumer-a.example.test/api/auth/callback",
              status: "APPROVED",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      }),
    ).rejects.toMatchObject({ code: "CONFIGURATION_INVALID" });

    clearApplicationDiscoveryCache();

    await expect(
      discoverVastAllianceIdentity({
        appOrigin: "https://consumer-b.example.test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              applicationId: "consumer-b-12345678",
              name: "Bad Callback",
              primaryOrigin: "https://consumer-b.example.test",
              callbackUrl: "https://consumer-b.example.test/wrong/callback",
              status: "APPROVED",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      }),
    ).rejects.toMatchObject({ code: "INVALID_REDIRECT_URI" });

    clearApplicationDiscoveryCache();

    await expect(
      discoverVastAllianceIdentity({
        appOrigin: "https://consumer-c.example.test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              applicationId: "consumer-c-12345678",
              name: "Pending App",
              primaryOrigin: "https://consumer-c.example.test",
              callbackUrl: "https://consumer-c.example.test/api/auth/callback",
              status: "PENDING",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      }),
    ).rejects.toMatchObject({ code: "APPLICATION_PENDING_APPROVAL" });
  });

  it("rejects OAuth callback tampering (mismatched state or cross-application assertion)", async () => {
    const { service, mockFetch } = makeRealTimeAuthorityHarness();
    const consumerOrigin = "https://alliance-tamper.example.test";
    const approved = await registerApprovedApp(service, "Tamper Test App", consumerOrigin);

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    process.env.NEXT_PUBLIC_APP_ORIGIN = consumerOrigin;
    globalThis.fetch = mockFetch;

    const signinRes = await signInGet(new NextRequest(`${consumerOrigin}/api/auth/signin`));
    const flowCookieRaw = getCookieHeaderValue(signinRes, OAUTH_COOKIE_NAME)!;
    const flowData = JSON.parse(flowCookieRaw) as {
      state: string;
      codeVerifier: string;
      applicationId: string;
    };

    // State mismatch rejected cleanly without session cookie
    const badStateRes = await callbackGet(
      new NextRequest(`${consumerOrigin}/api/auth/callback?code=any&state=wrong-state`, {
        headers: {
          cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flowCookieRaw)}`,
        },
      }),
    );
    expect(badStateRes.status).toBe(307);
    const badStateLocation = new URL(badStateRes.headers.get("location")!);
    expect(badStateLocation.searchParams.get("auth_error")).toContain("Invalid OAuth state");
    expect(getCookieHeaderValue(badStateRes, SESSION_COOKIE_NAME)).toBeUndefined();

    // Direct exchangeYetVastCode also validates code/PKCE and origin consistency
    await expect(
      exchangeYetVastCode({
        code: "invalid-code",
        codeVerifier: flowData.codeVerifier,
        appOrigin: consumerOrigin,
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({ code: "AUTHORIZATION_CODE_INVALID" });

    expect(flowData.applicationId).toBe(approved.applicationId);
  });
});
