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
import {
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  FirestoreVmvSeekerStore,
  VMV_SEEKERS_COLLECTION,
} from "@/lib/db/firestore-vmv-seeker-store";
import { issueCsrfToken } from "@/lib/auth/csrf";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
  verifySeekerContextToken,
} from "@/lib/auth/seeker-context";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";
import {
  generateCanonicalSeekerId,
  generatePendingSeekerId,
  isCanonicalVmvSeekerId,
  isPendingVmvSeekerId,
} from "@/lib/vmv/seeker-id";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { GET as signInGet } from "@/app/api/auth/signin/route";
import { GET as callbackGet } from "@/app/api/auth/callback/route";
import { POST as signOutPost } from "@/app/api/auth/signout/route";
import {
  GET as adminListSeekersGet,
  POST as adminCreateSeekerPost,
} from "@/app/api/units/[unitSlug]/admin/seeker-registrations/route";
import {
  GET as adminGetSeekerDetailGet,
  PATCH as adminPatchSeekerStatusPatch,
} from "@/app/api/units/[unitSlug]/admin/seeker-registrations/[seekerId]/route";
import { GET as seekerEnterGet } from "@/app/api/units/[unitSlug]/seeker/enter/route";
import { POST as seekerRegisterPost } from "@/app/api/units/[unitSlug]/seeker/register/route";
import {
  GET as seekerMeGet,
  PATCH as seekerMePatch,
} from "@/app/api/units/[unitSlug]/seeker/me/route";
import { GET as seekerContextGet } from "@/app/api/seeker/context/route";
import { POST as switchUnitPost } from "@/app/api/seeker/switch-unit/route";
import { POST as unitProfilesPost } from "@/app/api/units/[unitSlug]/profiles/route";
import { POST as unitSeekerSubPost } from "@/app/api/units/[unitSlug]/seeker/submissions/route";
import { GET as unitFeedGet } from "@/app/api/units/[unitSlug]/feed/route";
import UnitLayout from "@/app/[unitSlug]/layout";
import { renderUnitSettingsPage } from "@/lib/vmv/unit-pages";
import VmvAdminLayout from "@/app/vmv-admin/layout";
import UnitAdminDashboardPage from "@/app/unitadmin/page";
import PublicFeedPage from "@/app/feed/page";
import { RegisteredSeekersPanel } from "@/components/admin/RegisteredSeekersPanel";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import { SeekerSettingsClient } from "@/components/seeker/SeekerSettingsClient";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };
const getVmvFirestoreSpy = vi.fn();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      mockCookiesHolder.values[name]
        ? { name, value: mockCookiesHolder.values[name] }
        : undefined,
  })),
}));

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

vi.mock("@/lib/db/firebase-registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/firebase-registry")>();
  return {
    ...actual,
    getVmvFirestore: vi.fn(() => getVmvFirestoreSpy()),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  usePathname: vi.fn(() => "/hyderabad"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

/**
 * Minimal realistic fake Firestore Admin SDK modeling serializable transactions,
 * `where(field, "==", val)` query locking, atomic `create()`, `set()`, and `delete()`,
 * while recording every accessed collection name to prove strict collection isolation.
 */
function createFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  const accessedCollections: string[] = [];
  let txChain: Promise<void> = Promise.resolve();

  function getOrCreateCol(name: string) {
    accessedCollections.push(name);
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  }

  function evalQuery(
    colName: string,
    filters: Array<{ field: string; op: string; value: unknown }>,
    limitCount?: number
  ) {
    const col = getOrCreateCol(colName);
    const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
    for (const [id, raw] of col.entries()) {
      const ok = filters.every((f) => f.op === "==" && raw[f.field] === f.value);
      if (ok) {
        docs.push({ id, data: () => JSON.parse(JSON.stringify(raw)) });
      }
      if (limitCount !== undefined && docs.length >= limitCount) break;
    }
    return { empty: docs.length === 0, docs };
  }

  function makeQuery(
    colName: string,
    filters: Array<{ field: string; op: string; value: unknown }> = [],
    limitCount?: number
  ) {
    return {
      __kind: "query" as const,
      colName,
      filters,
      limitCount,
      where(field: string, op: string, value: unknown) {
        return makeQuery(colName, [...filters, { field, op, value }], limitCount);
      },
      limit(n: number) {
        return makeQuery(colName, filters, n);
      },
      async get() {
        return evalQuery(colName, filters, limitCount);
      },
    };
  }

  function makeDocRef(colName: string, id: string) {
    return {
      __kind: "doc" as const,
      colName,
      id,
      async get() {
        const col = getOrCreateCol(colName);
        const val = col.get(id);
        return {
          id,
          exists: Boolean(val),
          data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined),
        };
      },
    };
  }

  const db = {
    collection(name: string) {
      return {
        doc: (id: string) => makeDocRef(name, id),
        where: (field: string, op: string, value: unknown) =>
          makeQuery(name, [{ field, op, value }]),
        async get() {
          return evalQuery(name, []);
        },
      };
    },
    runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const next = txChain.then(async () => {
        const staged: Array<() => void> = [];
        const tx = {
          async get(target: { __kind: string; colName: string; id?: string; filters?: Array<{ field: string; op: string; value: unknown }>; limitCount?: number }) {
            if (target.__kind === "query") {
              return evalQuery(target.colName, target.filters || [], target.limitCount);
            }
            const col = getOrCreateCol(target.colName);
            const val = col.get(target.id!);
            return {
              id: target.id!,
              exists: Boolean(val),
              data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined),
            };
          },
          create(ref: { colName: string; id: string }, data: Record<string, unknown>) {
            const col = getOrCreateCol(ref.colName);
            if (col.has(ref.id)) {
              const err = new Error(`Document ${ref.id} already exists`) as Error & { code: number };
              err.code = 6;
              throw err;
            }
            staged.push(() => col.set(ref.id, JSON.parse(JSON.stringify(data))));
          },
          set(ref: { colName: string; id: string }, data: Record<string, unknown>) {
            const col = getOrCreateCol(ref.colName);
            staged.push(() => col.set(ref.id, JSON.parse(JSON.stringify(data))));
          },
          delete(ref: { colName: string; id: string }) {
            const col = getOrCreateCol(ref.colName);
            staged.push(() => col.delete(ref.id));
          },
        };
        const result = await fn(tx);
        for (const apply of staged) apply();
        return result;
      });
      txChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    },
  };

  return {
    db,
    collections,
    accessedCollections,
    getCollectionDocs(name: string) {
      const col = collections.get(name);
      return col ? Array.from(col.entries()) : [];
    },
  };
}

