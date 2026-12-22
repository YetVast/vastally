import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asApplicationId, asProviderSubjectId, asYvUserId } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  clearApplicationDiscoveryCache,
  generateAssertionSigningKeyPair,
  SessionAndApplicationService,
} from "@yetvast/auth/server";
import {
  resetAllStoresForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { FirestoreVmvControlPlaneStore } from "@/lib/db/firestore-vmv-store";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
  type VerifiedSessionUserWithClaims,
} from "@/lib/auth/session";
import { clearVmvAdminSessionDiscoveryCache } from "@/lib/auth/vmv-admin-session";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import { evaluateSessionValidity, revokeSessionById } from "@/lib/auth/revocation";
import { resolveUnitAdminApi, resolveUnitSeekerApi } from "@/lib/api/unit-auth";
import { GET as signInGet } from "@/app/api/auth/signin/route";
import { GET as callbackGet } from "@/app/api/auth/callback/route";
import { POST as signOutPost } from "@/app/api/auth/signout/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import type { UnitRecord } from "@/types/vmv";

const mockCookieSession: { user: VerifiedSessionUserWithClaims | null } = { user: null };
const mockFirebaseInitSpies = {
  initializeApp: vi.fn(),
  getFirestore: vi.fn(),
  getVmvControlPlaneApp: vi.fn(),
  getVmvFirestore: vi.fn(),
  getDefaultFirestore: vi.fn(),
};

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockCookieSession.user),
  };
});

vi.mock("firebase-admin/app", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase-admin/app")>();
  return {
    ...actual,
    initializeApp: (...args: unknown[]) => {
      mockFirebaseInitSpies.initializeApp(...args);
      return (actual.initializeApp as (...a: unknown[]) => unknown)(...args);
    },
  };
});

vi.mock("firebase-admin/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase-admin/firestore")>();
  return {
    ...actual,
    getFirestore: (...args: unknown[]) => {
      mockFirebaseInitSpies.getFirestore(...args);
      return (actual.getFirestore as (...a: unknown[]) => unknown)(...args);
    },
  };
});

vi.mock("@/lib/db/firebase-registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/firebase-registry")>();
  return {
    ...actual,
    getVmvControlPlaneApp: vi.fn(() => {
      mockFirebaseInitSpies.getVmvControlPlaneApp();
      return actual.getVmvControlPlaneApp();
    }),
    getVmvFirestore: vi.fn(() => {
      mockFirebaseInitSpies.getVmvFirestore();
      return actual.getVmvFirestore();
    }),
    getDefaultFirestore: vi.fn(() => {
      mockFirebaseInitSpies.getDefaultFirestore();
      return actual.getDefaultFirestore();
    }),
  };
});

function createGrpcNotFoundError(): Error & {
  code: number;
  details: string;
  metadata: Record<string, unknown>;
} {
  const err = new Error("5 NOT_FOUND: ") as Error & {
    code: number;
    details: string;
    metadata: Record<string, unknown>;
  };
  err.code = 5;
  err.details = "";
  err.metadata = {};
  return err;
}

function createNotFoundFirestore(): {
  db: FirebaseFirestore.Firestore;
  calls: Array<{ collection: string; op: string; field?: string }>;
} {
  const calls: Array<{ collection: string; op: string; field?: string }> = [];
  const makeQuery = (col: string, field?: string) => ({
    where(nextField: string) {
      return makeQuery(col, nextField);
    },
    limit() {
      return makeQuery(col, field);
    },
    async get() {
      calls.push({ collection: col, op: "query.get", field });
      throw createGrpcNotFoundError();
    },
  });

  const db = {
    collection(col: string) {
      return {
        where(field: string) {
          return makeQuery(col, field);
        },
        doc(id: string) {
          return {
            async get() {
              calls.push({ collection: col, op: `doc(${id}).get` });
              throw createGrpcNotFoundError();
            },
          };
        },
        async get() {
          calls.push({ collection: col, op: "collection.get" });
          throw createGrpcNotFoundError();
        },
      };
    },
    async runTransaction() {
      calls.push({ collection: "(tx)", op: "runTransaction" });
      throw createGrpcNotFoundError();
    },
  };

  return { db: db as unknown as FirebaseFirestore.Firestore, calls };
}

function createInMemoryFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  const accessedCollections = new Set<string>();
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

  const getCol = (name: string) => {
    accessedCollections.add(name);
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  };

  type Filter = { field: string; op: string; value: unknown };
  const matches = (data: Record<string, unknown>, f: Filter) => {
    const v = data[f.field];
    if (f.op === "==") return v === f.value;
    if (f.op === "array-contains") return Array.isArray(v) && v.includes(f.value);
    return false;
  };

  const makeQuery = (name: string, filters: Filter[] = [], limitCount?: number) => ({
    where(field: string, op: string, value: unknown) {
      return makeQuery(name, [...filters, { field, op, value }], limitCount);
    },
    limit(n: number) {
      return makeQuery(name, filters, n);
    },
    async get() {
      let docs = Array.from(getCol(name).entries())
        .filter(([, data]) => filters.every((f) => matches(data, f)))
        .map(([id, data]) => ({ id, exists: true, data: () => clone(data) }));
      if (typeof limitCount === "number") docs = docs.slice(0, limitCount);
      return { empty: docs.length === 0, docs };
    },
  });

  const makeDoc = (name: string, id: string) => ({
    colName: name,
    id,
    async get() {
      const data = getCol(name).get(id);
      return { id, exists: data !== undefined, data: () => (data ? clone(data) : undefined) };
    },
  });

  let txChain = Promise.resolve();
  const db = {
    collection(name: string) {
      accessedCollections.add(name);
      return {
        doc: (id: string) => makeDoc(name, id),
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
      let out!: T;
      let errOut: unknown;
      let failed = false;
      const run = txChain.then(async () => {
        const ops: Array<() => void> = [];
        const tx = {
          async get(target: { get: () => Promise<unknown> }) {
            return target.get();
          },
          create(ref: { colName: string; id: string }, data: Record<string, unknown>) {
            ops.push(() => {
              const col = getCol(ref.colName);
              if (col.has(ref.id)) {
                throw new Error(`Document already exists: ${ref.colName}/${ref.id}`);
              }
              col.set(ref.id, clone(data));
            });
          },
          set(ref: { colName: string; id: string }, data: Record<string, unknown>) {
            ops.push(() => getCol(ref.colName).set(ref.id, clone(data)));
          },
          update(ref: { colName: string; id: string }, partial: Record<string, unknown>) {
            ops.push(() => {
              const col = getCol(ref.colName);
              col.set(ref.id, clone({ ...(col.get(ref.id) ?? {}), ...partial }));
            });
          },
        };
        try {
          out = await fn(tx);
          for (const op of ops) op();
        } catch (err) {
          failed = true;
          errOut = err;
        }
      });
      txChain = run;
      await run;
      if (failed) throw errOut;
      return out;
    },
  };

  return {
    db: db as unknown as FirebaseFirestore.Firestore,
    accessedCollections,
  };
}

