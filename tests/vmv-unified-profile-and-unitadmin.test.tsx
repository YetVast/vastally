import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  getUnitDataPlane,
} from "@/lib/db";
import { resolveUnitFirestoreBinding } from "@/lib/db/firebase-registry";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { Navbar } from "@/components/layout/Navbar";
import {
  renderUnitHomePage,
  renderUnitEditBioDataPage,
  renderUnitSettingsPage,
  renderUnitAddProfilePage,
} from "@/lib/vmv/unit-pages";
import UnitLayout from "@/app/[unitSlug]/layout";
import VmvAdminLayout from "@/app/vmv-admin/layout";
import { POST as unitSeekersPost } from "@/app/api/units/[unitSlug]/seekers/route";
import { GET as unitSeekerByIdGet } from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import { POST as unitSeekerRegisterPost } from "@/app/api/units/[unitSlug]/seeker/register/route";
import { GET as unitFeedGet } from "@/app/api/units/[unitSlug]/feed/route";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };
const mockPathHolder = { pathname: "/vmv1test" };
const getVmvFirestoreSpy = vi.fn(() => ({ __fake: "vmv-control-plane-db" }));
const getDefaultFirestoreSpy = vi.fn(() => ({ __fake: "legacy-default-db" }));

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
    getVmvFirestore: () => getVmvFirestoreSpy(),
    getDefaultFirestore: () => getDefaultFirestoreSpy(),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  usePathname: vi.fn(() => mockPathHolder.pathname),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

function makeUnit(params: {
  unitId: string;
  slug: string;
  name: string;
  adminUserId: string;
  adminEmail: string;
}): UnitRecord {
  const now = "2026-12-22T14:00:00.000Z";
  return {
    unitId: params.unitId,
    slug: params.slug,
    name: params.name,
    displayName: params.name,
    unitAdmins: [
      {
        yvUserId: params.adminUserId,
        email: params.adminEmail,
        displayName: `${params.name} Admin`,
        status: "ACTIVE",
        assignedAt: now,
        assignedByYvUserId: "vmv_admin_root",
        updatedAt: now,
      },
    ],
    unitAdminEmails: [params.adminEmail],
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
    createdByYvUserId: "vmv_admin_root",
    createdByUserId: "vmv_admin_root",
  };
}

