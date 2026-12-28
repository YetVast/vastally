import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getUnitDataPlane,
  getVmvControlPlaneStore,
  getVmvSeekerStore,
  resetAllStoresForTesting,
} from "@/lib/db";
import type { VmvControlPlaneStore } from "@/lib/db/unit-store";
import type { VmvSeekerStore } from "@/lib/db/registration-store";
import { SEEKER_CONTEXT_COOKIE_NAME } from "@/lib/auth/seeker-context";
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
import { GET as unitEnterGet } from "@/app/api/units/[unitSlug]/seeker/enter/route";
import { GET as unitFeedGet } from "@/app/api/units/[unitSlug]/feed/route";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { memberCookie, NextRequest, registerMember, signRequestsAs } from "./helpers/app";
import { requestCookies } from "./helpers/cookies";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
signRequestsAs(mockSessionHolder);
const mockPathHolder = { pathname: "/vmv1test" };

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
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  usePathname: vi.fn(() => mockPathHolder.pathname),
  useSearchParams: () => new URLSearchParams(),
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
      addProfileEnabled: true,
    },
    dataStoreConfig: {
      provisioningStatus: "READY",
    },
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "vmv_admin_root",
  };
}

describe("VMV Unified Profile Creation, Biodata Persistence & UnitAdmin Navbar Fixes", () => {
  const APP_ORIGIN = "http://localhost:3000";
  const savedEnv = { ...process.env };

  let vmvStore: VmvControlPlaneStore;
  let vmvSeekerStore: VmvSeekerStore;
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

    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-unified-profile-test-secret-32chars",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
    };

    vmvStore = getVmvControlPlaneStore();
    vmvSeekerStore = getVmvSeekerStore();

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
    requestCookies.clear();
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
    const { getVmvFirestore, VMV_FIREBASE_APP_NAME } = await import("@/lib/db/firebase-registry");
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });

    process.env.VMV_FIREBASE_PROJECT_ID = "vmv-prod-proj";
    process.env.VMV_FIREBASE_CLIENT_EMAIL = "vmv@vmv-prod-proj.iam.gserviceaccount.com";
    process.env.VMV_FIREBASE_PRIVATE_KEY = privateKey;

    const firestore = getVmvFirestore();
    try {
      expect(getApps().map((app) => app.name)).toEqual([VMV_FIREBASE_APP_NAME]);
      expect(firestore.collection(`units/${unitVmv1.unitId}/seekers`).path).toContain(unitVmv1.unitId);
    } finally {
      await deleteApp(getApps()[0]!);
    }

    // Production without ANY Firebase credentials MUST fail closed with 503, never use memory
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
      /database is temporarily unavailable/i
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
    expect(created.seekerUniqueId).toMatch(/^VM[0-9A-Z]{12}$/);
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
    const enter = async (slug: string) => {
      const response = await unitEnterGet(
        new NextRequest(`${APP_ORIGIN}/api/units/${slug}/seeker/enter`),
        { params: Promise.resolve({ unitSlug: slug }) }
      );
      const cookie = new RegExp(`${SEEKER_CONTEXT_COOKIE_NAME}=([^;]+)`).exec(
        response.headers.get("set-cookie") ?? ""
      )?.[1];
      if (cookie) requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, cookie);
      return { location: response.headers.get("location"), cookie };
    };
    // Signing in only asks to join: the bureau decides.
    const asked = await enter("vmv1test");
    expect(asked.location).toContain("seeker_error=SEEKER_PENDING_APPROVAL");
    expect(asked.cookie).toBeUndefined();
    const { seekerId: seekerRegId } = (await vmvSeekerStore.getSeekerByUserAndUnit(
      seekerUser.yvUserId,
      unitVmv1.unitId
    ))!;
    await vmvSeekerStore.changeStatus({
      seekerId: seekerRegId,
      unitId: unitVmv1.unitId,
      action: "APPROVE",
      actorYvUserId: unitAdminVmv1.yvUserId,
      now: new Date(),
    });
    const entered = await enter("vmv1test");
    expect(entered.location).toBe(`${APP_ORIGIN}/vmv1test`);
    expect(entered.cookie).toBeTruthy();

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
    const reg = await registerMember(seekerUser, unitVmv1);
    mockSessionHolder.user = seekerUser;
    requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, memberCookie(reg, seekerUser));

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

    // Joining the bureau first must not turn "private" into an ordinary profile.
    requestCookies.delete(SEEKER_CONTEXT_COOKIE_NAME);
    await expect(
      renderUnitAddProfilePage({ unitSlug: "vmv1test", mode: "private", method: "manual" })
    ).rejects.toThrow(encodeURIComponent("/vmv1test/addprofile?mode=private&method=manual"));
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

    const enterOther = await unitEnterGet(
      new NextRequest(`${APP_ORIGIN}/api/units/otherunit/seeker/enter`),
      { params: Promise.resolve({ unitSlug: "otherunit" }) }
    );
    expect(enterOther.headers.get("location")).toContain("CROSS_UNIT_ACCESS_DENIED");

    const vmvAdminBlocked = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "VMV_SECRET") })
    );
    expect(vmvAdminBlocked).toContain("403");
    expect(vmvAdminBlocked).not.toContain("VMV_SECRET");
  });
});