function makeUnit(params: {
  unitId: string;
  slug: string;
  name: string;
  status?: UnitRecord["status"];
  adminUserId?: string;
  adminEmail?: string;
}): UnitRecord {
  const now = "2026-12-22T14:30:00.000Z";
  return {
    unitId: params.unitId,
    slug: params.slug,
    name: params.name,
    displayName: params.name,
    unitAdmins: params.adminEmail
      ? [
          {
            yvUserId: params.adminUserId ?? null,
            email: params.adminEmail,
            displayName: `${params.name} Admin`,
            status: "ACTIVE",
            assignedAt: now,
            assignedByYvUserId: "vmv_admin_root",
            updatedAt: now,
          },
        ]
      : [],
    unitAdminEmails: params.adminEmail ? [params.adminEmail] : [],
    status: params.status ?? "ACTIVE",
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
    createdByYvUserId: "vmv_admin_root",
    createdByUserId: "vmv_admin_root",
  };
}

function extractCookieValue(res: Response, name: string): string | null {
  const header = res.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]!) : null;
}

describe("VMV Seeker Registration, UnitAdmin-Created Seekers & Strict Unit-Bound Access", () => {
  const APP_ORIGIN = "http://localhost:3000";
  const AUTH_ORIGIN = "https://auth.example.test";
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  let sharedKeyPair: ReturnType<typeof generateAssertionSigningKeyPair>;
  let vmvStore: InMemoryVmvControlPlaneStore;
  let seekerRegStore: InMemoryVmvSeekerStore;
  let hydUnit: UnitRecord;
  let blrUnit: UnitRecord;
  let inactiveUnit: UnitRecord;

  const vmvAdmin: VastSessionUser = {
    yvUserId: "vmv_admin_root",
    role: "VMV_ADMIN",
    displayName: "VMV Root Admin",
    email: "vmv-root@yetvast.com",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_vmv_root",
  };

  const hydAdmin: VastSessionUser = {
    yvUserId: "admin_hyd_01",
    role: "UNIT_ADMIN",
    displayName: "Hyderabad Admin",
    email: "admin@hyd.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_admin_hyd",
  };

  const blrAdmin: VastSessionUser = {
    yvUserId: "admin_blr_01",
    role: "UNIT_ADMIN",
    displayName: "Bengaluru Admin",
    email: "admin@blr.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_admin_blr",
  };

  const selfSeeker: VastSessionUser = {
    yvUserId: "yvuser123",
    role: "SEEKER",
    displayName: "Ananya Rao",
    email: "ananya@example.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:00:00.000Z",
    sessionId: "sess_self_123",
  };

  const invitedSeekerVerified: VastSessionUser = {
    yvUserId: "yvinvited456",
    role: "SEEKER",
    displayName: "Karthik Nair",
    email: "Karthik.Nair@Example.Test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:10:00.000Z",
    sessionId: "sess_invited_456",
  };

  const invitedSeekerUnverified: VastSessionUser = {
    yvUserId: "yvinvited_unverified",
    role: "SEEKER",
    displayName: "Unverified User",
    email: "karthik.nair@example.test",
    emailVerified: false,
    provider: "google",
    authenticatedAt: "2026-12-22T15:10:00.000Z",
    sessionId: "sess_unverified_1",
  };

  beforeAll(() => {
    sharedKeyPair = generateAssertionSigningKeyPair({
      kid: "vmv-seeker-test-k1",
      alg: "EdDSA",
    });
  });

  beforeEach(async () => {
    resetAllStoresForTesting();
    clearApplicationDiscoveryCache();
    getVmvFirestoreSpy.mockReset();

    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-seeker-test-session-secret-32-chars-min",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      YETVAST_AUTH_ORIGIN: AUTH_ORIGIN,
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    seekerRegStore = new InMemoryVmvSeekerStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(seekerRegStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    hydUnit = makeUnit({
      unitId: "hyderabad_unit2026Dec22143000",
      slug: "hyderabad",
      name: "Hyderabad",
      adminUserId: "admin_hyd_01",
      adminEmail: "admin@hyd.test",
    });
    blrUnit = makeUnit({
      unitId: "bengaluru_unit2026Dec22143000",
      slug: "bengaluru",
      name: "Bengaluru",
      adminUserId: "admin_blr_01",
      adminEmail: "admin@blr.test",
    });
    inactiveUnit = makeUnit({
      unitId: "chennai_unit2026Dec22143000",
      slug: "chennai",
      name: "Chennai",
      status: "SUSPENDED",
      adminUserId: "admin_hyd_01",
      adminEmail: "admin@hyd.test",
    });

    await vmvStore.createUnitAtomic(hydUnit);
    await vmvStore.createUnitAtomic(blrUnit);
    await vmvStore.createUnitAtomic(inactiveUnit);

    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("generates canonical and pending document IDs matching the exact UTC format", () => {
    const dt = new Date("2026-12-22T15:30:45.000Z");
    const canonical = generateCanonicalSeekerId(
      "yvuser123",
      "hyderabad_unit2026Dec22143000",
      dt
    );
    expect(canonical).toBe("yvuser123_hyderabad_unit2026Dec22143000_2026Dec22153045");
    expect(isCanonicalVmvSeekerId(canonical)).toBe(true);
    expect(isPendingVmvSeekerId(canonical)).toBe(false);

    const pending = generatePendingSeekerId(
      "User@Example.Test",
      "hyderabad_unit2026Dec22143000",
      dt
    );
    expect(pending).toMatch(
      /^pending_[a-f0-9]{12}_hyderabad_unit2026Dec22143000_2026Dec22153045$/
    );
    expect(pending).not.toContain("example");
    expect(isPendingVmvSeekerId(pending)).toBe(true);
    expect(isCanonicalVmvSeekerId(pending)).toBe(false);
  });

  it("forwards assertion.emailVerified from Yet Vast Auth into signed session cookie with zero Firebase calls", async () => {
    const authStore = new NonProductionInMemoryAuthStore();
    const sessions = new SessionAndApplicationService(authStore, {
      issuer: AUTH_ORIGIN,
      assertionSigningSecret: "0123456789abcdef0123456789abcdef",
      assertionSigningKey: sharedKeyPair,
      dnsResolver: async () => [["yetvast-verified"]],
    });

    const owner = asYvUserId("vmv_admin_root");
    await authStore.runInTransaction(async (tx) => {
      await tx.saveUser({
        yvUserId: owner,
        status: "active",
        displayName: "Root",
        primaryEmail: "root@example.test",
        primaryEmailVerified: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const reg = await sessions.requestApplicationRegistration(
      { applicationName: "VMV Local", primaryUrl: APP_ORIGIN },
      owner
    );
    await sessions.verifyDomainOwnership(reg.applicationId);
    const approved = await sessions.approveApplication(reg.applicationId, owner, "Approved");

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

    for (const expectedVerified of [true, false]) {
      const signInRes = await signInGet(
        new NextRequest(`${APP_ORIGIN}/api/auth/signin?returnTo=/api/units/hyderabad/seeker/enter`)
      );
      const authUrl = new URL(signInRes.headers.get("location")!);
      const oauthCookie = extractCookieValue(signInRes, OAUTH_COOKIE_NAME)!;
      const { rawCode } = await sessions.issueAuthorizationCode({
        applicationId: approved.applicationId,
        redirectUri: `${APP_ORIGIN}/api/auth/callback`,
        appState: authUrl.searchParams.get("state")!,
        appCodeChallenge: authUrl.searchParams.get("code_challenge")!,
        authKind: "persistent",
        yvUserId: asYvUserId(expectedVerified ? "yv_verified_1" : "yv_unverified_1"),
        provider: "google",
        providerSubjectId: asProviderSubjectId(`sub-${String(expectedVerified)}`),
        displayName: "Claim Test",
        email: "claim@example.test",
        emailVerified: expectedVerified,
        authenticatedAt: new Date().toISOString(),
      });

      const cbRes = await callbackGet(
        new NextRequest(
          `${APP_ORIGIN}/api/auth/callback?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(
            authUrl.searchParams.get("state")!
          )}`,
          { headers: { cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(oauthCookie)}` } }
        )
      );
      expect(cbRes.status).toBe(307);
      const sessionToken = extractCookieValue(cbRes, SESSION_COOKIE_NAME)!;
      const decoded = verifySessionToken(sessionToken);
      expect(decoded?.emailVerified).toBe(expectedVerified);
    }

    // Confirm signout clears vmv_seeker_context without touching Firebase
    const outRes = await signOutPost(new NextRequest(`${APP_ORIGIN}/api/auth/signout`, { method: "POST" }));
    expect(outRes.headers.get("set-cookie")).toContain(SEEKER_CONTEXT_COOKIE_NAME);
    expect(getVmvFirestoreSpy).not.toHaveBeenCalled();
  });

  it("handles Method 1 self-registration, repeat login, multi-unit separation, spoof rejection, inactive unit rejection, and concurrent logins", async () => {
    const unitBefore = JSON.stringify(await vmvStore.getUnitById(hydUnit.unitId));

    // Spoofed browser fields are completely ignored
    mockSessionHolder.user = selfSeeker;
    const regRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          yvUserId: "spoofed_attacker",
          role: "VMV_ADMIN",
          unitId: blrUnit.unitId,
          createdAt: "1999-01-01T00:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json();
    expect(regJson.created).toBe(true);
    expect(regJson.linked).toBe(false);
    expect(regJson.seeker.yvUserId).toBe("yvuser123");
    expect(regJson.seeker.unitId).toBe(hydUnit.unitId);
    expect(regJson.seeker.role).toBe("SEEKER");
    expect(regJson.seeker.registrationSource).toBeUndefined(); // internal metadata omitted
    expect(isCanonicalVmvSeekerId(regJson.seeker.seekerId)).toBe(true);
    const ctxCookie = extractCookieValue(regRes, SEEKER_CONTEXT_COOKIE_NAME)!;
    expect(ctxCookie).toBeTruthy();
    expect(regRes.headers.get("set-cookie")).toContain("HttpOnly");
    expect(regRes.headers.get("set-cookie")?.toLowerCase()).toContain("samesite=lax");

    // Repeated login retrieves the EXACT SAME document (created=false)
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = ctxCookie;
    const repeatRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(repeatRes.status).toBe(200);
    const repeatJson = await repeatRes.json();
    expect(repeatJson.created).toBe(false);
    expect(repeatJson.seeker.seekerId).toBe(regJson.seeker.seekerId);

    // Concurrent self-registrations for a brand new user produce strictly ONE record
    const concurrentUser: VastSessionUser = {
      yvUserId: "yv_concurrent_1",
      role: "SEEKER",
      displayName: "Concurrent User",
      email: "concurrent@example.test",
      emailVerified: true,
      provider: "google",
      authenticatedAt: "2026-12-22T15:20:00.000Z",
      sessionId: "sess_conc_1",
    };
    mockSessionHolder.user = concurrentUser;
    mockCookiesHolder.values = {};
    const concurrentResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        seekerRegStore.resolveOrLinkOrCreateAtomic({
          yvUserId: concurrentUser.yvUserId,
          unitId: hydUnit.unitId,
          unitSlug: hydUnit.slug,
          email: concurrentUser.email,
          emailNormalized: concurrentUser.email!.toLowerCase(),
          emailVerified: true,
          displayName: concurrentUser.displayName,
          now: new Date("2026-12-22T15:20:00.000Z"),
        })
      )
    );
    expect(concurrentResults.every((r) => r.ok)).toBe(true);
    const createdCount = concurrentResults.filter((r) => r.ok && r.created).length;
    expect(createdCount).toBe(1);
    const hydList = await seekerRegStore.listSeekersByUnit(hydUnit.unitId);
    expect(hydList.filter((r) => r.yvUserId === "yv_concurrent_1")).toHaveLength(1);

    // Same user entering another unit gets a SEPARATE registration
    const blrRes = await seekerRegStore.resolveOrLinkOrCreateAtomic({
      yvUserId: selfSeeker.yvUserId,
      unitId: blrUnit.unitId,
      unitSlug: blrUnit.slug,
      email: selfSeeker.email,
      emailNormalized: selfSeeker.email!.toLowerCase(),
      emailVerified: true,
      displayName: selfSeeker.displayName,
      now: new Date("2026-12-22T15:25:00.000Z"),
    });
    expect(blrRes.ok).toBe(true);
    if (blrRes.ok) {
      expect(blrRes.created).toBe(true);
      expect(blrRes.seeker.unitId).toBe(blrUnit.unitId);
      expect(blrRes.seeker.seekerId).not.toBe(regJson.seeker.seekerId);
    }

    // Inactive/suspended unit rejects registration
    mockSessionHolder.user = selfSeeker;
    mockCookiesHolder.values = {};
    const inactiveRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/chennai/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "chennai" }) }
    );
    expect(inactiveRes.status).toBe(403);
    expect((await inactiveRes.json()).code).toBe("UNIT_INACTIVE");

    // Zero changes occurred on `vmv_units`
    expect(JSON.stringify(await vmvStore.getUnitById(hydUnit.unitId))).toBe(unitBefore);
  });

  it("handles Method 2 UnitAdmin creation, pending isolation, verified-email linking, ID promotion, conflict checks, and status transitions", async () => {
    // Unassigned UnitAdmin (Bengaluru) cannot create/list Seekers in Hyderabad
    mockSessionHolder.user = blrAdmin;
    expect(
      (
        await adminCreateSeekerPost(
          new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`, {
            method: "POST",
            headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
            body: JSON.stringify({ email: "karthik.nair@example.test" }),
          }),
          { params: Promise.resolve({ unitSlug: "hyderabad" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminListSeekersGet(
          new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`),
          { params: Promise.resolve({ unitSlug: "hyderabad" }) }
        )
      ).status
    ).toBe(403);

    // Seeker cannot access UnitAdmin seeker management APIs
    mockSessionHolder.user = selfSeeker;
    expect(
      (
        await adminListSeekersGet(
          new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`),
          { params: Promise.resolve({ unitSlug: "hyderabad" }) }
        )
      ).status
    ).toBe(403);

    // Assigned Hyderabad UnitAdmin creates a pending Seeker (spoofed yvUserId/status ignored)
    mockSessionHolder.user = hydAdmin;
    const createRes = await adminCreateSeekerPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          email: "  Karthik.Nair@Example.Test  ",
          displayName: "Karthik",
          yvUserId: "fake_id",
          status: "ACTIVE",
          role: "UNIT_ADMIN",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(createRes.status).toBe(201);
    const pendingDto = (await createRes.json()).seeker;
    expect(pendingDto.status).toBe("PENDING_IDENTITY");
    expect(pendingDto.yvUserId).toBeNull();
    expect(pendingDto.identityLinked).toBe(false);
    expect(pendingDto.registrationSource).toBe("UNIT_ADMIN_CREATED");
    expect(pendingDto.createdByYvUserId).toBe("admin_hyd_01");
    expect(pendingDto.emailNormalized).toBe("karthik.nair@example.test");
    expect(pendingDto.linkedAt).toBeNull();
    expect(isPendingVmvSeekerId(pendingDto.seekerId)).toBe(true);

    // Pending registration CANNOT mint a unit-context cookie
    const pendingRaw = (await seekerRegStore.getSeekerById(pendingDto.seekerId))!;
    expect(() =>
      signSeekerContextToken({ seeker: pendingRaw, sessionUser: invitedSeekerVerified })
    ).toThrow(/pending or inactive/i);

    // Duplicate email in same unit rejected (EMAIL_ALREADY_PENDING)
    const dupRes = await adminCreateSeekerPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({ email: "karthik.nair@example.test" }),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe("EMAIL_ALREADY_PENDING");

    // Same email in ANOTHER unit (Bengaluru) IS allowed independently
    mockSessionHolder.user = blrAdmin;
    const blrCreateRes = await adminCreateSeekerPost(
      new NextRequest(`${APP_ORIGIN}/api/units/bengaluru/admin/seeker-registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({ email: "karthik.nair@example.test" }),
      }),
      { params: Promise.resolve({ unitSlug: "bengaluru" }) }
    );
    expect(blrCreateRes.status).toBe(201);

    // Hyderabad UnitAdmin cannot view/suspend Bengaluru's Seeker ID (no cross-unit IDOR)
    const blrPendingId = (await blrCreateRes.json()).seeker.seekerId as string;
    mockSessionHolder.user = hydAdmin;
    expect(
      (
        await adminGetSeekerDetailGet(
          new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations/${blrPendingId}`),
          { params: Promise.resolve({ unitSlug: "hyderabad", seekerId: blrPendingId }) }
        )
      ).status
    ).toBe(404);

    // Unverified email CANNOT claim pending registration
    mockSessionHolder.user = invitedSeekerUnverified;
    mockCookiesHolder.values = {};
    const unverifiedRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(unverifiedRes.status).toBe(403);
    expect((await unverifiedRes.json()).code).toBe("EMAIL_VERIFICATION_REQUIRED");

    // Legacy token missing emailVerified (undefined) also fails closed!
    mockSessionHolder.user = { ...invitedSeekerVerified, emailVerified: undefined };
    const missingVerifiedRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(missingVerifiedRes.status).toBe(403);
    expect((await missingVerifiedRes.json()).code).toBe("EMAIL_VERIFICATION_REQUIRED");

    // Suspending pending registration blocks linking; reactivating restores PENDING_IDENTITY (NOT ACTIVE)
    mockSessionHolder.user = hydAdmin;
    const suspPendingRes = await adminPatchSeekerStatusPatch(
      new NextRequest(
        `${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations/${pendingDto.seekerId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({ action: "SUSPEND", reason: "Hold invite" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "hyderabad", seekerId: pendingDto.seekerId }) }
    );
    expect(suspPendingRes.status).toBe(200);
    expect((await suspPendingRes.json()).seeker.status).toBe("SUSPENDED");

    mockSessionHolder.user = invitedSeekerVerified;
    const blockedWhileSuspended = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(blockedWhileSuspended.status).toBe(403);
    expect((await blockedWhileSuspended.json()).code).toBe("SEEKER_SUSPENDED");

    mockSessionHolder.user = hydAdmin;
    const reactPendingRes = await adminPatchSeekerStatusPatch(
      new NextRequest(
        `${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations/${pendingDto.seekerId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({ action: "REACTIVATE" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "hyderabad", seekerId: pendingDto.seekerId }) }
    );
    expect(reactPendingRes.status).toBe(200);
    const reactPendingJson = (await reactPendingRes.json()).seeker;
    expect(reactPendingJson.status).toBe("PENDING_IDENTITY");
    expect(reactPendingJson.yvUserId).toBeNull();

    // Concurrent linking attempts by two different users with the same verified email -> strictly ONE succeeds!
    const [claimA, claimB] = await Promise.all([
      seekerRegStore.resolveOrLinkOrCreateAtomic({
        yvUserId: invitedSeekerVerified.yvUserId,
        unitId: hydUnit.unitId,
        unitSlug: hydUnit.slug,
        email: invitedSeekerVerified.email,
        emailNormalized: invitedSeekerVerified.email!.toLowerCase(),
        emailVerified: true,
        displayName: invitedSeekerVerified.displayName,
        now: new Date("2026-12-22T16:00:00.000Z"),
      }),
      seekerRegStore.resolveOrLinkOrCreateAtomic({
        yvUserId: "yv_hijacker_999",
        unitId: hydUnit.unitId,
        unitSlug: hydUnit.slug,
        email: invitedSeekerVerified.email,
        emailNormalized: invitedSeekerVerified.email!.toLowerCase(),
        emailVerified: true,
        displayName: "Hijacker",
        now: new Date("2026-12-22T16:00:00.000Z"),
      }),
    ]);

    const winners = [claimA, claimB].filter((r) => r.ok);
    const losers = [claimA, claimB].filter((r) => !r.ok);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    if (winners[0].ok && !losers[0].ok) {
      expect(winners[0].linked).toBe(true);
      expect(winners[0].seeker.status).toBe("ACTIVE");
      expect(winners[0].seeker.registrationSource).toBe("UNIT_ADMIN_CREATED");
      expect(winners[0].seeker.createdByYvUserId).toBe("admin_hyd_01");
      expect(winners[0].seeker.createdAt).toBe(pendingDto.createdAt);
      expect(winners[0].seeker.linkedAt).toBeTruthy();
      expect(isCanonicalVmvSeekerId(winners[0].seeker.seekerId)).toBe(true);
      expect(winners[0].seeker.previousPendingSeekerId).toBe(pendingDto.seekerId);
      // Old pending doc ID MUST have been deleted atomically!
      expect(await seekerRegStore.getSeekerById(pendingDto.seekerId)).toBeNull();
      expect(losers[0].code).toBe("EMAIL_ALREADY_REGISTERED");
    }

    // Bengaluru pending doc for the same email remains untouched and still PENDING_IDENTITY
    const blrAfter = await seekerRegStore.getSeekerById(blrPendingId);
    expect(blrAfter?.status).toBe("PENDING_IDENTITY");
    expect(blrAfter?.yvUserId).toBeNull();
  });

  it("enforces identical capabilities, strict unit-bound context, CSRF switch, role precedence, and admin denials", async () => {
    // Prepare Method 1 self-registered Seeker in Hyderabad
    mockSessionHolder.user = selfSeeker;
    mockCookiesHolder.values = {};
    const selfRes = await seekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    const selfCookie = extractCookieValue(selfRes, SEEKER_CONTEXT_COOKIE_NAME)!;
    const selfData = await selfRes.json();

    // Prepare Method 2 UnitAdmin-created & linked Seeker in Hyderabad
    mockSessionHolder.user = hydAdmin;
    await adminCreateSeekerPost(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({ email: invitedSeekerVerified.email }),
      }),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );

    mockSessionHolder.user = invitedSeekerVerified;
    mockCookiesHolder.values = {};
    const linkedEnterRes = await seekerEnterGet(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/enter`),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(linkedEnterRes.status).toBe(307);
    expect(linkedEnterRes.headers.get("location")).toBe(`${APP_ORIGIN}/hyderabad`);
    const linkedCookie = extractCookieValue(linkedEnterRes, SEEKER_CONTEXT_COOKIE_NAME)!;
    expect(linkedCookie).toBeTruthy();

    // Compare functional equivalence between Method 1 and Method 2 Seekers
    for (const [label, user, cookie] of [
      ["SELF_REGISTERED", selfSeeker, selfCookie],
      ["UNIT_ADMIN_CREATED", invitedSeekerVerified, linkedCookie],
    ] as const) {
      mockSessionHolder.user = user;
      mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: cookie };

      const meRes = await seekerMeGet(
        new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/me`),
        { params: Promise.resolve({ unitSlug: "hyderabad" }) }
      );
      expect(meRes.status, label).toBe(200);
      const meJson = await meRes.json();
      expect(Object.keys(meJson.seeker).sort()).toEqual(Object.keys(selfData.seeker).sort());
      expect(meJson.unitContext.role).toBe("SEEKER");
      expect(meJson.unitContext.unitId).toBe(hydUnit.unitId);

      // Permitted profile update works with CSRF and ignores privileged fields
      const patchRes = await seekerMePatch(
        new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/me`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": meJson.csrfToken,
          },
          body: JSON.stringify({
            displayName: `${label} Updated`,
            role: "VMV_ADMIN",
            unitId: blrUnit.unitId,
          }),
        }),
        { params: Promise.resolve({ unitSlug: "hyderabad" }) }
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()).seeker;
      expect(patched.displayName).toBe(`${label} Updated`);
      expect(patched.role).toBe("SEEKER");
      expect(patched.unitId).toBe(hydUnit.unitId);

      // Existing Seeker biodata & profile endpoints work identically
      const profileRes = await unitProfilesPost(
        new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/profiles`, {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({ name: `${label} Candidate`, details: [] }),
        }),
        { params: Promise.resolve({ unitSlug: "hyderabad" }) }
      );
      expect(profileRes.status).toBe(201);

      const subRes = await unitSeekerSubPost(
        new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({
            selection: "LOOKING_FOR_BRIDE",
            candidateName: `${label} Bride`,
          }),
        }),
        { params: Promise.resolve({ unitSlug: "hyderabad" }) }
      );
      expect(subRes.status).toBe(201);
      const sub = (await subRes.json()).submission;
      expect(sub.seekerGender).toBe("MALE");
      expect(sub.candidateGender).toBe("FEMALE");

      // Cross-unit APIs, public feed, layout, legacy /feed, /vmv-admin, and /unitadmin are ALL blocked!
      expect(
        (
          await seekerMeGet(
            new NextRequest(`${APP_ORIGIN}/api/units/bengaluru/seeker/me`),
            { params: Promise.resolve({ unitSlug: "bengaluru" }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await unitFeedGet(
            new NextRequest(`${APP_ORIGIN}/api/units/bengaluru/feed`),
            { params: Promise.resolve({ unitSlug: "bengaluru" }) }
          )
        ).status
      ).toBe(403);

      const blrLayoutHtml = renderToStaticMarkup(
        await UnitLayout({
          params: Promise.resolve({ unitSlug: "bengaluru" }),
          children: React.createElement("div", null, "BLR_SECRET"),
        })
      );
      expect(blrLayoutHtml).toContain("Active Unit Context Bound");
      expect(blrLayoutHtml).not.toContain("BLR_SECRET");

      const legacyFeedHtml = renderToStaticMarkup(await PublicFeedPage());
      expect(legacyFeedHtml).toContain("Active Unit Context Bound");

      const vmvDenied = renderToStaticMarkup(
        await VmvAdminLayout({ children: React.createElement("div", null, "VMV_SECRET") })
      );
      expect(vmvDenied).toContain("403");
      expect(vmvDenied).not.toContain("VMV_SECRET");

      const unitAdminDenied = renderToStaticMarkup(
        await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
      );
      expect(unitAdminDenied).toContain("403");
    }

    // Tampered unit-context cookie rejected
    mockSessionHolder.user = selfSeeker;
    mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: `${selfCookie}tampered` };
    expect(verifySeekerContextToken(`${selfCookie}tampered`, selfSeeker)).toBeNull();
    expect(
      (
        await seekerMeGet(
          new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/me`),
          { params: Promise.resolve({ unitSlug: "hyderabad" }) }
        )
      ).status
    ).toBe(403);

    // Explicit unit-switch requires CSRF token
    mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: selfCookie };
    const noCsrfSwitch = await switchUnitPost(
      new NextRequest(`${APP_ORIGIN}/api/seeker/switch-unit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({ targetUnitSlug: "bengaluru" }),
      })
    );
    expect(noCsrfSwitch.status).toBe(403);

    const ctxRes = await seekerContextGet();
    const ctxJson = await ctxRes.json();
    expect(ctxJson.bound).toBe(true);
    expect(ctxJson.unitContext.unitSlug).toBe("hyderabad");

    // Explicit switch with CSRF succeeds and replaces cookie for Bengaluru
    const switchOk = await switchUnitPost(
      new NextRequest(`${APP_ORIGIN}/api/seeker/switch-unit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": ctxJson.csrfToken,
        },
        body: JSON.stringify({ targetUnitSlug: "bengaluru" }),
      })
    );
    expect(switchOk.status).toBe(200);
    const blrCookie = extractCookieValue(switchOk, SEEKER_CONTEXT_COOKIE_NAME)!;
    const blrDecoded = verifySeekerContextToken(blrCookie, selfSeeker);
    expect(blrDecoded?.unitId).toBe(blrUnit.unitId);

    // Role precedence: VMV_ADMIN and assigned UNIT_ADMIN are NOT auto-registered as Seekers
    mockSessionHolder.user = vmvAdmin;
    mockCookiesHolder.values = {};
    const vmvEnter = await seekerEnterGet(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/enter`),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(vmvEnter.status).toBe(307);
    expect(await seekerRegStore.getSeekerByUserAndUnit(vmvAdmin.yvUserId, hydUnit.unitId)).toBeNull();

    mockSessionHolder.user = hydAdmin;
    const adminEnter = await seekerEnterGet(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/enter`),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(adminEnter.status).toBe(307);
    expect(await seekerRegStore.getSeekerByUserAndUnit(hydAdmin.yvUserId, hydUnit.unitId)).toBeNull();

    // Candidate vs Seeker identity rules preserved
    expect(resolveSeekerCandidateIdentity("LOOKING_FOR_BRIDE")).toMatchObject({
      seekerGender: "MALE",
      candidateGender: "FEMALE",
    });
    expect(resolveSeekerCandidateIdentity("LOOKING_FOR_GROOM")).toMatchObject({
      seekerGender: "FEMALE",
      candidateGender: "MALE",
    });

    // Suspending an ACTIVE Seeker immediately blocks API access even with a valid signed cookie
    mockSessionHolder.user = hydAdmin;
    await adminPatchSeekerStatusPatch(
      new NextRequest(
        `${APP_ORIGIN}/api/units/hyderabad/admin/seeker-registrations/${selfData.seeker.seekerId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({ action: "SUSPEND", reason: "Policy violation" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "hyderabad", seekerId: selfData.seeker.seekerId }) }
    );
    mockSessionHolder.user = selfSeeker;
    mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: selfCookie };
    const suspendedMe = await seekerMeGet(
      new NextRequest(`${APP_ORIGIN}/api/units/hyderabad/seeker/me`),
      { params: Promise.resolve({ unitSlug: "hyderabad" }) }
    );
    expect(suspendedMe.status).toBe(403);
    expect((await suspendedMe.json()).code).toBe("SEEKER_SUSPENDED");
  });

  it("uses exclusively the `vmv_seekers` collection in FirestoreVmvSeekerStore with atomic ID promotion", async () => {
    const fake = createFakeFirestore();
    getVmvFirestoreSpy.mockReturnValue(fake.db);
    const fsStore = new FirestoreVmvSeekerStore();

    // Pending creation
    const pendingRes = await fsStore.createPendingSeekerAtomic({
      unitId: hydUnit.unitId,
      unitSlug: hydUnit.slug,
      email: "Maya@Example.Test",
      emailNormalized: "maya@example.test",
      displayName: "Maya",
      createdByYvUserId: "admin_hyd_01",
      now: new Date("2026-12-22T14:00:00.000Z"),
    });
    expect(pendingRes.ok).toBe(true);
    if (!pendingRes.ok) return;
    expect(isPendingVmvSeekerId(pendingRes.seeker.seekerId)).toBe(true);

    // Concurrent linking -> strictly one promoted canonical doc, pending doc removed
    const [link1, link2] = await Promise.all([
      fsStore.resolveOrLinkOrCreateAtomic({
        yvUserId: "yv_maya_01",
        unitId: hydUnit.unitId,
        unitSlug: hydUnit.slug,
        email: "maya@example.test",
        emailNormalized: "maya@example.test",
        emailVerified: true,
        displayName: "Maya Sharma",
        now: new Date("2026-12-22T15:00:00.000Z"),
      }),
      fsStore.resolveOrLinkOrCreateAtomic({
        yvUserId: "yv_other_02",
        unitId: hydUnit.unitId,
        unitSlug: hydUnit.slug,
        email: "maya@example.test",
        emailNormalized: "maya@example.test",
        emailVerified: true,
        displayName: "Other",
        now: new Date("2026-12-22T15:00:00.000Z"),
      }),
    ]);

    expect([link1, link2].filter((r) => r.ok)).toHaveLength(1);
    expect([link1, link2].filter((r) => !r.ok)).toHaveLength(1);

    const docs = fake.getCollectionDocs(VMV_SEEKERS_COLLECTION);
    expect(docs).toHaveLength(1);
    expect(isCanonicalVmvSeekerId(docs[0][0])).toBe(true);
    expect(new Set(fake.accessedCollections)).toEqual(new Set([VMV_SEEKERS_COLLECTION]));
  });

  it("renders UnitAdmin RegisteredSeekersPanel, UnitSwitchNoticeCard, SeekerSettingsClient, and /settings page cleanly", async () => {
    const panelHtml = renderToStaticMarkup(
      React.createElement(RegisteredSeekersPanel, {
        apiBasePath: "/api/units/hyderabad",
        unitDisplayName: "Hyderabad",
      })
    );
    expect(panelHtml).toContain("Create Seeker");
    expect(panelHtml).toContain("Search by Seeker email or name...");

    const switchHtml = renderToStaticMarkup(
      React.createElement(UnitSwitchNoticeCard, {
        activeUnitSlug: "hyderabad",
        requestedUnitSlug: "bengaluru",
        requestedUnitName: "Bengaluru",
        csrfToken: "tok",
      })
    );
    expect(switchHtml).toContain("Active Unit Context Bound");
    expect(switchHtml).toContain("/hyderabad");
    expect(switchHtml).toContain("Switch to Bengaluru");

    mockSessionHolder.user = selfSeeker;
    const reg = await seekerRegStore.resolveOrLinkOrCreateAtomic({
      yvUserId: selfSeeker.yvUserId,
      unitId: hydUnit.unitId,
      unitSlug: hydUnit.slug,
      email: selfSeeker.email,
      emailNormalized: selfSeeker.email!.toLowerCase(),
      emailVerified: true,
      displayName: selfSeeker.displayName,
      now: new Date(),
    });
    if (!reg.ok) throw new Error(reg.message);
    const signed = signSeekerContextToken({ seeker: reg.seeker, sessionUser: selfSeeker });
    mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: signed.token };

    const settingsPageHtml = renderToStaticMarkup(
      await renderUnitSettingsPage({ unitSlug: "hyderabad" })
    );
    expect(settingsPageHtml).toContain("Hyderabad — Seeker Settings");
    expect(settingsPageHtml).toContain(reg.seeker.seekerId);
    expect(settingsPageHtml).toContain("Switch Active Unit");

    const clientHtml = renderToStaticMarkup(
      React.createElement(SeekerSettingsClient, {
        unitDisplayName: "Hyderabad",
        unitSlug: "hyderabad",
        seeker: {
          seekerId: reg.seeker.seekerId,
          yvUserId: selfSeeker.yvUserId,
          unitId: hydUnit.unitId,
          unitSlug: hydUnit.slug,
          displayName: selfSeeker.displayName,
          email: selfSeeker.email!,
          role: "SEEKER",
          status: "ACTIVE",
          createdAt: reg.seeker.createdAt,
          updatedAt: reg.seeker.updatedAt,
          lastLoginAt: reg.seeker.lastLoginAt,
          linkedAt: reg.seeker.linkedAt,
          primaryProfileId: null,
          shareProfilePreferences: null,
        },
        profileCsrfToken: issueCsrfToken(selfSeeker, "seeker-profile"),
        switchCsrfToken: issueCsrfToken(selfSeeker, "seeker-switch-unit"),
        otherActiveUnits: [{ unitId: blrUnit.unitId, slug: blrUnit.slug, displayName: blrUnit.displayName }],
      })
    );
    expect(clientHtml).toContain("Profile Preferences");
  });
});
