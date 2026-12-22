import crypto from "crypto";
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
  discoverVmvIdentity,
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
import { clearVmvAdminSessionDiscoveryCache } from "@/lib/auth/vmv-admin-session";
import { profileService } from "@/services/profile.service";

let harnessCounter = 0;

function makeRealTimeAuthorityHarness(authOrigin = "https://auth.example.test") {
  harnessCounter += 1;
  const keyPair = generateAssertionSigningKeyPair({
    kid: `vastally-test-key-${harnessCounter}`,
    alg: "EdDSA",
  });
  const store = new NonProductionInMemoryAuthStore();
  const service = new SessionAndApplicationService(store, {
    issuer: authOrigin,
    assertionSigningSecret: "0123456789abcdef0123456789abcdef",
    assertionSigningKey: keyPair,
    dnsResolver: async () => [["yetvast-verified"]],
  });

  const exclusiveSessions = new Map<
    string,
    { yvUserId: string; activeSessionIdHash: string; issuedAt: string; expiresAt: string }
  >();

  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));

    if (url.origin !== authOrigin) {
      return new Response("Unexpected host", { status: 500 });
    }

    if (url.pathname === "/api/applications/discover") {
      if ((init?.method ?? "GET").toUpperCase() === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          origin?: string;
          client_secret?: string;
        };
        try {
          const resolved = await service.resolveApplicationConfigurationWithDiagnostics({
            ...(body.client_secret ? { clientSecret: body.client_secret } : {}),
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
          const e = err as { code?: string; message?: string; safeMessage?: string; httpStatus?: number };
          return new Response(
            JSON.stringify({
              error: e.code ?? "INVALID_CLIENT_CREDENTIALS",
              message: e.message ?? "Discovery failed",
              safeMessage: e.safeMessage ?? "Discovery failed",
            }),
            { status: e.httpStatus ?? 401, headers: { "Content-Type": "application/json" } },
          );
        }
      }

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

    if (url.pathname === "/api/sessions/exclusive") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        action?: string;
        app_id?: string;
        client_secret?: string;
        slot_key?: string;
        yv_user_id?: string;
        session_id_hash?: string;
        issued_at?: string;
        expires_at?: string;
      };
      if (!body.client_secret) {
        return new Response(
          JSON.stringify({ error: "INVALID_CLIENT_CREDENTIALS", message: "Client secret required." }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }
      const key = `${body.app_id ?? ""}:${body.slot_key ?? "admin_session"}`;
      if (body.action === "register") {
        const replacedPrevious = exclusiveSessions.has(key);
        exclusiveSessions.set(key, {
          yvUserId: String(body.yv_user_id ?? ""),
          activeSessionIdHash: String(body.session_id_hash ?? ""),
          issuedAt: String(body.issued_at ?? ""),
          expiresAt: String(body.expires_at ?? ""),
        });
        return new Response(
          JSON.stringify({
            ok: true,
            applicationId: body.app_id,
            slotKey: body.slot_key,
            yvUserId: body.yv_user_id,
            issuedAt: body.issued_at,
            expiresAt: body.expires_at,
            replacedPrevious,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (body.action === "validate") {
        const existing = exclusiveSessions.get(key);
        if (!existing) {
          return new Response(JSON.stringify({ valid: false, reason: "session_revoked" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (existing.activeSessionIdHash !== body.session_id_hash) {
          return new Response(JSON.stringify({ valid: false, reason: "session_replaced" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ valid: true, expiresAt: existing.expiresAt }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, cleared: exclusiveSessions.delete(key) }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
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
    clearVmvAdminSessionDiscoveryCache();
    delete process.env.YETVAST_APP_ID;
    delete process.env.YETVAST_APPLICATION_ID;
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    delete process.env.APP_ORIGIN;
    delete process.env.YETVAST_AUTH_ORIGIN;
    delete process.env.YETVAST_AUTH_CLIENT_SECRET;
    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_ID;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    clearApplicationDiscoveryCache();
    clearVmvAdminSessionDiscoveryCache();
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

    // 7. VMVAdmin canonical user coordinates exclusive session via Yet Vast Auth and routes to /vmv-admin
    const generated = await service.generateClientSecret(
      approved.applicationId,
      { yvUserId: asYvUserId("central-auth-admin"), isAuthAdmin: true },
    );
    process.env.YETVAST_AUTH_CLIENT_SECRET = generated.clientSecret;
    clearVmvAdminSessionDiscoveryCache();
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
      discoverVmvIdentity({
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
      discoverVmvIdentity({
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
      discoverVmvIdentity({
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

  it("authenticates as a Public Client (PKCE Only) for vmv-yetvast-com even when a stale YETVAST_AUTH_CLIENT_SECRET is set", async () => {
    const authOrigin = "https://auth-public-pkce.example.test";
    const { service, mockFetch } = makeRealTimeAuthorityHarness(authOrigin);
    const vmvOrigin = "https://vmv.yetvast.com";
    const devUser = asYvUserId("dev-registrant");
    const authAdmin = asYvUserId("central-auth-admin");

    const reg = await service.requestApplicationRegistration(
      {
        applicationId: "vmv-yetvast-com",
        applicationName: "vmv.yetvast.com",
        primaryUrl: vmvOrigin,
        allowedRedirectUris: [`${vmvOrigin}/api/auth/callback`],
        enabledProviders: ["google"],
        allowEphemeralGithub: false,
        requirePersistentIdentity: true,
      },
      devUser,
    );
    await service.verifyDomainOwnership(reg.applicationId, devUser);
    const approved = await service.approveApplication(reg.applicationId, authAdmin, "Approved");
    expect(approved.applicationId).toBe("vmv-yetvast-com");
    expect(approved.clientSecretHash).toBeUndefined();

    // Simulate production deployment having a stale YETVAST_AUTH_CLIENT_SECRET while
    // YetVastAuth has vmv-yetvast-com registered as Public Client (PKCE Only).
    process.env.YETVAST_AUTH_ORIGIN = authOrigin;
    process.env.NEXT_PUBLIC_APP_ORIGIN = vmvOrigin;
    process.env.YETVAST_AUTH_CLIENT_SECRET = "stale-secret-from-prior-app-do-not-send";
    process.env.YETVAST_VMV_ADMIN_USER_ID = "vmv_admin_user";

    const recordedCalls: Array<{ path: string; method: string; body?: Record<string, unknown> }> = [];
    const strictPublicClientFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const parsedBody =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined;
      recordedCalls.push({ path: url.pathname, method, body: parsedBody });

      if (url.pathname === "/api/applications/discover") {
        // Public PKCE clients MUST use GET origin discovery without client_secret
        expect(method).toBe("GET");
        expect(url.searchParams.get("origin")).toBe(vmvOrigin);
      }
      if (url.pathname === "/api/token") {
        // Public PKCE clients MUST NOT send client_secret (empty, placeholder, or stale)
        expect(parsedBody).toBeDefined();
        expect(parsedBody).not.toHaveProperty("client_secret");
        expect(typeof parsedBody?.code_verifier).toBe("string");
      }
      return mockFetch(input, init);
    };
    globalThis.fetch = strictPublicClientFetch;

    const signinRes = await signInGet(new NextRequest(`${vmvOrigin}/api/auth/signin`));
    expect(signinRes.status).toBe(302);
    const authorizeUrl = new URL(signinRes.headers.get("location")!);
    expect(authorizeUrl.origin).toBe(authOrigin);
    expect(authorizeUrl.pathname).toBe("/authorize");
    expect(authorizeUrl.searchParams.get("app_id")).toBe("vmv-yetvast-com");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(`${vmvOrigin}/api/auth/callback`);
    expect(authorizeUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorizeUrl.searchParams.get("provider")).toBe("google");

    const flowCookieRaw = getCookieHeaderValue(signinRes, OAUTH_COOKIE_NAME)!;
    const flowData = JSON.parse(flowCookieRaw) as {
      state: string;
      codeVerifier: string;
      applicationId: string;
      redirectUri: string;
      appOrigin: string;
    };
    expect(flowData.applicationId).toBe("vmv-yetvast-com");
    expect(flowData.redirectUri).toBe(`${vmvOrigin}/api/auth/callback`);
    expect(flowData.codeVerifier.length).toBeGreaterThanOrEqual(43);

    // Verify S256 challenge matches codeVerifier cryptographically (RFC 7636)
    const expectedChallenge = crypto
      .createHash("sha256")
      .update(flowData.codeVerifier, "utf8")
      .digest("base64url");
    expect(authorizeUrl.searchParams.get("code_challenge")).toBe(expectedChallenge);

    // 7a. Seeker/non-VMV-admin identity login succeeds as Public Client PKCE even with stale client secret
    const { rawCode } = await service.issueAuthorizationCode({
      applicationId: asApplicationId("vmv-yetvast-com"),
      redirectUri: `${vmvOrigin}/api/auth/callback`,
      appState: flowData.state,
      appCodeChallenge: expectedChallenge,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_public_pkce_user"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-sub-seeker-1"),
      displayName: "Public PKCE Seeker",
      email: "seeker@vmv.yetvast.com",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const callbackRes = await callbackGet(
      new NextRequest(
        `${vmvOrigin}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
          flowData.state,
        )}`,
        {
          headers: {
            cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flowCookieRaw)}`,
          },
        },
      ),
    );
    expect(callbackRes.status).toBe(307);
    expect(callbackRes.headers.get("location")).toBe(`${vmvOrigin}/`);

    const sessionCookie = getCookieHeaderValue(callbackRes, SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeTruthy();
    const session = verifySessionToken(sessionCookie!);
    expect(session?.yvUserId).toBe("seeker_public_pkce_user");
    expect(session?.role).toBe("SEEKER");

    expect(recordedCalls.some((c) => c.path === "/api/applications/discover" && c.method === "GET")).toBe(
      true,
    );
    expect(recordedCalls.some((c) => c.path === "/api/token" && c.method === "POST")).toBe(true);
  });

  it("rejects missing/mismatched PKCE verifiers, tampered redirect URIs, and invalid client configurations", async () => {
    const { service, mockFetch } = makeRealTimeAuthorityHarness();
    const consumerOrigin = "https://pkce-invalid.example.test";
    const approved = await registerApprovedApp(service, "PKCE Validation App", consumerOrigin);

    process.env.YETVAST_AUTH_ORIGIN = "https://auth.example.test";
    process.env.NEXT_PUBLIC_APP_ORIGIN = consumerOrigin;
    globalThis.fetch = mockFetch;

    // 1. Missing codeVerifier fails before hitting /api/token
    await expect(
      exchangeYetVastCode({
        code: "some-code",
        codeVerifier: "   ",
        appOrigin: consumerOrigin,
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({ code: "AUTHORIZATION_CODE_INVALID" });

    // 2. Callback cookie missing codeVerifier redirects with error and sets no session
    const missingVerifierRes = await callbackGet(
      new NextRequest(`${consumerOrigin}/api/auth/callback?code=abc&state=state-1`, {
        headers: {
          cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(
            JSON.stringify({
              state: "state-1",
              applicationId: approved.applicationId,
              appOrigin: consumerOrigin,
            }),
          )}`,
        },
      }),
    );
    expect(missingVerifierRes.status).toBe(307);
    expect(new URL(missingVerifierRes.headers.get("location")!).searchParams.get("auth_error")).toContain(
      "Missing PKCE verification state",
    );
    expect(getCookieHeaderValue(missingVerifierRes, SESSION_COOKIE_NAME)).toBeUndefined();

    // 3. Tampered redirectUri is rejected
    await expect(
      exchangeYetVastCode({
        code: "some-code",
        codeVerifier: "valid-verifier-value-with-sufficient-entropy-0001",
        redirectUri: "https://evil.example.test/api/auth/callback",
        appOrigin: consumerOrigin,
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({ code: "INVALID_REDIRECT_URI" });

    // 4. Mismatched PKCE codeVerifier is rejected by YetVastAuth /api/token
    const signinRes = await signInGet(new NextRequest(`${consumerOrigin}/api/auth/signin`));
    const authUrl = new URL(signinRes.headers.get("location")!);
    const { rawCode } = await service.issueAuthorizationCode({
      applicationId: approved.applicationId,
      redirectUri: `${consumerOrigin}/api/auth/callback`,
      appState: authUrl.searchParams.get("state")!,
      appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId("seeker_pkce_fail"),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-sub-pkce-fail"),
      displayName: "Seeker",
      email: "seeker@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });
    await expect(
      exchangeYetVastCode({
        code: rawCode,
        codeVerifier: "wrong-verifier-does-not-match-challenge-1234567890",
        appOrigin: consumerOrigin,
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({ code: "AUTHORIZATION_CODE_INVALID" });

    // 5. Missing origin configuration fails closed
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    delete process.env.APP_ORIGIN;
    expect(() => resolveAppOrigin(undefined)).toThrow(/Application origin is not configured/);

    // 6. Suspended client application fails closed
    await service.suspendApplication(approved.applicationId, asYvUserId("central-auth-admin"), "Suspended");
    clearApplicationDiscoveryCache();
    process.env.NEXT_PUBLIC_APP_ORIGIN = consumerOrigin;
    const suspendedRes = await signInGet(new NextRequest(`${consumerOrigin}/api/auth/signin`));
    expect(suspendedRes.status).toBe(403);
    const suspendedBody = (await suspendedRes.json()) as { code: string };
    expect(suspendedBody.code).toBe("APPLICATION_SUSPENDED");
  });
});
