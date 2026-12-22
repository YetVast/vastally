import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asApplicationId, asProviderSubjectId, asYvUserId } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  clearApplicationDiscoveryCache,
  generateAssertionSigningKeyPair,
  SessionAndApplicationService,
} from "@yetvast/auth/server";
import { GET as signInGet } from "@/app/api/auth/signin/route";
import { GET as callbackGet } from "@/app/api/auth/callback/route";
import { POST as signOutPost } from "@/app/api/auth/signout/route";
import { GET as unitsGet } from "@/app/api/vmv-admin/units/route";
import VmvAdminLayout from "@/app/vmv-admin/layout";
import { resetAllStoresForTesting } from "@/lib/db";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type VerifiedSessionUserWithClaims,
} from "@/lib/auth/session";
import {
  clearActiveVmvAdminSessionIfMatches,
  clearVmvAdminSessionDiscoveryCache,
  hashVmvAdminSessionId,
  registerActiveVmvAdminSession,
  validateActiveVmvAdminSession,
  VMV_ADMIN_SESSION_EXPIRED,
  VMV_ADMIN_SESSION_REPLACED,
} from "@/lib/auth/vmv-admin-session";

(globalThis as unknown as { React: typeof React }).React = React;

const mockCookieSession: { user: VerifiedSessionUserWithClaims | null } = { user: null };
const firebaseInitSpy = vi.fn();

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockCookieSession.user),
  };
});

