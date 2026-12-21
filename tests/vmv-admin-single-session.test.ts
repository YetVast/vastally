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
import {
  resetAllStoresForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import {
  FirestoreVmvControlPlaneStore,
  VMV_ADMIN_SESSION_DOC_ID,
  VMV_RUNTIME_STATE_COLLECTION,
} from "@/lib/db/firestore-vmv-store";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
  type VerifiedSessionUserWithClaims,
} from "@/lib/auth/session";
import {
  hashVmvAdminSessionId,
  registerActiveVmvAdminSession,
  VMV_ADMIN_SESSION_EXPIRED,
  VMV_ADMIN_SESSION_REPLACED,
} from "@/lib/auth/vmv-admin-session";

(globalThis as unknown as { React: typeof React }).React = React;

const mockCookieSession: { user: VerifiedSessionUserWithClaims | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockCookieSession.user),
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

function createSharedFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  let txChain: Promise<void> = Promise.resolve();
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

  const getCol = (name: string) => {
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  };

  const makeDocRef = (colName: string, id: string) => ({
    colName,
    id,
    async get() {
      const data = getCol(colName).get(id);
      return {
        id,
        exists: data !== undefined,
        data: () => (data !== undefined ? clone(data) : undefined),
      };
    },
  });

  const makeQuery = (
    colName: string,
    filters: Array<{ field: string; op: string; value: unknown }> = [],
    limitCount?: number
  ) => ({
    where(field: string, op: string, value: unknown) {
      return makeQuery(colName, [...filters, { field, op, value }], limitCount);
    },
    limit(n: number) {
      return makeQuery(colName, filters, n);
    },
    async get() {
      let docs = Array.from(getCol(colName).entries())
        .filter(([, data]) =>
          filters.every((f) =>
            f.op === "=="
              ? data[f.field] === f.value
              : f.op === "array-contains"
                ? Array.isArray(data[f.field]) && (data[f.field] as unknown[]).includes(f.value)
                : false
          )
        )
        .map(([id, data]) => ({
          id,
          exists: true,
          data: () => clone(data),
        }));
      if (typeof limitCount === "number") docs = docs.slice(0, limitCount);
      return { empty: docs.length === 0, docs };
    },
  });

  const db = {
    collection(name: string) {
      return {
        doc: (id: string) => makeDocRef(name, id),
        where: (field: string, op: string, value: unknown) =>
          makeQuery(name, [{ field, op, value }]),
        async get() {
          const docs = Array.from(getCol(name).entries()).map(([id, data]) => ({
            id,
            exists: true,
            data: () => clone(data),
          }));
          return { empty: docs.length === 0, docs };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      let result!: T;
      let errOut: unknown;
      let hasErr = false;
      const run = txChain.then(async () => {
        const ops: Array<() => void> = [];
        const tx = {
          async get(target: ReturnType<typeof makeDocRef>) {
            return target.get();
          },
          create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            ops.push(() => {
              const col = getCol(ref.colName);
              if (col.has(ref.id)) throw new Error(`Already exists: ${ref.colName}/${ref.id}`);
              col.set(ref.id, clone(data));
            });
          },
          set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            ops.push(() => {
              getCol(ref.colName).set(ref.id, clone(data));
            });
          },
          update(ref: ReturnType<typeof makeDocRef>, partial: Record<string, unknown>) {
            ops.push(() => {
              const col = getCol(ref.colName);
              col.set(ref.id, clone({ ...(col.get(ref.id) || {}), ...partial }));
            });
          },
          delete(ref: ReturnType<typeof makeDocRef>) {
            ops.push(() => {
              getCol(ref.colName).delete(ref.id);
            });
          },
        };
        try {
          result = await fn(tx);
          for (const op of ops) op();
        } catch (err) {
          hasErr = true;
          errOut = err;
        }
      });
      txChain = run;
      await run;
      if (hasErr) throw errOut;
      return result;
    },
  };

  return { db: db as unknown as FirebaseFirestore.Firestore, collections };
}