describe("VMV Auth & Firebase Strict Separation Regression Suite", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const AUTH_ORIGIN = "https://auth.example.test";
  const APP_ORIGIN = "https://vmv.example.test";
  const CLIENT_SECRET = "isolation-regression-secret-32ch";
  const VMV_ADMIN_ID = "yv_iso_admin";

  let sharedKeyPair: ReturnType<typeof generateAssertionSigningKeyPair>;
  let sessions: SessionAndApplicationService;
  let appId: ReturnType<typeof asApplicationId>;
  let exclusiveSlotStore: Map<
    string,
    { yvUserId: string; activeSessionIdHash: string; issuedAt: string; expiresAt: string }
  >;

  beforeAll(() => {
    sharedKeyPair = generateAssertionSigningKeyPair({ kid: "iso-reg-k1", alg: "EdDSA" });
  });

  function clearFirebaseSpies() {
    mockFirebaseInitSpies.initializeApp.mockClear();
    mockFirebaseInitSpies.getFirestore.mockClear();
    mockFirebaseInitSpies.getVmvControlPlaneApp.mockClear();
    mockFirebaseInitSpies.getVmvFirestore.mockClear();
    mockFirebaseInitSpies.getDefaultFirestore.mockClear();
  }

  function expectZeroFirebaseInitialization() {
    expect(mockFirebaseInitSpies.initializeApp).not.toHaveBeenCalled();
    expect(mockFirebaseInitSpies.getFirestore).not.toHaveBeenCalled();
    expect(mockFirebaseInitSpies.getVmvControlPlaneApp).not.toHaveBeenCalled();
    expect(mockFirebaseInitSpies.getVmvFirestore).not.toHaveBeenCalled();
    expect(mockFirebaseInitSpies.getDefaultFirestore).not.toHaveBeenCalled();
  }

  function deleteAllFirebaseEnvVars() {
    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.VMV_FIREBASE_DATABASE_ID;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_DATABASE_ID;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  }

  async function runOAuthFlow(params: {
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
      yvUserId: asYvUserId(params.yvUserId),
      provider: "google",
      providerSubjectId: asProviderSubjectId(`google-${params.yvUserId}`),
      displayName: params.displayName,
      email: params.email,
      emailVerified: true,
      authenticatedAt: new Date().toISOString(),
    });

    const callbackRes = await callbackGet(
      new NextRequest(
        `${APP_ORIGIN}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
          authUrl.searchParams.get("state")!,
        )}`,
        {
          headers: { cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(oauthCookieRaw)}` },
        },
      ),
    );

    const setCookie = callbackRes.headers.get("set-cookie") ?? "";
    const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    const rawSessionToken = match ? decodeURIComponent(match[1]!) : null;
    return { callbackRes, rawSessionToken, setCookie };
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    clearFirebaseSpies();
    clearApplicationDiscoveryCache();
    clearVmvAdminSessionDiscoveryCache();
    mockCookieSession.user = null;
    exclusiveSlotStore = new Map();

    process.env = {
      ...savedEnv,
      NODE_ENV: "production",
      SESSION_SECRET: "isolation-test-session-secret-32chars!",
      YETVAST_AUTH_ORIGIN: AUTH_ORIGIN,
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: CLIENT_SECRET,
      YETVAST_VMV_ADMIN_USER_ID: VMV_ADMIN_ID,
    };
    deleteAllFirebaseEnvVars();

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
        displayName: "Isolation Admin",
        primaryEmail: "admin@example.test",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Isolation Test", primaryUrl: APP_ORIGIN },
      owner,
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, owner, "Approved");
    await sessions.registerApplication({ ...approved, clientSecret: CLIENT_SECRET });
    appId = approved.applicationId;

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
        const key = `${body.app_id}::${body.slot_key}`;
        const hash = String(body.session_id_hash);
        if (body.action === "register") {
          const prev = exclusiveSlotStore.get(key);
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
              replacedPrevious: Boolean(prev && prev.activeSessionIdHash !== hash),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (body.action === "validate") {
          const active = exclusiveSlotStore.get(key);
          if (!active) {
            return new Response(JSON.stringify({ valid: false, reason: "session_revoked" }), { status: 200 });
          }
          if (active.activeSessionIdHash !== hash) {
            return new Response(JSON.stringify({ valid: false, reason: "session_replaced" }), { status: 200 });
          }
          return new Response(JSON.stringify({ valid: true, expiresAt: active.expiresAt }), { status: 200 });
        }
        if (body.action === "clear") {
          const active = exclusiveSlotStore.get(key);
          if (!active || active.activeSessionIdHash !== hash) {
            return new Response(JSON.stringify({ ok: true, cleared: false }), { status: 200 });
          }
          exclusiveSlotStore.delete(key);
          return new Response(JSON.stringify({ ok: true, cleared: true }), { status: 200 });
        }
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

  it("never initializes Firebase when importing auth modules or completing login/logout/re-login without VMV Firebase env vars", async () => {
    const firebaseApp = await import("firebase-admin/app");
    await import("@/lib/auth/oauth");
    await import("@/lib/auth/session");
    await import("@/lib/auth/vmv-admin-session");
    await import("@/lib/auth/rbac");
    await import("@/lib/auth/revocation");
    await import("@/lib/auth/context");

    expect(firebaseApp.getApps()).toHaveLength(0);
    expectZeroFirebaseInitialization();

    // First-time login -> OAuth start, token exchange, identity validation, session cookie creation
    const first = await runOAuthFlow({
      yvUserId: "yv_new_seeker",
      email: "new@example.test",
      displayName: "New Seeker",
    });
    expect(first.callbackRes.status).toBe(307);
    expect(first.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/`);
    expect(first.rawSessionToken).toBeTruthy();
    const parsedFirst = verifySessionToken(first.rawSessionToken!);
    expect(parsedFirst?.role).toBe("SEEKER");
    expectZeroFirebaseInitialization();

    // Session validation
    mockCookieSession.user = parsedFirst;
    const validated = await resolveServerAuthContext();
    expect(validated.context?.userId).toBe("yv_new_seeker");
    expect(validated.context?.platformRole).toBe("SEEKER");
    expectZeroFirebaseInitialization();

    // Logout
    const outRes = await signOutPost(
      new NextRequest(`${APP_ORIGIN}/api/auth/signout`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(first.rawSessionToken!)}` },
      }),
    );
    expect(outRes.status).toBe(307);
    expectZeroFirebaseInitialization();

    // Returning login
    const returning = await runOAuthFlow({
      yvUserId: "yv_new_seeker",
      email: "new@example.test",
      displayName: "New Seeker",
    });
    expect(returning.callbackRes.status).toBe(307);
    expect(returning.rawSessionToken).toBeTruthy();
    expectZeroFirebaseInitialization();

    // Firebase initialization occurs ONLY when an actual DB operation is invoked
    const { getVmvControlPlaneStore } = await import("@/lib/db");
    expect(() => getVmvControlPlaneStore()).toThrow(/Production Firestore persistence is not configured/);
    expectZeroFirebaseInitialization();

    const { getVmvControlPlaneApp, getVmvFirestore } = await import("@/lib/db/firebase-registry");
    expect(() => getVmvFirestore()).toThrow(/VMV Firebase persistence is not configured/);
    expect(mockFirebaseInitSpies.getVmvFirestore).toHaveBeenCalledTimes(1);

    // Calling getVmvControlPlaneApp() with VMV_FIREBASE_* set lazily invokes initializeApp()
    process.env.VMV_FIREBASE_PROJECT_ID = "lazy-check-project";
    process.env.VMV_FIREBASE_CLIENT_EMAIL = "sa@lazy-check-project.iam.gserviceaccount.com";
    process.env.VMV_FIREBASE_PRIVATE_KEY = "not-a-real-pem-key";
    expect(() => getVmvControlPlaneApp()).toThrow();
    expect(mockFirebaseInitSpies.getVmvControlPlaneApp).toHaveBeenCalledTimes(1);
    expect(mockFirebaseInitSpies.initializeApp).toHaveBeenCalledTimes(0); // cert() fails before initializeApp when PEM is invalid
  });

  it("REGRESSION: reproduces and eliminates `5 NOT_FOUND` from `vmv_units` query during OAuth callback without modifying Yet Vast Auth", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Simulate VMV Firebase env vars configured in production while Firestore DB returns gRPC 5 NOT_FOUND
    // (exact failure mode from `FirestoreVmvControlPlaneStore.listAssignmentsForUser()` querying `vmv_units`).
    const { db, calls } = createNotFoundFirestore();
    const brokenStore = new FirestoreVmvControlPlaneStore(db);
    setVmvControlPlaneStoreForTesting(brokenStore);

    // Direct call reproduces the exact gRPC 5 NOT_FOUND error on `vmv_units`
    await expect(
      brokenStore.listAssignmentsForUser(VMV_ADMIN_ID, "admin@example.test"),
    ).rejects.toMatchObject({
      message: "5 NOT_FOUND: ",
      code: 5,
      details: "",
    });
    expect(calls.some((c) => c.collection === "vmv_units" && c.op === "query.get")).toBe(true);

    // Yet Vast Auth login for VMV Admin MUST succeed cleanly despite Firestore 5 NOT_FOUND
    const adminLogin = await runOAuthFlow({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Isolation Admin",
    });
    expect(adminLogin.callbackRes.status).toBe(307);
    expect(adminLogin.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/vmv-admin`);
    expect(adminLogin.rawSessionToken).toBeTruthy();

    // Must NOT misreport Firestore 5 NOT_FOUND as "Token exchange failed:"
    const tokenExchangeErrorLogged = errorSpy.mock.calls.some((args) =>
      String(args[0]).includes("Token exchange failed"),
    );
    expect(tokenExchangeErrorLogged).toBe(false);
    expect(
      warnSpy.mock.calls.some((args) => args.join(" ").includes("[code=5] 5 NOT_FOUND:")),
    ).toBe(true);

    // Established VMV Admin session stays valid (and single-session enforcement via Yet Vast Auth stays active)
    const adminParsed = verifySessionToken(adminLogin.rawSessionToken!)!;
    mockCookieSession.user = adminParsed;
    const adminCtx = await resolveServerAuthContext();
    expect(adminCtx.context?.platformRole).toBe("VMV_ADMIN");
    expect(adminCtx.sessionRevoked).toBe(false);

    // Second VMV Admin login replaces session 1 via central Yet Vast Auth despite Firestore 5 NOT_FOUND
    const adminLogin2 = await runOAuthFlow({
      yvUserId: VMV_ADMIN_ID,
      email: "admin@example.test",
      displayName: "Isolation Admin",
    });
    expect(adminLogin2.callbackRes.status).toBe(307);
    mockCookieSession.user = adminParsed;
    const replacedCtx = await resolveServerAuthContext();
    expect(replacedCtx.context).toBeNull();
    expect(replacedCtx.sessionRevoked).toBe(true);
    expect(replacedCtx.revocationReason).toBe("session_replaced");

    // Non-admin login succeeds as least-privilege SEEKER (never grants UNIT_ADMIN on DB failure)
    const seekerLogin = await runOAuthFlow({
      yvUserId: "yv_unitadmin_while_db_down",
      email: "ua@example.test",
      displayName: "Potential UnitAdmin",
    });
    expect(seekerLogin.callbackRes.status).toBe(307);
    expect(seekerLogin.callbackRes.headers.get("location")).toBe(`${APP_ORIGIN}/`);
    const seekerParsed = verifySessionToken(seekerLogin.rawSessionToken!)!;
    expect(seekerParsed.role).toBe("SEEKER");

    // Established session stays authenticated on /api/auth/me?unitSlug=demo and unit lookup returns 503 (never 404/401)
    mockCookieSession.user = seekerParsed;
    const meRes = await meGet(new NextRequest(`${APP_ORIGIN}/api/auth/me?unitSlug=demo`));
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.authenticated).toBe(true);
    expect(meJson.user.yvUserId).toBe("yv_unitadmin_while_db_down");
    expect(meJson.platformRole).toBe("SEEKER");

    const seekerApiRes = await resolveUnitSeekerApi("demo");
    expect(seekerApiRes.ok).toBe(false);
    if (!seekerApiRes.ok) {
      expect(seekerApiRes.response.status).toBe(503);
      const body = await seekerApiRes.response.json();
      expect(body.code).toBe("FIRESTORE_UNAVAILABLE");
    }

    const adminApiRes = await resolveUnitAdminApi("demo");
    expect(adminApiRes.ok).toBe(false);
    if (!adminApiRes.ok) {
      expect(adminApiRes.response.status).toBe(503);
    }

    // Direct logout revocation write also handles 5 NOT_FOUND gracefully without throwing
    await expect(
      revokeSessionById(seekerParsed.sessionId!, "user_sign_out", seekerParsed.yvUserId),
    ).resolves.toBeUndefined();
  });

  it("isolates Firebase Admin initialization errors and claimUnitAdminAssignment failures from authentication", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Corrupt/failing VMV_FIREBASE_* initialization error during role lookup
    process.env.VMV_FIREBASE_PROJECT_ID = "broken-vmv-project";
    process.env.VMV_FIREBASE_CLIENT_EMAIL = "sa@broken-vmv-project.iam.gserviceaccount.com";
    process.env.VMV_FIREBASE_PRIVATE_KEY = "NOT_A_VALID_PEM_KEY";

    const roleResult = await resolvePlatformRoleAndUnits("yv_any_user", "any@example.test");
    expect(roleResult.platformRole).toBe("SEEKER");
    expect(roleResult.assignedUnitIds).toEqual([]);
    expect(roleResult.controlPlaneUnavailable).toBe(true);

    // 2. Established signed session remains valid even when VMV control-plane throws during revocation lookup
    const sessionUser = verifySessionToken(
      signSessionToken({
        yvUserId: "yv_any_user",
        role: "SEEKER",
        displayName: "Any User",
        email: "any@example.test",
        provider: "google",
        authenticatedAt: new Date().toISOString(),
        sessionId: "sess_established_1",
      }),
    )!;
    const validity = await evaluateSessionValidity(sessionUser);
    expect(validity.isValid).toBe(true);
    expect(validity.revoked).toBe(false);

    // 3. Failing claimUnitAdminAssignment does not grant UNIT_ADMIN from an unclaimed assignment
    resetAllStoresForTesting();
    setVmvControlPlaneStoreForTesting({
      listAssignmentsForUser: async () => [
        {
          assignmentId: "UADM_UNCLAIMED",
          unitId: "unit_1",
          unitSlug: "unit-1",
          yvUserId: null,
          email: "invitee@example.test",
          displayName: "Invitee",
          status: "ACTIVE",
          assignedByUserId: VMV_ADMIN_ID,
          assignedByName: "Admin",
          assignedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      claimUnitAdminAssignment: async () => {
        throw createGrpcNotFoundError();
      },
      getSessionRevocation: async () => {
        throw createGrpcNotFoundError();
      },
    } as unknown as import("@/lib/db/vmv-types").IVmvControlPlaneStore);

    const claimFailRole = await resolvePlatformRoleAndUnits("yv_invitee", "invitee@example.test");
    expect(claimFailRole.platformRole).toBe("SEEKER");
    expect(claimFailRole.assignedUnitIds).toEqual([]);
    expect(claimFailRole.controlPlaneUnavailable).toBe(true);

    const claimFailValidity = await evaluateSessionValidity(sessionUser);
    expect(claimFailValidity.isValid).toBe(true);
    expect(claimFailValidity.revoked).toBe(false);
  });

  it("preserves VMV Firebase single-collection unit CRUD, UnitAdmin assignments, and transactional slug uniqueness", async () => {
    const { db, accessedCollections } = createInMemoryFakeFirestore();
    const store = new FirestoreVmvControlPlaneStore(db);
    setVmvControlPlaneStoreForTesting(store);

    const now = new Date().toISOString();
    const unit: UnitRecord = {
      unitId: "alpha_unit2026Dec22040000",
      slug: "alpha",
      name: "Alpha",
      displayName: "Alpha",
      unitAdmins: [],
      unitAdminEmails: [],
      unitAdminYvUserIds: [],
      activeUnitAdminYvUserIds: [],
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
      createdAt: now,
      updatedAt: now,
      createdByUserId: VMV_ADMIN_ID,
      createdByYvUserId: VMV_ADMIN_ID,
    };

    // Create + transactional duplicate slug rejection
    expect((await store.createUnitAtomic(unit)).created).toBe(true);
    const dup = await store.createUnitAtomic({ ...unit, unitId: "alpha_dup_unit2026Dec22040001" });
    expect(dup.created).toBe(false);
    expect(dup.reason).toBe("SLUG_TAKEN");

    // List
    const listed = await store.listUnits();
    expect(listed.map((u) => u.unitId)).toEqual(["alpha_unit2026Dec22040000"]);

    // Update
    const updated = await store.updateUnit(unit.unitId, (existing) => ({
      updated: { ...existing, displayName: "Alpha Updated" },
    }));
    expect(updated.displayName).toBe("Alpha Updated");

    // UnitAdmin assignment + live resolution
    await store.saveUnitAdminAssignment({
      assignmentId: "UADM_ALPHA_1",
      unitId: unit.unitId,
      unitSlug: "alpha",
      yvUserId: "yv_alpha_admin",
      email: "alpha-admin@example.test",
      displayName: "Alpha Admin",
      status: "ACTIVE",
      assignedByUserId: VMV_ADMIN_ID,
      assignedByName: "Isolation Admin",
      assignedAt: now,
      updatedAt: now,
    });
    const role = await resolvePlatformRoleAndUnits("yv_alpha_admin", "alpha-admin@example.test");
    expect(role.platformRole).toBe("UNIT_ADMIN");
    expect(role.assignedUnitIds).toEqual([unit.unitId]);

    expect(Array.from(accessedCollections)).toEqual(["vmv_units"]);
  });
});