vi.mock("@/lib/db/firebase-registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/firebase-registry")>();
  return {
    ...actual,
    getDefaultFirestore: vi.fn(() => {
      firebaseInitSpy();
      throw new Error("VMV Firestore must NOT be initialized for VMV Admin session coordination");
    }),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  usePathname: vi.fn(() => "/vmv-admin"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

describe("Single Active VMV Admin Session via Central Yet Vast Auth (Zero VMV Firestore)", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const AUTH_ORIGIN = "https://auth.example.test";
  const APP_ORIGIN = "https://vmv.example.test";
  const CLIENT_SECRET = "vmv-exclusive-session-secret-32ch";
  const VMV_ADMIN_ID = "yv_single_admin";

  let sharedKeyPair: ReturnType<typeof generateAssertionSigningKeyPair>;
  let sessions: SessionAndApplicationService;
  let appId: ReturnType<typeof asApplicationId>;
  let exclusiveSlotStore: Map<
    string,
    { yvUserId: string; activeSessionIdHash: string; issuedAt: string; expiresAt: string }
  >;

  beforeAll(() => {
    sharedKeyPair = generateAssertionSigningKeyPair({ kid: "single-sess-k1", alg: "EdDSA" });
  });

  async function loginAdminViaOAuth() {
    const signInRes = await signInGet(new NextRequest(`${APP_ORIGIN}/api/auth/signin`));
    expect(signInRes.status).toBe(302);
    const authUrl = new URL(signInRes.headers.get("location")!);
    const oauthCookieRaw = decodeURIComponent(
      (signInRes.headers.get("set-cookie") ?? "").match(
        new RegExp(`${OAUTH_COOKIE_NAME}=([^;]+)`),
      )![1]!,
    );

    const { rawCode } = await sessions.issueAuthorizationCode({
      applicationId: appId,
      redirectUri: `${APP_ORIGIN}/api/auth/callback`,
      appState: authUrl.searchParams.get("state")!,
      appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId(VMV_ADMIN_ID),
      provider: "google",
      providerSubjectId: asProviderSubjectId("google-sub-admin"),
      displayName: "Single Admin",
      email: "admin@example.test",
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const cbRes = await callbackGet(
      new NextRequest(
        `${APP_ORIGIN}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
          authUrl.searchParams.get("state")!,
        )}`,
        {
          headers: { cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(oauthCookieRaw)}` },
        },
      ),
    );
    expect(cbRes.status).toBe(307);
    expect(cbRes.headers.get("location")).toBe(`${APP_ORIGIN}/vmv-admin`);

    const token = decodeURIComponent(
      (cbRes.headers.get("set-cookie") ?? "").match(
        new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`),
      )![1]!,
    );
    const parsed = verifySessionToken(token)!;
    return { token, parsed, cbRes };
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    firebaseInitSpy.mockClear();
    clearApplicationDiscoveryCache();
    clearVmvAdminSessionDiscoveryCache();
    mockCookieSession.user = null;
    exclusiveSlotStore = new Map();

    // Production mode with ZERO VMV Firebase env vars!
    process.env = {
      ...savedEnv,
      NODE_ENV: "production",
      SESSION_SECRET: "vmv-single-session-secret-32chars",
      YETVAST_AUTH_ORIGIN: AUTH_ORIGIN,
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: CLIENT_SECRET,
      YETVAST_VMV_ADMIN_USER_ID: VMV_ADMIN_ID,
    };
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    const authStore = new NonProductionInMemoryAuthStore();
    sessions = new SessionAndApplicationService(authStore, {
      issuer: AUTH_ORIGIN,
      assertionSigningSecret: "0123456789abcdef0123456789abcdef",
      assertionSigningKey: sharedKeyPair,
      dnsResolver: async () => [["yetvast-verified"]],
    });

    const owner = asYvUserId(VMV_ADMIN_ID);
    await authStore.runInTransaction(async (tx) => {
      await tx.saveUser({
        yvUserId: owner,
        status: "active",
        displayName: "Single Admin",
        primaryEmail: "admin@example.test",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Prod", primaryUrl: APP_ORIGIN },
      owner,
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, owner, "Approved");
    await sessions.registerApplication({ ...approved, clientSecret: CLIENT_SECRET });
    appId = approved.applicationId;

    // Shared central Yet Vast Auth endpoint mock (cross-instance authoritative store)
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = new URL(String(input));
      const method = (init?.method ?? "GET").toUpperCase();
      const body =
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

      if (url.pathname === "/api/applications/discover") {
        const resolved = await sessions.resolveApplicationConfigurationWithDiagnostics(
          method === "POST"
            ? { clientSecret: String(body.client_secret ?? "") }
            : { expectedOrigin: url.searchParams.get("origin") ?? "" },
        );
        return new Response(
          JSON.stringify({
            applicationId: resolved.application.applicationId,
            name: resolved.application.name,
            primaryOrigin: resolved.primaryOrigin,
            callbackUrl: resolved.callbackUrl,
            allowedRedirectUris: resolved.application.allowedRedirectUris,
            enabledProviders: resolved.application.enabledProviders,
            status: resolved.application.status,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.pathname === "/api/token") {
        const exchanged = await sessions.exchangeAuthorizationCode({
          applicationId: asApplicationId(String(body.app_id)),
          code: String(body.code),
          redirectUri: String(body.redirect_uri),
          ...(body.code_verifier ? { codeVerifier: String(body.code_verifier) } : {}),
        });
        return new Response(JSON.stringify({ assertion_token: exchanged.assertionToken }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/.well-known/jwks.json") {
        return new Response(JSON.stringify(sessions.getJwks()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/api/sessions/exclusive" && method === "POST") {
        if (body.client_secret !== CLIENT_SECRET) {
          return new Response(
            JSON.stringify({ error: "INVALID_CLIENT_CREDENTIALS", safeMessage: "Invalid application credentials." }),
            { status: 401, headers: { "Content-Type": "application/json" } },
          );
        }
        const key = `${body.app_id}::${body.slot_key}`;
        const action = String(body.action);
        const hash = String(body.session_id_hash);
        if (action === "register") {
          const prev = exclusiveSlotStore.get(key);
          const replacedPrevious = Boolean(prev && prev.activeSessionIdHash && prev.activeSessionIdHash !== hash);
          exclusiveSlotStore.set(key, {
            yvUserId: String(body.yv_user_id),
            activeSessionIdHash: hash,
            issuedAt: String(body.issued_at ?? new Date().toISOString()),
            expiresAt: String(body.expires_at),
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
        if (action === "validate") {
          const active = exclusiveSlotStore.get(key);
          if (!active || !active.activeSessionIdHash) {
            return new Response(JSON.stringify({ valid: false, reason: "session_revoked" }), { status: 200 });
          }
          if (Date.parse(active.expiresAt) <= Date.now()) {
            return new Response(JSON.stringify({ valid: false, reason: "session_expired" }), { status: 200 });
          }
          if (active.activeSessionIdHash !== hash) {
            return new Response(JSON.stringify({ valid: false, reason: "session_replaced" }), { status: 200 });
          }
          return new Response(JSON.stringify({ valid: true, expiresAt: active.expiresAt }), { status: 200 });
        }
        if (action === "clear") {
          const active = exclusiveSlotStore.get(key);
          if (!active || active.activeSessionIdHash !== hash) {
            return new Response(JSON.stringify({ ok: true, cleared: false }), { status: 200 });
          }
          exclusiveSlotStore.delete(key);
          return new Response(JSON.stringify({ ok: true, cleared: true }), { status: 200 });
        }
      }

      return new Response("Unexpected", { status: 404 });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("replaces session 1 with session 2 across instances, blocks stale logout, and never initializes VMV Firestore", async () => {
    // Login 1
    const s1 = await loginAdminViaOAuth();
    mockCookieSession.user = s1.parsed;
    expect((await resolveServerAuthContext()).context?.platformRole).toBe("VMV_ADMIN");
    expect(firebaseInitSpy).not.toHaveBeenCalled();

    // Only SHA-256 hash stored centrally — never raw session ID
    const stored = exclusiveSlotStore.get(`${appId}::admin_session`);
    expect(stored?.activeSessionIdHash).toBe(hashVmvAdminSessionId(s1.parsed.sessionId!));
    expect(stored?.activeSessionIdHash).not.toBe(s1.parsed.sessionId);

    // Login 2 (simulating another device/instance)
    const s2 = await loginAdminViaOAuth();

    // Session 1 is immediately rejected everywhere
    mockCookieSession.user = s1.parsed;
    const rejectedCtx = await resolveServerAuthContext();
    expect(rejectedCtx.context).toBeNull();
    expect(rejectedCtx.sessionRevoked).toBe(true);
    expect(rejectedCtx.revocationReason).toBe(VMV_ADMIN_SESSION_REPLACED);

    const apiRes = await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`));
    expect(apiRes.status).toBe(401);
    const apiJson = await apiRes.json();
    expect(apiJson.code).toBe("SESSION_REPLACED");

    const layoutHtml = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "secret") }),
    );
    expect(layoutHtml).toContain("another sign-in became active");
    expect(layoutHtml).not.toContain("secret");

    // Stale sign-out from session 1 must NOT invalidate session 2
    await signOutPost(
      new NextRequest(`${APP_ORIGIN}/api/auth/signout`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(s1.token)}` },
      }),
    );

    mockCookieSession.user = s2.parsed;
    const s2Ctx = await resolveServerAuthContext();
    expect(s2Ctx.context?.platformRole).toBe("VMV_ADMIN");
    expect(firebaseInitSpy).not.toHaveBeenCalled();
  });

  it("enforces session expiration and atomic concurrent session replacement", async () => {
    const expiredIso = new Date(Date.now() - 10_000).toISOString();
    await registerActiveVmvAdminSession({
      sessionId: "expired_sess_1",
      yvUserId: VMV_ADMIN_ID,
      issuedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: expiredIso,
      requestOrigin: APP_ORIGIN,
    });
    const expCheck = await validateActiveVmvAdminSession({
      yvUserId: VMV_ADMIN_ID,
      sessionId: "expired_sess_1",
      requestOrigin: APP_ORIGIN,
    });
    expect(expCheck).toEqual({ valid: false, reason: VMV_ADMIN_SESSION_EXPIRED });

    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const ids = Array.from({ length: 5 }, (_, i) => `race_sess_${i}`);
    await Promise.all(
      ids.map((id) =>
        registerActiveVmvAdminSession({
          sessionId: id,
          yvUserId: VMV_ADMIN_ID,
          issuedAt: new Date().toISOString(),
          expiresAt: futureIso,
          requestOrigin: APP_ORIGIN,
        }),
      ),
    );
    const checks = await Promise.all(
      ids.map((id) =>
        validateActiveVmvAdminSession({
          yvUserId: VMV_ADMIN_ID,
          sessionId: id,
          requestOrigin: APP_ORIGIN,
        }),
      ),
    );
    expect(checks.filter((c) => c.valid)).toHaveLength(1);
    expect(firebaseInitSpy).not.toHaveBeenCalled();
  });

  it("targets POST https://auth.yetvast.com/api/sessions/exclusive for register/validate/clear and distinguishes 404 from auth and server errors", async () => {
    const PROD_AUTH_ORIGIN = "https://auth.yetvast.com";
    const PROD_APP_ORIGIN = "https://vmv.yetvast.com";
    process.env.YETVAST_AUTH_ORIGIN = `${PROD_AUTH_ORIGIN}/`; // trailing slash normalized
    process.env.NEXT_PUBLIC_APP_ORIGIN = PROD_APP_ORIGIN;
    process.env.YETVAST_AUTH_CLIENT_SECRET = CLIENT_SECRET;
    process.env.VMV_FIREBASE_PROJECT_ID = "broken-vmv-project";
    process.env.VMV_FIREBASE_CLIENT_EMAIL = "sa@broken-vmv-project.iam.gserviceaccount.com";
    process.env.VMV_FIREBASE_PRIVATE_KEY = "INVALID_PEM_SHOULD_NOT_BE_READ";
    clearVmvAdminSessionDiscoveryCache();

    const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
    const expectedEndpoint = `${PROD_AUTH_ORIGIN}/api/sessions/exclusive`;

    let nextExclusiveResponse: () => Response = () =>
      new Response(
        JSON.stringify({
          ok: true,
          applicationId: "vmv-yetvast-com",
          slotKey: "admin_session",
          yvUserId: VMV_ADMIN_ID,
          issuedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          replacedPrevious: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const body =
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      calls.push({ url, method, body });

      if (url === `${PROD_AUTH_ORIGIN}/api/applications/discover`) {
        return new Response(
          JSON.stringify({
            applicationId: "vmv-yetvast-com",
            name: "VMV",
            primaryOrigin: PROD_APP_ORIGIN,
            callbackUrl: `${PROD_APP_ORIGIN}/api/auth/callback`,
            status: "APPROVED",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === expectedEndpoint) {
        return nextExclusiveResponse();
      }

      return new Response("Unexpected URL", { status: 500 });
    }) as typeof fetch;

    // 1–3. Register calls the exact production URL and succeeds without touching Firebase
    const regResult = await registerActiveVmvAdminSession({
      sessionId: "prod_sess_1",
      yvUserId: VMV_ADMIN_ID,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      requestOrigin: PROD_APP_ORIGIN,
    });
    expect(regResult.ok).toBe(true);
    expect(calls.at(-1)).toMatchObject({
      url: expectedEndpoint,
      method: "POST",
      body: { action: "register", app_id: "vmv-yetvast-com", slot_key: "admin_session" },
    });

    // 4. Validate calls the same exact production URL
    nextExclusiveResponse = () =>
      new Response(JSON.stringify({ valid: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const valResult = await validateActiveVmvAdminSession({
      yvUserId: VMV_ADMIN_ID,
      sessionId: "prod_sess_1",
      requestOrigin: PROD_APP_ORIGIN,
    });
    expect(valResult).toEqual({ valid: true });
    expect(calls.at(-1)).toMatchObject({
      url: expectedEndpoint,
      method: "POST",
      body: { action: "validate", app_id: "vmv-yetvast-com", slot_key: "admin_session" },
    });

    // 5. Clear calls the same exact production URL
    nextExclusiveResponse = () =>
      new Response(JSON.stringify({ ok: true, cleared: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const cleared = await clearActiveVmvAdminSessionIfMatches(
      "prod_sess_1",
      "user_sign_out",
      PROD_APP_ORIGIN,
    );
    expect(cleared).toBe(true);
    expect(calls.at(-1)).toMatchObject({
      url: expectedEndpoint,
      method: "POST",
      body: { action: "clear", app_id: "vmv-yetvast-com", slot_key: "admin_session" },
    });

    // 6. Genuine HTML 404 (matching Vercel static /404) identifies endpoint and never leaks secret/raw sessionId
    nextExclusiveResponse = () =>
      new Response("<!DOCTYPE html><html><body>404</body></html>", {
        status: 404,
        headers: { "Content-Type": "text/html; charset=utf-8", "X-Matched-Path": "/404" },
      });
    let err404: (Error & { status?: number; code?: string; endpoint?: string }) | undefined;
    try {
      await registerActiveVmvAdminSession({
        sessionId: "raw_secret_session_id_xyz",
        yvUserId: VMV_ADMIN_ID,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        requestOrigin: PROD_APP_ORIGIN,
      });
    } catch (e) {
      err404 = e as Error & { status?: number; code?: string; endpoint?: string };
    }
    expect(err404?.status).toBe(404);
    expect(err404?.code).toBe("EXCLUSIVE_SESSION_ENDPOINT_NOT_FOUND");
    expect(err404?.endpoint).toBe(expectedEndpoint);
    expect(err404?.message).toContain(`POST ${expectedEndpoint}`);
    expect(err404?.message).toContain("/api/sessions/exclusive");
    expect(err404?.message).not.toContain(CLIENT_SECRET);
    expect(err404?.message).not.toContain("raw_secret_session_id_xyz");

    // 7. Auth (401/403) and server (500/503) errors are NOT misreported as 404
    nextExclusiveResponse = () =>
      new Response(
        JSON.stringify({
          error: "INVALID_CLIENT_CREDENTIALS",
          message: "Invalid application credentials.",
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    await expect(
      registerActiveVmvAdminSession({
        sessionId: "prod_sess_401",
        yvUserId: VMV_ADMIN_ID,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        requestOrigin: PROD_APP_ORIGIN,
      }),
    ).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CLIENT_CREDENTIALS",
      endpoint: expectedEndpoint,
    });

    nextExclusiveResponse = () =>
      new Response(JSON.stringify({ error: "FORBIDDEN", message: "Application not approved." }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    await expect(
      registerActiveVmvAdminSession({
        sessionId: "prod_sess_403",
        yvUserId: VMV_ADMIN_ID,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        requestOrigin: PROD_APP_ORIGIN,
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      endpoint: expectedEndpoint,
    });

    nextExclusiveResponse = () =>
      new Response("Internal Server Error", {
        status: 500,
        headers: { "Content-Type": "text/plain" },
      });
    await expect(
      registerActiveVmvAdminSession({
        sessionId: "prod_sess_500",
        yvUserId: VMV_ADMIN_ID,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        requestOrigin: PROD_APP_ORIGIN,
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: "EXCLUSIVE_SESSION_SERVER_ERROR",
      endpoint: expectedEndpoint,
    });

    // 8. Firebase config/availability never affected any exclusive-session call
    expect(firebaseInitSpy).not.toHaveBeenCalled();
  });
});