describe("Single Active VMV Admin Session Enforcement", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const AUTH_ORIGIN = "https://auth.example.test";
  const APP_ORIGIN = "https://vmv.example.test";
  const VMV_ADMIN_ID = "yv_exclusive_admin";

  let sharedKeyPair: ReturnType<typeof generateAssertionSigningKeyPair>;
  let sessions: SessionAndApplicationService;
  let appId: ReturnType<typeof asApplicationId>;
  let fakeFs: ReturnType<typeof createSharedFakeFirestore>;
  let instanceA: FirestoreVmvControlPlaneStore;
  let instanceB: FirestoreVmvControlPlaneStore;

  beforeAll(() => {
    sharedKeyPair = generateAssertionSigningKeyPair({
      kid: "single-session-k1",
      alg: "EdDSA",
    });
  });

  async function loginViaCallback(params: {
    yvUserId: string;
    email: string;
    displayName: string;
    storeInstance?: FirestoreVmvControlPlaneStore;
  }) {
    if (params.storeInstance) {
      setVmvControlPlaneStoreForTesting(params.storeInstance);
    }
    const signInRes = await signInGet(new NextRequest(`${APP_ORIGIN}/api/auth/signin`));
    const authUrl = new URL(signInRes.headers.get("location")!);
    const oauthMatch = (signInRes.headers.get("set-cookie") ?? "").match(
      new RegExp(`${OAUTH_COOKIE_NAME}=([^;]+)`)
    );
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
        { headers: { cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(oauthCookieRaw)}` } }
      )
    );
    expect(callbackRes.status).toBe(307);
    const sessionMatch = (callbackRes.headers.get("set-cookie") ?? "").match(
      new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`)
    );
    const rawToken = decodeURIComponent(sessionMatch![1]!);
    const payload = verifySessionToken(rawToken)!;
    return { rawToken, payload };
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    clearApplicationDiscoveryCache();
    mockCookieSession.user = null;

    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "single-admin-session-secret-32chars!",
      YETVAST_AUTH_ORIGIN: AUTH_ORIGIN,
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_VMV_ADMIN_USER_ID: VMV_ADMIN_ID,
    };

    fakeFs = createSharedFakeFirestore();
    instanceA = new FirestoreVmvControlPlaneStore(fakeFs.db);
    instanceB = new FirestoreVmvControlPlaneStore(fakeFs.db);
    setVmvControlPlaneStoreForTesting(instanceA);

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
        displayName: "Exclusive Admin",
        primaryEmail: "admin@example.test",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Test", primaryUrl: APP_ORIGIN },
      owner
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, owner, "Approved");
    appId = approved.applicationId;

    globalThis.fetch = vi.fn(async (input, init) => {
      const url = new URL(String(input));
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

  it("accepts the first session, stores only its SHA-256 hash in vmv_runtime_state/admin_session, and rejects it immediately after a second login", async () => {
    const first = await loginViaCallback({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Exclusive Admin",
      storeInstance: instanceA,
    });

    // Verify storage holds ONLY the hash, never raw sessionId or token, and never touches vmv_units
    const stateDoc = fakeFs.collections
      .get(VMV_RUNTIME_STATE_COLLECTION)
      ?.get(VMV_ADMIN_SESSION_DOC_ID);
    expect(stateDoc).toBeDefined();
    expect(stateDoc?.activeSessionIdHash).toBe(hashVmvAdminSessionId(first.payload.sessionId!));
    expect(JSON.stringify(stateDoc)).not.toContain(first.payload.sessionId!);
    expect(JSON.stringify(stateDoc)).not.toContain(first.rawToken);
    expect(fakeFs.collections.get("vmv_units")?.size ?? 0).toBe(0);

    // First session works across Instance A and Instance B
    mockCookieSession.user = first.payload;
    setVmvControlPlaneStoreForTesting(instanceA);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(200);
    setVmvControlPlaneStoreForTesting(instanceB);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(200);

    // Second sign-in happens on Instance B
    const second = await loginViaCallback({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Exclusive Admin",
      storeInstance: instanceB,
    });
    expect(second.payload.sessionId).not.toBe(first.payload.sessionId);

    // First session is IMMEDIATELY invalidated on BOTH Instance A and Instance B
    mockCookieSession.user = first.payload;
    setVmvControlPlaneStoreForTesting(instanceA);
    const staleResA = await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`));
    expect(staleResA.status).toBe(401);
    const staleJsonA = await staleResA.json();
    expect(staleJsonA.code).toBe("SESSION_REPLACED");
    expect(staleJsonA.sessionRevoked).toBe(true);
    expect(JSON.stringify(staleJsonA)).not.toContain(first.payload.sessionId!);
    expect(JSON.stringify(staleJsonA)).not.toContain(second.payload.sessionId!);

    const replacedLayoutHtml = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "Secret") })
    );
    expect(replacedLayoutHtml).toContain("Session Replaced");
    expect(replacedLayoutHtml).toContain("/api/auth/signin");
    expect(replacedLayoutHtml).not.toContain("Secret");
    expect(replacedLayoutHtml).not.toContain(first.payload.sessionId!);

    setVmvControlPlaneStoreForTesting(instanceB);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(401);

    // Second session remains valid on BOTH Instance A and Instance B
    mockCookieSession.user = second.payload;
    setVmvControlPlaneStoreForTesting(instanceA);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(200);
    setVmvControlPlaneStoreForTesting(instanceB);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(200);
  });

  it("ensures concurrent sign-ins leave strictly one active session", async () => {
    const [login1, login2] = await Promise.all([
      loginViaCallback({
        yvUserId: VMV_ADMIN_ID,
        email: "admin@example.test",
        displayName: "Exclusive Admin",
      }),
      loginViaCallback({
        yvUserId: VMV_ADMIN_ID,
        email: "admin@example.test",
        displayName: "Exclusive Admin",
      }),
    ]);

    mockCookieSession.user = login1.payload;
    const r1 = await resolveServerAuthContext();
    mockCookieSession.user = login2.payload;
    const r2 = await resolveServerAuthContext();

    const validCount = [Boolean(r1.context), Boolean(r2.context)].filter(Boolean).length;
    expect(validCount).toBe(1);
    const revoked = r1.context ? r2 : r1;
    expect(revoked.sessionRevoked).toBe(true);
    expect(revoked.revocationReason).toBe(VMV_ADMIN_SESSION_REPLACED);
  });

  it("invalidates active session on logout, while stale-tab logout does not kill the newer active session", async () => {
    const first = await loginViaCallback({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Exclusive Admin",
      storeInstance: instanceA,
    });
    const second = await loginViaCallback({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Exclusive Admin",
      storeInstance: instanceB,
    });

    // Stale tab logs out on Instance A -> MUST NOT invalidate second session on Instance B
    setVmvControlPlaneStoreForTesting(instanceA);
    await signOutPost(
      new NextRequest(`${APP_ORIGIN}/api/auth/signout`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(first.rawToken)}` },
      })
    );
    mockCookieSession.user = second.payload;
    setVmvControlPlaneStoreForTesting(instanceB);
    expect((await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(200);

    // Active tab logs out on Instance B -> MUST immediately invalidate second session on BOTH instances
    await signOutPost(
      new NextRequest(`${APP_ORIGIN}/api/auth/signout`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(second.rawToken)}` },
      })
    );

    setVmvControlPlaneStoreForTesting(instanceA);
    const afterLogoutA = await resolveServerAuthContext();
    expect(afterLogoutA.context).toBeNull();
    expect(afterLogoutA.sessionRevoked).toBe(true);
    expect(fakeFs.collections.get(VMV_RUNTIME_STATE_COLLECTION)?.get(VMV_ADMIN_SESSION_DOC_ID)).toBeUndefined();
  });

  it("rejects expired VMV Admin sessions even if the active hash still matches", async () => {
    const expiredSessionId = "sess_expired_admin_01";
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    await registerActiveVmvAdminSession({
      sessionId: expiredSessionId,
      yvUserId: VMV_ADMIN_ID,
      issuedAt: new Date(Date.now() - 3_600_000).toISOString(),
      expiresAt: pastIso,
    });

    mockCookieSession.user = {
      yvUserId: VMV_ADMIN_ID,
      role: "VMV_ADMIN",
      displayName: "Exclusive Admin",
      email: "admin@example.test",
      provider: "google",
      authenticatedAt: new Date(Date.now() - 3_600_000).toISOString(),
      sessionId: expiredSessionId,
      iat: Math.floor(Date.now() / 1000) - 3600,
      exp: Math.floor(Date.now() / 1000) + 3600,
    };

    const resolved = await resolveServerAuthContext();
    expect(resolved.context).toBeNull();
    expect(resolved.sessionRevoked).toBe(true);
    expect(resolved.revocationReason).toBe(VMV_ADMIN_SESSION_EXPIRED);

    const apiRes = await unitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`));
    expect(apiRes.status).toBe(401);
    expect((await apiRes.json()).code).toBe("SESSION_EXPIRED");
  });

  it("allows concurrent sessions for non-VMV-Admin users without affecting VMV Admin", async () => {
    const admin = await loginViaCallback({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Exclusive Admin",
    });

    const seeker1 = verifySessionToken(
      signSessionToken({
        yvUserId: "yv_seeker_concurrent",
        role: "SEEKER",
        displayName: "Seeker",
        email: "seeker@example.test",
        provider: "google",
        authenticatedAt: new Date().toISOString(),
        sessionId: "sess_seeker_tab_1",
      })
    )!;
    const seeker2 = verifySessionToken(
      signSessionToken({
        yvUserId: "yv_seeker_concurrent",
        role: "SEEKER",
        displayName: "Seeker",
        email: "seeker@example.test",
        provider: "google",
        authenticatedAt: new Date().toISOString(),
        sessionId: "sess_seeker_tab_2",
      })
    )!;

    mockCookieSession.user = seeker1;
    expect((await resolveServerAuthContext()).context?.platformRole).toBe("SEEKER");
    mockCookieSession.user = seeker2;
    expect((await resolveServerAuthContext()).context?.platformRole).toBe("SEEKER");

    // Admin session stays completely intact
    mockCookieSession.user = admin.payload;
    expect((await resolveServerAuthContext()).context?.platformRole).toBe("VMV_ADMIN");
  });
});