describe("VMV Unified Profile Creation, Biodata Persistence & UnitAdmin Navbar Fixes", () => {
  const APP_ORIGIN = "http://localhost:3000";
  const savedEnv = { ...process.env };

  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let unitVmv1: UnitRecord;
  let unitOther: UnitRecord;

  const vmvAdmin: VastSessionUser = {
    yvUserId: "vmv_admin_root",
    role: "VMV_ADMIN",
    displayName: "VMV Admin",
    email: "vmv-root@yetvast.com",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_vmv_root",
  };

  const unitAdminVmv1: VastSessionUser = {
    yvUserId: "unitadmin_vmv1",
    role: "UNIT_ADMIN",
    displayName: "VMV1 UnitAdmin",
    email: "admin@vmv1.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_unitadmin_vmv1",
  };

  const seekerUser: VastSessionUser = {
    yvUserId: "seeker_vmv1_01",
    role: "SEEKER",
    displayName: "Seeker One",
    email: "seeker1@example.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_seeker_vmv1_01",
  };

  beforeEach(async () => {
    resetAllStoresForTesting();
    getVmvFirestoreSpy.mockClear();
    getDefaultFirestoreSpy.mockClear();

    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-unified-profile-test-secret-32chars",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    unitVmv1 = makeUnit({
      unitId: "vmv1test_unit2026Dec22140000",
      slug: "vmv1test",
      name: "vmv1test",
      adminUserId: "unitadmin_vmv1",
      adminEmail: "admin@vmv1.test",
    });
    unitOther = makeUnit({
      unitId: "otherunit_unit2026Dec22140000",
      slug: "otherunit",
      name: "Other Unit",
      adminUserId: "unitadmin_other",
      adminEmail: "admin@other.test",
    });

    await vmvStore.createUnitAtomic(unitVmv1);
    await vmvStore.createUnitAtomic(unitOther);

    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
    mockPathHolder.pathname = "/vmv1test";
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("binds unit-scoped Firestore to VMV_FIREBASE_* (`vmv-control-plane`) and fails closed in production without silent memory fallback", async () => {
    const crypto = await import("crypto");
    const { getApps, deleteApp } = await import("firebase-admin/app");
    const { VMV_FIREBASE_APP_NAME } = await import("@/lib/db/firebase-registry");
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });

    // When VMV_FIREBASE_* is configured (without legacy FIREBASE_*), resolveUnitFirestoreBinding
    // initializes and uses the named `vmv-control-plane` app (never `[DEFAULT]` / legacy FIREBASE_*).
    process.env.VMV_FIREBASE_PROJECT_ID = "vmv-prod-proj";
    process.env.VMV_FIREBASE_CLIENT_EMAIL = "vmv@vmv-prod-proj.iam.gserviceaccount.com";
    process.env.VMV_FIREBASE_PRIVATE_KEY = privateKey;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    try {
      const binding = resolveUnitFirestoreBinding({
        unitId: unitVmv1.unitId,
        dataStoreConfig: unitVmv1.dataStoreConfig,
      });
      expect(binding.collectionPrefix).toBe(`units/${unitVmv1.unitId}/`);
      const apps = getApps();
      expect(apps.some((a) => a.name === VMV_FIREBASE_APP_NAME)).toBe(true);
      expect(apps.some((a) => a.name === "[DEFAULT]")).toBe(false);
    } finally {
      const existing = getApps().find((a) => a.name === VMV_FIREBASE_APP_NAME);
      if (existing) await deleteApp(existing);
    }

    // Production without ANY Firebase credentials MUST fail closed with 503 FIRESTORE_UNAVAILABLE
    // (never silently return InMemorySeekerStore!)
    resetAllStoresForTesting();
    process.env = {
      ...savedEnv,
      NODE_ENV: "production",
    };
    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    expect(() => getUnitDataPlane(unitVmv1)).toThrow(
      /Production VMV Firestore persistence is not configured/i
    );
  });

  it("fixes the UnitAdmin Create -> Edit Bio-Data 404 end-to-end, preserves idempotency, separates vmv_seekers vs seekers, and works identically for Seekers", async () => {
    // 1. UnitAdmin creates Bride profile YVSIDEO1991Jan010747A (no vmv_seekers doc created for UnitAdmin!)
    mockSessionHolder.user = unitAdminVmv1;
    const idemKey = "idem_yvsideo_001";
    const createRes = await unitSeekersPost(
      new NextRequest(`${APP_ORIGIN}/api/units/vmv1test/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "Yvs",
          surname: "Ideo",
          dateOfBirth: "1991-01-01",
          timeOfBirth: "07:47",
          seekerEmail: "bride.owner@example.test",
          idempotencyKey: idemKey,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "vmv1test" }) }
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).seeker;
    expect(created.seekerUniqueId).toMatch(/^YVSIDEO1991Jan010747A/);
    expect(created.unitId).toBe(unitVmv1.unitId);
    expect(created.unitSlug).toBe("vmv1test");
    expect(created.createdByUserId).toBe("unitadmin_vmv1");
    expect(created.ownerUserId).toBeNull();
    expect(created.ownerEmail).toBe("bride.owner@example.test");

    // UnitAdmin MUST NOT have been auto-registered in vmv_seekers
    expect(
      await vmvSeekerStore.getSeekerByUserAndUnit("unitadmin_vmv1", unitVmv1.unitId)
    ).toBeNull();

    // Retry with the same idempotencyKey returns the exact same record (200 deduplicated)
    const retryRes = await unitSeekersPost(
      new NextRequest(`${APP_ORIGIN}/api/units/vmv1test/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "Yvs",
          surname: "Ideo",
          dateOfBirth: "1991-01-01",
          timeOfBirth: "07:47",
          seekerEmail: "bride.owner@example.test",
          idempotencyKey: idemKey,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "vmv1test" }) }
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.deduplicated).toBe(true);
    expect(retryJson.seeker.seekerUniqueId).toBe(created.seekerUniqueId);

    // Edit Bio-Data page AND GET API retrieve the exact created record (NO 404!)
    const apiGet = await unitSeekerByIdGet(
      new NextRequest(`${APP_ORIGIN}/api/units/vmv1test/seekers/${created.seekerUniqueId}`),
      { params: Promise.resolve({ unitSlug: "vmv1test", seekerUniqueId: created.seekerUniqueId }) }
    );
    expect(apiGet.status).toBe(200);
    expect((await apiGet.json()).seeker.seekerUniqueId).toBe(created.seekerUniqueId);

    const editHtml = renderToStaticMarkup(
      await renderUnitEditBioDataPage({
        unitSlug: "vmv1test",
        seekerUniqueId: created.seekerUniqueId,
      })
    );
    expect(editHtml).toContain(created.seekerUniqueId);
    expect(editHtml).not.toContain("404 — Seeker Profile Not Found");

    // Cross-unit lookup for the same Candidate ID MUST return 404
    const otherAdmin: VastSessionUser = {
      yvUserId: "unitadmin_other",
      role: "UNIT_ADMIN",
      displayName: "Other Admin",
      email: "admin@other.test",
      emailVerified: true,
      provider: "google",
      authenticatedAt: "2026-12-22T14:00:00.000Z",
      sessionId: "sess_other_admin",
    };
    mockSessionHolder.user = otherAdmin;
    const crossGet = await unitSeekerByIdGet(
      new NextRequest(`${APP_ORIGIN}/api/units/otherunit/seekers/${created.seekerUniqueId}`),
      { params: Promise.resolve({ unitSlug: "otherunit", seekerUniqueId: created.seekerUniqueId }) }
    );
    expect(crossGet.status).toBe(404);

    // 2. Seeker registers in vmv_seekers, creates Candidate profile in `seekers`, and edits it
    mockSessionHolder.user = seekerUser;
    const regRes = await unitSeekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/vmv1test/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "vmv1test" }) }
    );
    expect(regRes.status).toBe(201);
    const seekerRegId = (await regRes.json()).seeker.seekerId as string;
    const regDoc = await vmvSeekerStore.getSeekerById(seekerRegId);
    expect(regDoc?.yvUserId).toBe("seeker_vmv1_01");
    const signed = signSeekerContextToken({ seeker: regDoc!, sessionUser: seekerUser });
    mockCookiesHolder.values = { [SEEKER_CONTEXT_COOKIE_NAME]: signed.token };

    const seekerCreateRes = await unitSeekersPost(
      new NextRequest(`${APP_ORIGIN}/api/units/vmv1test/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          profileType: "GROOM",
          firstName: "Aarav",
          surname: "Mehta",
          dateOfBirth: "1992-05-10",
          timeOfBirth: "09:15",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "vmv1test" }) }
    );
    expect(seekerCreateRes.status).toBe(201);
    const seekerCreated = (await seekerCreateRes.json()).seeker;
    expect(seekerCreated.ownerUserId).toBe("seeker_vmv1_01");
    expect(seekerCreated.unitId).toBe(unitVmv1.unitId);
    expect(seekerCreated.seekerUniqueId).not.toBe(seekerRegId); // Candidate ID != Seeker registration ID

    const seekerEditHtml = renderToStaticMarkup(
      await renderUnitEditBioDataPage({
        unitSlug: "vmv1test",
        seekerUniqueId: seekerCreated.seekerUniqueId,
      })
    );
    expect(seekerEditHtml).toContain("Aarav Mehta");
    expect(seekerEditHtml).not.toContain("404 — Seeker Profile Not Found");
  });

  it("removes duplicate Create Bio-Data Profile form from Unit Home and uses one shared Add Profile page", async () => {
    // UnitAdmin Unit Home renders UnitAdmin Dashboard (no ProfileForm / Create Bio-Data Profile!)
    mockSessionHolder.user = unitAdminVmv1;
    const adminHomeHtml = renderToStaticMarkup(await renderUnitHomePage({ unitSlug: "vmv1test" }));
    expect(adminHomeHtml).toContain("vmv1test — UnitAdmin Dashboard");
    expect(adminHomeHtml).not.toContain("Create Bio-Data Profile");
    expect(adminHomeHtml).not.toContain("Manual Form Entry");

    // UnitAdmin /vmv1test/settings renders the real UnitEditorForm inside the unit namespace
    const settingsHtml = renderToStaticMarkup(await renderUnitSettingsPage({ unitSlug: "vmv1test" }));
    expect(settingsHtml).toContain("vmv1test");
    expect(settingsHtml).toContain("admin@vmv1.test");

    // UnitAdmin /vmv1test/addprofile renders the Add Profile hub popup options,
    // and ?method=manual renders the preserved AddProfileForm
    const adminAddHubHtml = renderToStaticMarkup(await renderUnitAddProfilePage({ unitSlug: "vmv1test" }));
    expect(adminAddHubHtml).toContain("Add Single Profile");
    expect(adminAddHubHtml).toContain("Add Multiple Profiles");

    const adminAddManualHtml = renderToStaticMarkup(
      await renderUnitAddProfilePage({ unitSlug: "vmv1test", method: "manual" })
    );
    expect(adminAddManualHtml).toContain("Choose Profile Type");
    expect(adminAddManualHtml).toContain("Bride&#x27;s Profile");
    expect(adminAddManualHtml).toContain("/images/defaults/bride-default.jpg");

    // Seeker Unit Home does NOT render the duplicate Create Bio-Data Profile form either
    const reg = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: seekerUser.yvUserId,
      unitId: unitVmv1.unitId,
      unitSlug: unitVmv1.slug,
      email: seekerUser.email,
      emailNormalized: seekerUser.email!.toLowerCase(),
      emailVerified: true,
      displayName: seekerUser.displayName,
      now: new Date(),
    });
    if (!reg.ok) throw new Error(reg.message);
    mockSessionHolder.user = seekerUser;
    mockCookiesHolder.values = {
      [SEEKER_CONTEXT_COOKIE_NAME]: signSeekerContextToken({
        seeker: reg.seeker,
        sessionUser: seekerUser,
      }).token,
    };

    const seekerHomeHtml = renderToStaticMarkup(await renderUnitHomePage({ unitSlug: "vmv1test" }));
    expect(seekerHomeHtml).toContain("Welcome to vmv1test");
    expect(seekerHomeHtml).toContain('href="/vmv1test/addprofile"');
    expect(seekerHomeHtml).not.toContain("Create Bio-Data Profile");
    expect(seekerHomeHtml).not.toContain("Manual Form Entry");

    const seekerAddHubHtml = renderToStaticMarkup(await renderUnitAddProfilePage({ unitSlug: "vmv1test" }));
    expect(seekerAddHubHtml).toContain("Add Single Profile");
    expect(seekerAddHubHtml).toContain("Add Multiple Profiles");

    const seekerAddManualHtml = renderToStaticMarkup(
      await renderUnitAddProfilePage({ unitSlug: "vmv1test", method: "manual" })
    );
    expect(seekerAddManualHtml).toContain("Choose Profile Type");
    expect(seekerAddManualHtml).toContain("Bride&#x27;s Profile");
    expect(seekerAddManualHtml).toContain("/images/defaults/bride-default.jpg");
  });

  it("renders exactly three UnitAdmin navbar options and enforces strict UnitAdmin unit isolation server-side", async () => {
    mockPathHolder.pathname = "/vmv1test";
    const unitAdminNav = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: unitAdminVmv1,
        platformRole: "UNIT_ADMIN",
        assignedUnits: [
          { unitId: unitVmv1.unitId, slug: unitVmv1.slug, displayName: unitVmv1.displayName },
        ],
        activeUnits: [
          { unitId: unitVmv1.unitId, slug: unitVmv1.slug, displayName: unitVmv1.displayName },
          { unitId: unitOther.unitId, slug: unitOther.slug, displayName: unitOther.displayName },
        ],
      })
    );

    const navSection = unitAdminNav.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    const links = Array.from(navSection.matchAll(/<a[^>]*>([^<]+)<\/a>/g)).map((m) => m[1]);
    expect(links).toEqual(["Unit Dashboard", "Unit Settings", "Add Profile"]);
    expect(navSection).toContain('href="/vmv1test"');
    expect(navSection).toContain('href="/vmv1test/settings"');
    expect(navSection).toContain('href="/vmv1test/addprofile"');
    expect(navSection).not.toContain("Units");
    expect(navSection).not.toContain("Public Feed");
    expect(navSection).not.toContain("/unitadmin");
    expect(navSection).not.toContain("otherunit");

    // VMVAdmin navbar remains unchanged
    mockPathHolder.pathname = "/vmv-admin";
    const vmvNav = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: vmvAdmin,
        platformRole: "VMV_ADMIN",
        assignedUnits: [],
        activeUnits: [],
      })
    );
    expect(vmvNav).toContain('href="/vmv-admin"');
    expect(vmvNav).toContain("Add Unit");

    // Seeker navbar shows permanent Matches | Contacted | Saved in main nav and My Profile / Add Profile / Account Settings inside Account dropdown
    mockPathHolder.pathname = "/vmv1test";
    const seekerNav = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: seekerUser,
        platformRole: "SEEKER",
        assignedUnits: [],
        activeUnits: [
          { unitId: unitVmv1.unitId, slug: unitVmv1.slug, displayName: unitVmv1.displayName },
        ],
      })
    );
    const seekerPrimaryNav = seekerNav.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(seekerPrimaryNav).toContain('href="/vmv1test/matches?tab=open"');
    expect(seekerPrimaryNav).toContain('href="/vmv1test/matches?tab=contacted"');
    expect(seekerPrimaryNav).toContain('href="/vmv1test/matches?tab=saved"');
    expect(seekerPrimaryNav).toContain("Matches");
    expect(seekerPrimaryNav).toContain("Contacted");
    expect(seekerPrimaryNav).toContain("Saved");
    expect(seekerPrimaryNav).not.toContain("My Profile");
    expect(seekerNav).toContain('href="/vmv1test/profile"');
    expect(seekerNav).toContain("My Profile");
    expect(seekerNav).toContain("Add Profile");
    expect(seekerNav).toContain("Account Settings");
    expect(seekerNav).not.toContain("Public Feed");
    expect(seekerNav).not.toContain("Unit Dashboard");

    // UnitAdmin blocked from unassigned unit layout, public feed API, /vmv-admin, and seeker registration
    mockSessionHolder.user = unitAdminVmv1;
    const otherLayout = renderToStaticMarkup(
      await UnitLayout({
        params: Promise.resolve({ unitSlug: "otherunit" }),
        children: React.createElement("div", null, "OTHER_SECRET"),
      })
    );
    expect(otherLayout).toContain("403");
    expect(otherLayout).not.toContain("OTHER_SECRET");

    const otherFeed = await unitFeedGet(
      new NextRequest(`${APP_ORIGIN}/api/units/otherunit/feed`),
      { params: Promise.resolve({ unitSlug: "otherunit" }) }
    );
    expect(otherFeed.status).toBe(403);

    const otherReg = await unitSeekerRegisterPost(
      new NextRequest(`${APP_ORIGIN}/api/units/otherunit/seeker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ unitSlug: "otherunit" }) }
    );
    expect(otherReg.status).toBe(403);

    const vmvAdminBlocked = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "VMV_SECRET") })
    );
    expect(vmvAdminBlocked).toContain("403");
    expect(vmvAdminBlocked).not.toContain("VMV_SECRET");
  });
});
