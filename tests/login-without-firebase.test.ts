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
import {
  getVmvControlPlaneStore,
  isVmvControlPlanePersistenceConfigured,
  resetAllStoresForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";
import VmvAdminUnitsPage from "@/app/vmv-admin/page";
import type { VerifiedSessionUserWithClaims } from "@/lib/auth/session";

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
    getVmvFirebaseApp: vi.fn(() => {
      firebaseInitSpy();
      throw new Error("getVmvFirebaseApp must not be called during login");
    }),
    getVmvFirestore: vi.fn(() => {
      firebaseInitSpy();
      throw new Error("getVmvFirestore must not be called during login");
    }),
    getDefaultFirestore: vi.fn(() => {
      firebaseInitSpy();
      throw new Error("getDefaultFirestore must not be called during login");
    }),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  usePathname: vi.fn(() => "/vmv-admin"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

describe("VMV First-Login & Session Lifecycle Without Firebase Credentials (Production Mode)", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const AUTH_ORIGIN = "https://auth.example.test";
  const APP_ORIGIN = "https://vmv.example.test";
  const VMV_ADMIN_ID = "yv_admin_primary";

  let sharedKeyPair: ReturnType<typeof generateAssertionSigningKeyPair>;
  let sessions: SessionAndApplicationService;
  let appId: ReturnType<typeof asApplicationId>;

  beforeAll(() => {
    sharedKeyPair = generateAssertionSigningKeyPair({
      kid: "login-without-firebase-k1",
      alg: "EdDSA",
    });
  });

  async function runFullLogin(params: {
    yvUserId: string;
    email: string;
    displayName: string;
    returnTo?: string;
  }) {
    const signInUrl = params.returnTo
      ? `${APP_ORIGIN}/api/auth/signin?returnTo=${encodeURIComponent(params.returnTo)}`
      : `${APP_ORIGIN}/api/auth/signin`;
    const signInRes = await signInGet(new NextRequest(signInUrl));
    expect(signInRes.status).toBe(302);

    const authUrl = new URL(signInRes.headers.get("location")!);
    const setCookie = signInRes.headers.get("set-cookie") ?? "";
    const oauthMatch = setCookie.match(new RegExp(`${OAUTH_COOKIE_NAME}=([^;]+)`));
    expect(oauthMatch).toBeTruthy();
    const oauthCookieRaw = decodeURIComponent(oauthMatch![1]!);

    const { rawCode } = await sessions.issueAuthorizationCode({
      applicationId: appId,
      redirectUri: `${APP_ORIGIN}/api/auth/callback`,
      appState: authUrl.searchParams.get("state")!,
      appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
      authKind: "persistent",
      yvUserId: asYvUserId(params.yvUserId),
      provider: "google",
      providerSubjectId: asProviderSubjectId(`google-sub-${params.yvUserId}`),
      displayName: params.displayName,
      email: params.email,
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const callbackRes = await callbackGet(
      new NextRequest(
        `${APP_ORIGIN}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
          authUrl.searchParams.get("state")!
        )}`,
        {
          headers: {
            cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(oauthCookieRaw)}`,
          },
        }
      )
    );

    const sessionCookieHeader = callbackRes.headers.get("set-cookie") ?? "";
    const sessionMatch = sessionCookieHeader.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    const rawSessionToken = sessionMatch ? decodeURIComponent(sessionMatch[1]!) : null;
    return { callbackRes, rawSessionToken, sessionCookieHeader, oauthCookieRaw, authUrl };
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    firebaseInitSpy.mockClear();
    clearApplicationDiscoveryCache();
    mockCookieSession.user = null;

    process.env = {
      ...savedEnv,
      NODE_ENV: "production",
      SESSION_SECRET: "production-login-test-secret-at-least-32-chars",
      YETVAST_AUTH_ORIGIN: AUTH_ORIGIN,
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_VMV_ADMIN_USER_ID: VMV_ADMIN_ID,
    };
    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    delete process.env.YETVAST_AUTH_CLIENT_SECRET;

    const store = new NonProductionInMemoryAuthStore();
    sessions = new SessionAndApplicationService(store, {
      issuer: AUTH_ORIGIN,
      assertionSigningSecret: "0123456789abcdef0123456789abcdef",
      assertionSigningKey: sharedKeyPair,
      dnsResolver: async () => [["yetvast-verified"]],
    });

    const owner = asYvUserId(VMV_ADMIN_ID);
    await store.runInTransaction(async (tx) => {
      await tx.saveUser({
        yvUserId: owner,
        status: "active",
        displayName: "Primary Admin",
        primaryEmail: "admin@example.test",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Production", primaryUrl: APP_ORIGIN },
      owner
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, owner, "Approved");
    appId = approved.applicationId;

    globalThis.fetch = vi.fn(async (input, init) => {
      const url = new URL(String(input));
      if (url.origin !== AUTH_ORIGIN) {
        return new Response("Unexpected host", { status: 500 });
      }
      if (url.pathname === "/api/applications/discover") {
        const resolved = await sessions.resolveApplicationConfigurationWithDiagnostics({
          expectedOrigin: url.searchParams.get("origin") ?? "",
        });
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
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.pathname === "/api/token") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          app_id: string;
          code: string;
          redirect_uri: string;
          code_verifier?: string;
        };
        const exchanged = await sessions.exchangeAuthorizationCode({
          applicationId: asApplicationId(body.app_id),
          code: body.code,
          redirectUri: body.redirect_uri,
          ...(body.code_verifier ? { codeVerifier: body.code_verifier } : {}),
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
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("completes first-time and returning VMVAdmin login, logout, and re-login with zero Firebase credentials or initialization", async () => {
    expect(isVmvControlPlanePersistenceConfigured()).toBe(false);
    // Unit persistence itself MUST still fail closed in production without VMV Firebase credentials
    expect(() => getVmvControlPlaneStore()).toThrow(
      /Production VMV Firestore persistence is not configured/i
    );
    expect(firebaseInitSpy).not.toHaveBeenCalled();

    // 1. First-time login as VMVAdmin -> succeeds, sets secure cookie, redirects to /vmv-admin
    const first = await runFullLogin({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Primary Admin",
    });
    expect(first.callbackRes.status).toBe(307);
    expect(first.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/vmv-admin`);
    expect(first.sessionCookieHeader).toContain("HttpOnly");
    expect(first.sessionCookieHeader).toContain("Secure");
    expect(first.sessionCookieHeader.toLowerCase()).toContain("samesite=lax");
    expect(first.rawSessionToken).toBeTruthy();

    const parsedFirst = verifySessionToken(first.rawSessionToken!);
    expect(parsedFirst?.yvUserId).toBe(VMV_ADMIN_ID);
    expect(parsedFirst?.role).toBe("VMV_ADMIN");

    // 2. Session resolution succeeds without Firebase
    mockCookieSession.user = parsedFirst;
    const resolvedAdmin = await resolveServerAuthContext();
    expect(resolvedAdmin.context?.platformRole).toBe("VMV_ADMIN");
    expect(resolvedAdmin.context?.userId).toBe(VMV_ADMIN_ID);
    expect(firebaseInitSpy).not.toHaveBeenCalled();

    // 3. /vmv-admin renders cleanly with signed-in VMVAdmin and explicit persistence notice (no empty-state disguise, no auth redirect)
    const vmvHtml = renderToStaticMarkup(await VmvAdminUnitsPage());
    expect(vmvHtml).toContain("Unable to Load Units:");
    expect(vmvHtml).toContain("Production VMV Firestore persistence is not configured.");
    expect(vmvHtml).not.toContain("No matrimony units configured yet.");

    // 4. Logout clears cookies cleanly without Firebase error
    const signOutRes = await signOutPost(
      new NextRequest(`${APP_ORIGIN}/api/auth/signout`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(first.rawSessionToken!)}` },
      })
    );
    expect(signOutRes.status).toBe(307);
    expect(signOutRes.headers.get("location")).toBe(`${APP_ORIGIN}/`);
    expect(firebaseInitSpy).not.toHaveBeenCalled();

    // 5. Returning login works identically
    const returning = await runFullLogin({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Primary Admin",
    });
    expect(returning.callbackRes.status).toBe(307);
    expect(returning.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/vmv-admin`);
    expect(firebaseInitSpy).not.toHaveBeenCalled();
  });

  it("resolves first-time Seeker login cleanly without Firebase and never elevates to UNIT_ADMIN", async () => {
    const res = await runFullLogin({
      yvUserId: "yv_seeker_new_01",
      email: "seeker@example.test",
      displayName: "New Seeker",
    });
    expect(res.callbackRes.status).toBe(307);
    expect(res.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/`);
    const parsed = verifySessionToken(res.rawSessionToken!);
    expect(parsed?.role).toBe("SEEKER");

    mockCookieSession.user = parsed;
    const resolved = await resolveServerAuthContext();
    expect(resolved.context?.platformRole).toBe("SEEKER");
    expect(resolved.context?.assignedUnitIds).toEqual([]);
    expect(firebaseInitSpy).not.toHaveBeenCalled();
  });

  it("completes OAuth callback without touching VMV persistence, then resolves embedded UnitAdmin role independently", async () => {
    const vmvStore = new InMemoryVmvControlPlaneStore();
    await vmvStore.createUnitAtomic({
      unitId: "demo_one_unit2026Dec22100000",
      slug: "demo-1",
      name: "Demo One",
      displayName: "Demo One",
      unitAdmins: [
        {
          yvUserId: null,
          email: "unitadmin@example.test",
          displayName: "Unit Admin",
          status: "ACTIVE",
          assignedAt: "2026-12-22T10:00:00.000Z",
          assignedByYvUserId: VMV_ADMIN_ID,
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
      ],
      unitAdminEmails: ["unitadmin@example.test"],
      status: "ACTIVE",
      theme: {},
      features: {
        publicFeedEnabled: true,
        seekerOnboardingEnabled: true,
        addProfileEnabled: true,
        documentSubmissionsEnabled: true,
        githubStorageEnabled: true,
      },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        provisioningStatus: "READY",
      },
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      createdByYvUserId: VMV_ADMIN_ID,
      createdByUserId: VMV_ADMIN_ID,
    });
    setVmvControlPlaneStoreForTesting(vmvStore);
    const listSpy = vi.spyOn(vmvStore, "listAssignmentsForUser");
    expect(isVmvControlPlanePersistenceConfigured()).toBe(true);

    // OAuth callback must NOT query VMV persistence even when configured
    const res = await runFullLogin({
      yvUserId: "yv_unit_admin_01",
      email: "unitadmin@example.test",
      displayName: "Unit Admin",
    });
    expect(res.callbackRes.status).toBe(307);
    expect(res.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/`);
    expect(listSpy).not.toHaveBeenCalled();

    const parsed = verifySessionToken(res.rawSessionToken!);
    expect(parsed?.role).toBe("SEEKER");

    // Subsequent VMV app context resolution independently claims & resolves UnitAdmin role
    mockCookieSession.user = parsed;
    const activeCtx = await resolveServerAuthContext();
    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(activeCtx.context?.platformRole).toBe("UNIT_ADMIN");
    expect(activeCtx.context?.assignedUnitIds).toEqual(["demo_one_unit2026Dec22100000"]);

    // Verify embedded UnitAdmin record claimed the verified yvUserId inside the same unit doc
    const updatedUnit = await vmvStore.getUnitById("demo_one_unit2026Dec22100000");
    expect(updatedUnit?.unitAdmins[0]?.yvUserId).toBe("yv_unit_admin_01");
  });
});
